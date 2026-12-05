from __future__ import annotations
import json
import logging
from datetime import datetime, timedelta
from app.core.config import CN_TZ, Settings, detect_phase, now_cn
from app.storage.redis_cache import RedisCache
from app.services.strategy_filter import classify_first_board, one_to_two_summary, evaluate_sentiment_cycle, evaluate_market_temperature
from app.services.snapshot_diff import diff_limit_up_pool, diff_re_seal
from app.services.sector_aggregator import is_noise_concept
from app.services.tsi import aggregate_concept_stats, concept_tsi

logger = logging.getLogger(__name__)


def _is_st_name(name: str | None) -> bool:
    return "ST" in (name or "").upper()


def _is_convertible_bond(it: dict) -> bool:
    """可转债（ticker 以 11/12 开头，或名称含"转债"）。"""
    ticker = (it.get("thscode") or "").split(".")[0]
    return ticker.startswith("11") or ticker.startswith("12") or "转债" in (it.get("name") or "")


# 竞价涨停近似阈值（主板 10%；20% 板也覆盖）
AUCTION_LIMIT_PCT = 9.8
# auction_unmatched（竞价未匹配量）单位为手，1 手 = 100 股
AUCTION_LOT = 100


class MarketJobs:
    def __init__(self, client, cache: RedisCache, ws, cfg: Settings | None, archive=None, llm=None, app_settings=None):
        self._client = client
        self._cache = cache
        self._ws = ws
        self._cfg = cfg or Settings()
        self._archive = archive
        self._llm = llm
        self._settings = app_settings

    def _llm_ok(self, feature: str) -> bool:
        """LLM 是否可用：已配置 key + 功能开关打开。"""
        if self._llm is None or not getattr(self._llm, "configured", False):
            return False
        if self._settings is not None and not self._settings.is_on(feature):
            return False
        return True

    def _keyword_theme_fallback(self) -> None:
        """主线题材关键词聚类兜底（LLM 关闭/无 key 时用）。"""
        from app.services.theme_cluster import cluster_themes, theme_rank
        pool = self._cache.get_snapshot("limit_up_pool") or {}
        themes = theme_rank(cluster_themes(list(pool.values())))
        self._cache.set_json("theme_rank", themes)

    async def _fetch(self, path: str, **kwargs):
        try:
            return await self._client.get(path, **kwargs)
        except Exception as e:
            logger.warning("THS fetch failed %s: %s", path, e)
            return None

    async def poll_limit_up_pool(self, date_ms: int | None = None) -> None:
        all_items = []
        page = 1
        while True:
            params = {"page": page, "size": 200, "sort_field": "limit_up_time"}
            if date_ms is not None:
                params["date_ms"] = date_ms
            data = await self._fetch("/api/a-share/special-data/limit-up-pool", params=params)
            if not isinstance(data, dict):
                return
            items = data.get("item", []) or []
            all_items.extend(items)
            total = (data.get("pagination") or {}).get("total", 0)
            if page * 200 >= total:
                break
            page += 1
        cur = {it["thscode"]: it for it in all_items if not it.get("is_st")}
        prev = self._cache.get_snapshot("limit_up_pool") or {}
        # 保留上次 _compute_strategy 回填的题材，避免 tick_high 每 4s 覆盖丢失主线标注
        for code, item in cur.items():
            prev_concepts = (prev.get(code) or {}).get("concepts")
            if prev_concepts:
                item["concepts"] = prev_concepts
        prev_models = {k: _as_model(v) for k, v in prev.items()}
        cur_models = {k: _as_model(v) for k, v in cur.items()}

        prev_break = set((self._cache.get_snapshot("break_pool") or {}).keys())
        re_sealed = diff_re_seal(prev_break, set(cur.keys()))
        for ev in re_sealed:
            if ev["code"] in cur:
                cur[ev["code"]]["resealed"] = True
                ev["name"] = cur[ev["code"]].get("name")
        events = diff_limit_up_pool(prev_models, cur_models, self._cfg.seal_drop_pct) + re_sealed
        self._cache.set_snapshot("limit_up_pool", cur)
        if events:
            await self._ws.broadcast({"type": "FLASH_EVENT", "events": events})

    async def poll_break_pool(self, date_ms: int | None = None) -> None:
        params = {"page": 1, "size": 200}
        if date_ms is not None:
            params["date_ms"] = date_ms
        data = await self._fetch("/api/a-share/special-data/limit-break-pool", params=params)
        if not isinstance(data, dict):
            return
        items = [it for it in (data.get("item", []) or []) if not _is_st_name(it.get("name", ""))]
        up_pool = self._cache.get_snapshot("limit_up_pool") or {}
        prev_break = self._cache.get_snapshot("break_pool") or {}
        enriched: dict = {}
        for it in items:
            code = it.get("thscode")
            if code and code in up_pool:
                it["limit_up_reason"] = up_pool[code].get("limit_up_reason")
            # 保留题材（由 _compute_strategy 回填）
            prev_concepts = (prev_break.get(code) or {}).get("concepts")
            if not prev_concepts and code in up_pool:
                prev_concepts = up_pool[code].get("concepts")
            if prev_concepts:
                it["concepts"] = prev_concepts
            enriched[code] = it
        self._cache.set_snapshot("break_pool", enriched)

    async def poll_auction(self, stage: str = "live") -> None:
        watchlist = self._cache.get_json("auction_candidates") or []
        meta = {w["thscode"]: w for w in watchlist if w.get("thscode")}
        codes = list(meta.keys())
        if not codes:
            return

        now = now_cn()
        today = now.strftime("%Y-%m-%d")
        cap = self._cache.get_json("float_cap") or {}
        snap: dict[str, dict] = {}
        for i in range(0, len(codes), 100):
            batch = codes[i:i + 100]
            data = await self._fetch("/api/a-share/auction/snapshot",
                                     params={"thscodes": ",".join(batch), "stage": stage})
            if not isinstance(data, dict):
                continue
            for it in (data.get("item", []) or []):
                code = it.get("thscode")
                if not code:
                    continue
                mc = it.get("float_market_cap")
                if mc is not None:
                    cap[code] = mc
                pct = it.get("auction_pct") or 0
                unmatched = it.get("auction_unmatched") or 0
                price = it.get("auction_price") or 0
                snap[code] = {
                    "auction_pct": pct,
                    "auction_amount": it.get("auction_amount") or 0,
                    "seal": unmatched * AUCTION_LOT * price if pct >= AUCTION_LIMIT_PCT else None,
                }
        self._cache.set_json("float_cap", cap)

        # 9:20 后竞价加单基线（不可撤单后，加单代表主力真实进攻）
        baseline = self._cache.get_json("auction_add_baseline") or {}
        if now.strftime("%H:%M") >= "09:20" and self._cache.get_json("auction_add_baseline_key") != today:
            baseline = {c: s["seal"] for c, s in snap.items() if s["seal"] is not None}
            self._cache.set_json("auction_add_baseline", baseline)
            self._cache.set_json("auction_add_baseline_key", today)

        # 2 板+连板：今日封单 vs 昨日封单（DuckDB）
        compare = await self._build_auction_compare(meta, snap, baseline)
        self._cache.set_json("auction_seal_compare", compare)

        # 短线风向标竞价基准（当日为空则回退上一交易日）
        await self.poll_auction_benchmark()

    async def poll_auction_benchmark(self) -> None:
        """短线风向标竞价基准：当日为空（非竞价时段/周末）回退上一交易日。"""
        today = now_cn().strftime("%Y-%m-%d")
        items: list[dict] = []
        benchmark = await self._fetch("/api/a-share/auction/short-term-benchmark",
                                      params={"date": today})
        if isinstance(benchmark, dict):
            items = benchmark.get("item") or []
        if not items:
            prev = await self._get_prev_trading_date()
            if prev and prev != today:
                prev_benchmark = await self._fetch("/api/a-share/auction/short-term-benchmark",
                                                   params={"date": prev})
                if isinstance(prev_benchmark, dict):
                    items = prev_benchmark.get("item") or []
        self._cache.set_json("auction_benchmark", items)

    async def _build_auction_compare(self, meta: dict, snap: dict, baseline: dict) -> list[dict]:
        """2 板+连板候选：今日封单 vs 昨日封单（DuckDB），含 9:20 后加单。"""
        prev_date = await self._get_prev_trading_date()
        prev_seal = self._archive.auction_seal_map(prev_date) if (self._archive and prev_date) else {}
        compare = []
        for code, w in meta.items():
            if (w.get("continue_day_cnt") or 1) < 2:
                continue
            if _is_st_name(w.get("name")):
                continue
            s = snap.get(code)
            if not s:
                continue
            # 只比对竞价涨停的个股（竞价涨幅 >= 9.8%），未涨停的过滤掉
            if s["seal"] is None:
                continue
            prev = (prev_seal.get(code) or {}).get("seal_amount")
            diff = (s["seal"] - prev) if (s["seal"] is not None and prev is not None) else None
            base = baseline.get(code)
            add_amt = (s["seal"] - base) if (s["seal"] is not None and base is not None) else None
            compare.append({
                "thscode": code,
                "name": w.get("name", code),
                "continue_day_cnt": w.get("continue_day_cnt", 1),
                "limit_up_reason": w.get("limit_up_reason"),
                "auction_pct": s["auction_pct"],
                "auction_amount": s["auction_amount"],
                "today_seal": s["seal"],
                "yesterday_seal": prev,
                "diff": diff,
                "add_amount": add_amt,
            })
        compare.sort(key=lambda x: -(x["today_seal"] or 0))
        return compare

    async def build_full_float_cap(self) -> None:
        today = now_cn().strftime("%Y-%m-%d")
        if self._cache.get_json("float_cap_date") == today:
            return
        codes: list[str] = []
        offset = 0
        while True:
            data = await self._fetch(
                "/api/meta/tickers/list",
                params={"asset_type": "a-share", "limit": 1000, "offset": offset},
            )
            if not isinstance(data, dict):
                break
            items = data.get("item", []) or []
            codes.extend(it["thscode"] for it in items if it.get("thscode"))
            if len(items) < 1000:
                break
            offset += 1000
        if not codes:
            return  # 代码表拿不到则不设日期守卫，允许下次重试
        cap = self._cache.get_json("float_cap") or {}
        for i in range(0, len(codes), 100):
            batch = codes[i:i + 100]
            data = await self._fetch(
                "/api/a-share/auction/snapshot",
                params={"thscodes": ",".join(batch), "stage": "final"},
            )
            if not isinstance(data, dict):
                continue
            for it in (data.get("item", []) or []):
                mc = it.get("float_market_cap")
                if mc is not None:
                    cap[it["thscode"]] = mc
        self._cache.set_json("float_cap", cap)
        self._cache.set_json("float_cap_date", today)

    async def poll_mid_freq(self, date: str | None = None) -> None:
        down_params = {"page": 1, "size": 200}
        if date:
            down_params["date_ms"] = _day_ms(date)
        down = await self._fetch("/api/a-share/special-data/limit-down-pool", params=down_params)
        if isinstance(down, dict):
            down_items = [it for it in (down.get("item", []) or []) if not _is_st_name(it.get("name", ""))]
            self._cache.set_json("limit_down_count", len(down_items))
            self._cache.set_snapshot("limit_down_pool", {it["thscode"]: it for it in down_items})
        stats = await self._fetch("/api/a-share/special-data/limit-up-statistics",
                                  params={"date": date} if date else {})
        if isinstance(stats, dict):
            new_stats = self._to_stats(stats)
            new_stats["sentiment"] = evaluate_sentiment_cycle(new_stats)
            new_stats["temperature"] = evaluate_market_temperature(new_stats)
            self._cache.set_json("stats", new_stats)
            await self._ws.broadcast({"type": "STATS_UPDATE", "stats": new_stats})
        sky = await self._fetch("/api/a-share/special-data/skyrocket-list",
                                params={"period": "hour", "limit": 30})
        if isinstance(sky, dict):
            items = sky.get("item", []) or []
            # 补涨幅
            codes = [it["thscode"] for it in items if it.get("thscode")]
            if codes:
                snap = await self._fetch("/api/a-share/prices/snapshot",
                                         params={"thscodes": ",".join(codes)})
                pct_by_code = {}
                if isinstance(snap, dict):
                    pct_by_code = {it["thscode"]: it.get("price_change_ratio_pct")
                                   for it in (snap.get("item", []) or [])}
                for it in items:
                    it["price_change_ratio_pct"] = pct_by_code.get(it.get("thscode"))
            self._cache.set_json("skyrocket", items)
            rank_events = [
                {"code": it["thscode"], "name": it.get("name"), "event": "RANK_CHANGE", "rank_change": it["rank_change"]}
                for it in items
                if isinstance(it.get("rank_change"), (int, float))
                and not isinstance(it.get("rank_change"), bool)
                and it["rank_change"] >= 5
            ]
            if rank_events:
                await self._ws.broadcast({"type": "FLASH_EVENT", "events": rank_events})
        ladder = await self._fetch("/api/a-share/special-data/limit-up-ladder")
        if isinstance(ladder, dict):
            self._cache.set_json("ladder", ladder.get("item", []))
        await self._compute_strategy()
        await self.poll_news_flash()
        await self.poll_market_indexes()
        await self.poll_hot_rank()
        await self.poll_yesterday_stats()
        await self.poll_hot_topics()
        await self.poll_abnormal_monitor()
        await self.poll_abnormal_history()
        await self.poll_anomaly_analysis()

    async def poll_hot_rank(self) -> None:
        hot = await self._fetch("/api/a-share/special-data/hot-stock-list")
        if not isinstance(hot, dict):
            return
        items = []
        codes = []
        for it in (hot.get("item", []) or [])[:30]:
            code = it.get("thscode")
            if not code:
                continue
            codes.append(code)
            items.append({
                "thscode": code,
                "name": it.get("name"),
                "rank": it.get("rank"),
                "heat": it.get("heat"),
                "rank_change": it.get("rank_change"),
            })
        # 补涨幅（人气榜展示名称 + 涨幅）
        if codes:
            snap = await self._fetch("/api/a-share/prices/snapshot",
                                     params={"thscodes": ",".join(codes)})
            if isinstance(snap, dict):
                pct_by_code = {
                    it["thscode"]: it.get("price_change_ratio_pct")
                    for it in (snap.get("item", []) or [])
                }
                for it in items:
                    it["price_change_ratio_pct"] = pct_by_code.get(it["thscode"])
        self._cache.set_json("hot_rank", items)

    async def poll_hot_topics(self) -> None:
        """热门深度专题（一眼热点）。"""
        data = await self._fetch("/api/news/topic/hot-list",
                                 params={"tab_id": 1, "limit": 10})
        if not isinstance(data, dict):
            return
        items = [{
            "id": it.get("id"),
            "title": it.get("title"),
            "url": it.get("url"),
            "pin_label": it.get("pin_label") or "",
            "important_flag": it.get("important_flag") or 0,
            "source_created_at": it.get("source_created_at") or "",
        } for it in (data.get("items") or [])]
        self._cache.set_json("hot_topics", items)

    async def poll_yesterday_stats(self) -> None:
        """每日一次：拉前一交易日情绪统计，供市场情绪今日/昨日对比。"""
        today = now_cn().strftime("%Y-%m-%d")
        if self._cache.get_json("yesterday_stats_date") == today:
            return
        prev_date = await self._get_prev_trading_date()
        if not prev_date:
            return
        y = {"seal_rate": None, "limit_up_stock_count": None,
             "open_stock_count": None, "limit_down_stock_count": None}
        stats = await self._fetch("/api/a-share/special-data/limit-up-statistics",
                                  params={"date": prev_date})
        if isinstance(stats, dict):
            y["seal_rate"] = stats.get("seal_rate")
            y["limit_up_stock_count"] = stats.get("limit_up_stock_count")
            y["open_stock_count"] = stats.get("open_stock_count")
        down = await self._fetch("/api/a-share/special-data/limit-down-pool",
                                 params={"date_ms": _day_ms(prev_date), "page": 1, "size": 200})
        if isinstance(down, dict):
            items = [it for it in (down.get("item", []) or []) if not _is_st_name(it.get("name", ""))]
            y["limit_down_stock_count"] = len(items)
        self._cache.set_json("yesterday_stats", y)
        self._cache.set_json("yesterday_stats_date", today)

    async def poll_dragon_tiger(self) -> None:
        """龙虎榜：缓存为空立即拉一次；17:30 前用缓存；17:30 后拉当日一次，成功后不再拉。"""
        now = now_cn()
        today = now.strftime("%Y-%m-%d")

        cached = self._cache.get_json("dragon_tiger") or {}
        has_data = bool(cached.get("stock_items") or cached.get("hot_money_items"))

        # 1) 界面无数据 → 立即拉取一次（当天未披露回退前一日），避免空白
        if not has_data:
            await self._dragon_tiger_fetch(today, mark_today=False)
            return

        # 2) 17:30 前：有缓存，直接用前一日数据
        if now.strftime("%H:%M") < "17:30":
            return
        # 3) 当天已成功拉取：不再拉
        if self._cache.get_json("dragon_tiger_date") == today:
            return
        # 4) 17:30 后：拉当日，成功才标记
        await self._dragon_tiger_fetch(today, mark_today=True)

    async def _dragon_tiger_fetch(self, today: str, mark_today: bool) -> None:
        async def _board(board_type: str, date: str):
            return await self._fetch("/api/a-share/special-data/dragon-tiger-list",
                                     params={"board_type": board_type, "date": date})

        data_all = await _board("all", today)
        got_today = isinstance(data_all, dict) and bool(data_all.get("stock_items") or [])
        use_date = today if got_today else None

        # 当天未披露 → 回退前一日
        if not got_today:
            prev = await self._get_prev_trading_date()
            if prev and prev != today:
                data_all = await _board("all", prev)
                use_date = (data_all or {}).get("trade_date") if isinstance(data_all, dict) else prev

        data_hm = await _board("hot_money", use_date) if use_date else None

        trade_date = None
        count = 0
        stock_count = 0
        stock_items = []
        hot_money_items = []
        if isinstance(data_all, dict):
            trade_date = data_all.get("trade_date")
            count = data_all.get("count") or 0
            stock_count = data_all.get("stock_count") or 0
            stock_items = data_all.get("stock_items") or []
        if isinstance(data_hm, dict):
            hot_money_items = data_hm.get("hot_money_items") or []
        self._cache.set_json("dragon_tiger", {
            "trade_date": trade_date,
            "count": count,
            "stock_count": stock_count,
            "stock_items": stock_items,
            "hot_money_items": hot_money_items,
        })
        # 只有真正拿到当天数据才标记，之后不再拉取
        if got_today and mark_today:
            self._cache.set_json("dragon_tiger_date", today)

    async def poll_abnormal_monitor(self) -> None:
        """异动监控：严重异动（类型码 1/2）与重点监控（其余）。"""
        all_items = []
        page = 1
        while True:
            data = await self._fetch("/api/a-share/special-data/abnormal-monitor-list",
                                     params={"state": "current", "page": page, "size": 30})
            if not isinstance(data, dict):
                break
            items = data.get("item") or []
            all_items.extend(items)
            if not (data.get("pagination") or {}).get("has_next"):
                break
            page += 1
        self._cache.set_json("abnormal_monitor", [it for it in all_items if not _is_convertible_bond(it)])

    async def poll_concept_rank(self) -> None:
        """概念板块 TSI：后台预计算，前端秒开。"""
        from app.services.concept_rank import fetch_concept_rank
        concepts = await fetch_concept_rank(self._client, self._cache)
        self._cache.set_json("concept_rank", concepts, ttl=600)

    async def generate_daily_review(self) -> None:
        """盘后生成复盘报告（LLM），写 Redis + DuckDB。"""
        if not self._llm_ok("daily_review"):
            return
        from app.services.daily_review import build_review_context, generate_review

        today = now_cn().strftime("%Y-%m-%d")
        user_trades = self._archive.get_user_trades(today) if self._archive is not None else []
        try:
            context = build_review_context(self._cache, user_trades)
            content = await generate_review(context, self._llm)
        except Exception as e:
            logger.warning("生成复盘报告失败: %s", e)
            return

        self._cache.set_json(
            f"daily_review:{today}",
            {"content": content, "generated_at": now_cn().isoformat()},
            ttl=7 * 86400,
        )
        if self._archive is not None:
            try:
                self._archive.save_report(today, "afterhours", content, int(now_cn().timestamp() * 1000))
            except Exception as e:
                logger.warning("保存复盘报告到 DuckDB 失败: %s", e)

    async def generate_premarket_review(self) -> None:
        """盘前生成简报（LLM）：昨日数据 + 隔夜快讯，写 Redis + DuckDB。"""
        if not self._llm_ok("premarket"):
            return
        from app.services.daily_review import build_premarket_context, generate_premarket_review, generate_potential_themes

        today = now_cn().strftime("%Y-%m-%d")
        overnight: list[str] = []
        try:
            data = await self._fetch("/api/news/flash/list", params={"tag_id": 21103, "seq": "0"})
            for it in (data or {}).get("items", []) or []:
                if isinstance(it, dict) and it.get("title"):
                    overnight.append(it["title"])
        except Exception as e:
            logger.warning("拉取隔夜快讯失败: %s", e)

        try:
            # 用户持仓 + 昨日交割明细（盘前预案需要，避免 AI 说 user_trades 为空）
            prev_date = await self._get_prev_trading_date()
            user_trades = self._archive.get_user_trades(prev_date) if (self._archive is not None and prev_date) else []
            user_positions = self._archive.get_user_positions() if self._archive is not None else []
            context = build_premarket_context(self._cache, overnight[:30], user_trades, user_positions)
            content = await generate_premarket_review(context, self._llm)
            # 今日潜力题材（3 个可能爆发题材）
            try:
                themes = await generate_potential_themes(context, self._llm) if self._llm_ok("potential_themes") else []
                self._cache.set_json(f"potential_themes:{today}", themes, ttl=7 * 86400)
            except Exception as e:
                logger.warning("生成潜力题材失败: %s", e)
        except Exception as e:
            logger.warning("生成盘前简报失败: %s", e)
            return

        self._cache.set_json(
            f"premarket_review:{today}",
            {"content": content, "generated_at": now_cn().isoformat()},
            ttl=7 * 86400,
        )
        if self._archive is not None:
            try:
                self._archive.save_report(today, "premarket", content, int(now_cn().timestamp() * 1000))
            except Exception as e:
                logger.warning("保存盘前简报到 DuckDB 失败: %s", e)

    async def generate_intraday_summary(self, force: bool = False) -> None:
        """盘中盘面综述（LLM），带防抖动，写 Redis。"""
        if not self._llm_ok("intraday_summary"):
            return
        from app.services.daily_review import build_intraday_context, generate_intraday_summary as _gen

        if not force and detect_phase(now_cn()) not in ("intraday", "auction"):
            return

        context = build_intraday_context(self._cache)
        e = context["emotion"]
        names = ",".join(s["name"] for s in context["main_sectors"])
        sig = f"{e.get('phase')}|{e.get('seal_rate')}|{e.get('limit_up_count')}|{e.get('open_count')}|{names}"
        if self._cache.get_json("intraday_summary_sig") == sig:
            return

        try:
            content = await _gen(context, self._llm)
        except Exception as ex:
            logger.warning("生成盘面综述失败: %s", ex)
            return

        today = now_cn().strftime("%Y-%m-%d")
        self._cache.set_json(
            "intraday_summary",
            {"content": content, "generated_at": now_cn().isoformat()},
            ttl=600,
        )
        self._cache.set_json("intraday_summary_sig", sig, ttl=600)
        # 追加历史（按日，最多保留 100 条，供盘中综述列表回看）
        key = f"intraday_summaries:{today}"
        summaries = self._cache.get_json(key) or []
        summaries.insert(0, {"time": now_cn().strftime("%H:%M"), "content": content})
        self._cache.set_json(key, summaries[:100], ttl=7 * 86400)

    async def generate_theme_judgment(self, force: bool = False) -> None:
        """主线题材判定（LLM）：把涨停池数据给大模型判断主线 + 梯队完整度，写 Redis theme_rank。"""
        from app.services.daily_review import generate_theme_judgment as _gen

        # 功能关闭或无 key：回退到关键词聚类（不调 LLM），主线面板不至于空白
        if not self._llm_ok("theme_judgment"):
            self._keyword_theme_fallback()
            return

        if not force and detect_phase(now_cn()) not in ("intraday", "auction", "afterhours"):
            return

        pool = self._cache.get_snapshot("limit_up_pool") or {}
        items = list(pool.values())
        if not items:
            return

        # 防抖动：涨停池（代码+连板）变化才重新判定；force 时强制重判
        sig = "|".join(f"{it.get('thscode')}:{it.get('continue_day_cnt')}" for it in sorted(items, key=lambda x: x.get("thscode") or ""))
        if not force and self._cache.get_json("theme_judgment_sig") == sig:
            return

        pool_data = [
            {"code": it.get("thscode"), "name": it.get("name"),
             "reason": it.get("limit_up_reason"), "board": it.get("continue_day_cnt") or 1,
             "concepts": (it.get("concepts") or [])[:10]}
            for it in items
        ]
        try:
            themes = await _gen(pool_data, self._llm)
        except Exception as ex:
            logger.warning("主线题材 LLM 判定失败: %s", ex)
            return

        if themes:
            self._cache.set_json("theme_rank", themes)
            self._cache.set_json("theme_judgment_sig", sig, ttl=3600)

    async def paper_trade_tick(self) -> None:
        """实时模拟盘：每个交易日推进一次（卖出→买入→记净值）。主线 = 主题聚类 top1。"""
        from app.services.sim_trade import init_paper_state, advance_paper_trade
        today = now_cn().strftime("%Y-%m-%d")
        state = self._cache.get_json("paper_trade") or init_paper_state()
        if state.get("last_date") == today:
            return

        pool = self._cache.get_snapshot("limit_up_pool") or {}
        pool_list = list(pool.values())
        if not pool_list:
            return

        # 买入价 = 涨停价（池内 last_price）
        close_price_map = {it["thscode"]: it.get("last_price") or 0 for it in pool_list if it.get("thscode")}

        # 卖出价 = 集合竞价开盘价（仅持仓股，从快照拉 open_price）
        open_price_map: dict[str, float] = {}
        holding_code = (state.get("holding") or {}).get("code")
        if holding_code:
            snap = await self._fetch("/api/a-share/prices/snapshot", params={"thscodes": holding_code})
            if isinstance(snap, dict):
                for q in (snap.get("item") or []):
                    if q.get("thscode") and q.get("open_price"):
                        open_price_map[q["thscode"]] = q["open_price"]

        state = advance_paper_trade(state, today, pool_list, open_price_map, close_price_map)
        self._cache.set_json("paper_trade", state)

    async def poll_abnormal_history(self) -> None:
        """异动监控历史（近一月异动，拉全 state=history 后按 30 天过滤）。"""
        all_items = []
        page = 1
        while True:
            data = await self._fetch("/api/a-share/special-data/abnormal-monitor-list",
                                     params={"state": "history", "page": page, "size": 30})
            if not isinstance(data, dict):
                break
            items = data.get("item") or []
            all_items.extend(items)
            if not (data.get("pagination") or {}).get("has_next"):
                break
            page += 1
        month_ago_ms = int((now_cn() - timedelta(days=30)).timestamp() * 1000)
        recent = [it for it in all_items
                  if isinstance(it, dict) and not _is_convertible_bond(it)
                  and (it.get("start_date_ms") or 0) >= month_ago_ms]
        self._cache.set_json("abnormal_monitor_history", recent)

    async def poll_anomaly_analysis(self) -> None:
        """当日个股异动解读：只保留涨停/跌停/快速拉升/快速下挫等接近严重异动的极端信号。"""
        data = await self._fetch("/api/a-share/special-data/anomaly-analysis-list")
        if not isinstance(data, dict):
            return
        severe = {"涨停", "跌停", "快速拉升", "快速下挫"}
        items = [it for it in (data.get("item") or []) if it.get("tag_name") in severe]
        self._cache.set_json("anomaly_analysis", items)

    async def poll_market_indexes(self) -> None:
        data = await self._fetch("/api/a-share-index/prices/snapshot",
                                 params={"thscodes": "000001.SH,399001.SZ,399006.SZ,000688.SH"})
        if not isinstance(data, dict):
            return
        names = {
            "000001.SH": "上证指数",
            "399001.SZ": "深证成指",
            "399006.SZ": "创业板指",
            "000688.SH": "科创50",
        }
        items = []
        for it in (data.get("item", []) or []):
            it["name"] = names.get(it.get("thscode"), it.get("thscode"))
            items.append(it)
        self._cache.set_json("market_indexes", items)

        # 两市总成交额 = 上证 + 深证
        turnover = {it["thscode"]: it.get("turnover") or 0 for it in items}
        total = turnover.get("000001.SH", 0) + turnover.get("399001.SZ", 0)

        now = now_cn()
        today = now.strftime("%Y-%m-%d")
        bucket = _half_hour_bucket(now)

        # 记录当日成交额曲线（半小时桶，自累积），供「较前日同时」对比
        curve = self._cache.get_json(f"turnover_curve:{today}") or {}
        curve[bucket] = total
        self._cache.set_json(f"turnover_curve:{today}", curve)

        # 前一交易日日期：每日确定一次并缓存
        prev_date = await self._get_prev_trading_date()

        # 前日同时刻成交额（半小时桶对齐）
        prev_curve = (self._cache.get_json(f"turnover_curve:{prev_date}") or {}) if prev_date else {}
        prev_total = prev_curve.get(bucket)
        same_time = prev_total is not None

        # 兜底：无前日同刻曲线时，用前日全天成交额
        if prev_total is None and prev_date:
            prev_total = await self._prev_day_full_turnover(prev_date)

        ratio = (total / prev_total - 1) if prev_total else None
        self._cache.set_json("market_turnover", {
            "total": total,
            "prev_total": prev_total,
            "prev_date": prev_date,
            "same_time": same_time,
            "ratio": ratio,
        })

    async def _resolve_prev_trading_date(self) -> str | None:
        """从指数日线取最近一个早于今天的交易日日期。"""
        now = now_cn()
        now_ms = int(now.timestamp() * 1000)
        hist = await self._fetch("/api/a-share-index/prices/historical-batch",
                                 params={"thscodes": "000001.SH", "interval": "1d",
                                         "start": now_ms - 10 * 86400000, "end": now_ms})
        if not isinstance(hist, dict):
            return None
        dates: set[str] = set()
        for grp in (hist.get("item", []) or []):
            for b in (grp.get("item", []) or []):
                d = _ms_to_date(b.get("date_ms"))
                if d:
                    dates.add(d)
        today = now.strftime("%Y-%m-%d")
        earlier = [d for d in dates if d < today]
        return max(earlier) if earlier else None

    async def _get_prev_trading_date(self) -> str | None:
        """前一交易日日期，每日解析一次并缓存。"""
        today = now_cn().strftime("%Y-%m-%d")
        prev = self._cache.get_json("market_prev_date")
        if self._cache.get_json("market_prev_date_key") != today:
            prev = await self._resolve_prev_trading_date()
            self._cache.set_json("market_prev_date", prev)
            self._cache.set_json("market_prev_date_key", today)
        return prev

    async def _prev_day_full_turnover(self, prev_date: str) -> float | None:
        """前一交易日全天两市成交额（上证+深证），按 prev_date 缓存。"""
        cached = self._cache.get_json("market_prev_full")
        if self._cache.get_json("market_prev_full_date") == prev_date and cached is not None:
            return cached
        prev_ms = _day_ms(prev_date)
        hist = await self._fetch("/api/a-share-index/prices/historical-batch",
                                 params={"thscodes": "000001.SH,399001.SZ", "interval": "1d",
                                         "start": prev_ms, "end": prev_ms + 86400000})
        total = 0.0
        if isinstance(hist, dict):
            for grp in (hist.get("item", []) or []):
                bars = grp.get("item", []) or []
                # 只取 prev_date 当天的 bar（API 可能返回 [start, end] 两天，bars[-1] 会误取到次日）
                day_bars = [b for b in bars if _ms_to_date(b.get("date_ms")) == prev_date]
                if day_bars:
                    total += day_bars[-1].get("turnover") or 0
        self._cache.set_json("market_prev_full", total)
        self._cache.set_json("market_prev_full_date", prev_date)
        return total

    async def archive_auction_seal(self, force: bool = False) -> None:
        """9:25 竞价终态：保存候选竞价封单金额到 DuckDB，并生成封单对比。"""
        if self._archive is None:
            return
        # 只在竞价时段（9:15-9:30）触发，其他时段冷启动跳过以省额度（9:25 cron 兜底）
        if not force and detect_phase(now_cn()) != "auction":
            return
        watchlist = self._cache.get_json("auction_candidates") or []
        meta = {w["thscode"]: w for w in watchlist if w.get("thscode")}
        codes = list(meta.keys())
        if not codes:
            return
        today = now_cn().strftime("%Y-%m-%d")
        rows = []
        snap: dict[str, dict] = {}
        for i in range(0, len(codes), 100):
            batch = codes[i:i + 100]
            data = await self._fetch("/api/a-share/auction/snapshot",
                                     params={"thscodes": ",".join(batch), "stage": "final"})
            if not isinstance(data, dict):
                continue
            for it in (data.get("item", []) or []):
                code = it.get("thscode")
                if not code:
                    continue
                unmatched = it.get("auction_unmatched") or 0
                price = it.get("auction_price") or 0
                pct = it.get("auction_pct") or 0
                seal = unmatched * AUCTION_LOT * price if pct >= AUCTION_LIMIT_PCT else None
                snap[code] = {
                    "auction_pct": pct,
                    "auction_amount": it.get("auction_amount") or 0,
                    "seal": seal,
                }
                rows.append({
                    "date": today,
                    "thscode": code,
                    "name": it.get("name", code),
                    "seal_amount": seal,
                    "auction_pct": pct,
                    "continue_day_cnt": (meta.get(code) or {}).get("continue_day_cnt", 1),
                    "limit_up_reason": (meta.get(code) or {}).get("limit_up_reason"),
                })
        if rows:
            self._archive.upsert_auction_seal(rows)

        # 盘后/重启后用 final 数据生成封单对比（今日 vs 昨日）；9:25 加单读 9:20 基线
        baseline = self._cache.get_json("auction_add_baseline") or {}
        compare = await self._build_auction_compare(meta, snap, baseline)
        self._cache.set_json("auction_seal_compare", compare)

    async def poll_news_flash(self) -> None:
        data = await self._fetch("/api/news/flash/list",
                                 params={"tag_id": 21103, "seq": "0"})
        if not isinstance(data, dict):
            return
        items = data.get("items", []) or []
        flash = []
        for it in items[:20]:
            if not isinstance(it, dict):
                continue
            flash.append({
                "id": it.get("id"),
                "title": it.get("title"),
                "summary": it.get("summary"),
                "url": it.get("encoded_url"),
                "create_time_ms": it.get("create_time_ms"),
            })
        self._cache.set_json("news_flash", flash)

    def _to_stats(self, stats: dict) -> dict:
        boards = {b.get("board_level"): b for b in stats.get("page_boards", [])}
        promo = {
            "1to2": (boards.get("two") or {}).get("promotion_rate"),
            "2to3": (boards.get("three") or {}).get("promotion_rate"),
            "3to4": (boards.get("four") or {}).get("promotion_rate"),
            "5plus": (boards.get("five_plus") or {}).get("promotion_rate"),
        }
        exact = stats.get("exact_boards", []) or []
        max_board = max((b.get("board_num", 1) for b in exact), default=1)
        return {
            "seal_rate": stats.get("seal_rate"),
            "open_stock_count": len(self._cache.get_snapshot("break_pool") or {}),
            "limit_up_stock_count": len(self._cache.get_snapshot("limit_up_pool") or {}),
            "limit_down_stock_count": self._cache.get_json("limit_down_count") or 0,
            "promotion_rates": promo,
            "max_board": max_board,
        }

    async def _compute_strategy(self) -> None:
        pool = self._cache.get_snapshot("limit_up_pool") or {}
        items = [_as_model(it) for it in pool.values()]

        # 主线题材：精确概念指数映射（批量 ths-index-list-by-stock）
        codes = [it.thscode for it in items]
        board_by_code = {it.thscode: it.continue_day_cnt for it in items}
        # 跌停池也一并取题材（用于各题材跌停数统计），但不参与主线计数
        down_pool = self._cache.get_snapshot("limit_down_pool") or {}
        all_codes = list(dict.fromkeys(codes + list(down_pool.keys())))
        concept_name: dict[str, str] = {}
        stock_concepts: dict[str, set[str]] = {}
        for i in range(0, len(all_codes), 100):
            batch = all_codes[i:i + 100]
            data = await self._fetch(
                "/api/a-share-index/constituents/ths-index-list-by-stock",
                params={"thscode": ",".join(batch), "type": "cn_concept"},
            )
            if not isinstance(data, dict):
                continue
            for entry in (data.get("item", []) or []):
                code = entry.get("thscode")
                if not code:
                    continue
                idx = entry.get("index_list", []) or []
                for x in idx:
                    if isinstance(x, dict) and x.get("type") == "cn_concept" and x.get("thscode"):
                        cth = x["thscode"]
                        if is_noise_concept(x.get("name", "")):
                            continue
                        concept_name[cth] = x.get("name", cth)
                        stock_concepts.setdefault(code, set()).add(cth)

        # 题材强度指数 TSI：广度 + 封单 + 身位 - 炸板（量能=0，调度器不拉历史成交额）
        seal_by_code = {it.thscode: (it.max_seal_money or it.seal_money or 0) for it in items}
        break_codes = set((self._cache.get_snapshot("break_pool") or {}).keys())
        lu_detail = {code: {"board": board_by_code.get(code, 1), "seal": seal_by_code.get(code, 0)} for code in codes}
        concept_stats = aggregate_concept_stats(lu_detail, break_codes, stock_concepts)
        concept_tsi_map = concept_tsi(concept_stats)

        # 个股 -> 概念名列表（供前端下钻过滤）
        stock_concept_names: dict[str, list[str]] = {
            code: [concept_name.get(c, c) for c in cs]
            for code, cs in stock_concepts.items()
        }

        top_concepts = sorted(concept_tsi_map.items(), key=lambda kv: (-kv[1], kv[0]))[: self._cfg.main_sector_top_n]

        # 主线：TSI 最高且有梯队（含 2 板及以上连板）的第一个；其余支线
        mainline_thscode = None
        sectors = []
        for c, tsi_score in top_concepts:
            st = concept_stats.get(c, {})
            n = st.get("lu", 0)
            has_ladder = st.get("board", 1) >= 2
            label = "支线"
            if mainline_thscode is None and has_ladder:
                label = "主线"
                mainline_thscode = c
            sectors.append({
                "name": concept_name.get(c, c),
                "limit_up_count": n,
                "tsi": tsi_score,
                "index_code": c,
                "index_pct": None,
                "label": label,
                "seal_money": st.get("seal", 0),
                "max_board": st.get("board", 1),
            })

        # 精确映射失败（概念计数为空）时降级回原来的词频聚合
        if not sectors:
            from app.services.sector_aggregator import aggregate_sectors
            sectors = aggregate_sectors(items)[: self._cfg.main_sector_top_n]
            for s in sectors:
                s["index_code"] = None
                s["index_pct"] = None
                s["label"] = "支线"

        # 取板块涨跌幅（精确映射时用 index_code 批量取）
        code_list = [s["index_code"] for s in sectors if s.get("index_code")]
        if code_list:
            idx = await self._fetch("/api/a-share-index/prices/snapshot",
                                    params={"thscodes": ",".join(code_list)})
            if isinstance(idx, dict):
                pct_by_code = {it["thscode"]: it.get("price_change_ratio_pct") for it in (idx.get("item", []) or [])}
                for s in sectors:
                    if s.get("index_code") in pct_by_code:
                        s["index_pct"] = pct_by_code[s["index_code"]]
        self._cache.set_json("main_sectors", sectors)

        # 负反馈题材：跌停家数最多的前 3 个概念（退潮避雷），排除主线题材
        mainline_codes = {s.get("index_code") for s in sectors if s.get("index_code")}
        down_snap = self._cache.get_snapshot("limit_down_pool") or {}
        down_concept_count: dict[str, int] = {}
        for code in down_snap.keys():
            for cth in (stock_concepts.get(code) or set()):
                if cth in mainline_codes:
                    continue
                down_concept_count[cth] = down_concept_count.get(cth, 0) + 1
        negative_sectors = []
        for cth, cnt in sorted(down_concept_count.items(), key=lambda kv: (-kv[1], kv[0]))[:3]:
            negative_sectors.append({
                "name": concept_name.get(cth, cth),
                "index_code": cth,
                "index_pct": None,
                "down_count": cnt,
            })
        neg_code_list = [s["index_code"] for s in negative_sectors if s.get("index_code")]
        if neg_code_list:
            neg_idx = await self._fetch("/api/a-share-index/prices/snapshot",
                                        params={"thscodes": ",".join(neg_code_list)})
            if isinstance(neg_idx, dict):
                pct_by_code = {it["thscode"]: it.get("price_change_ratio_pct") for it in (neg_idx.get("item", []) or [])}
                for s in negative_sectors:
                    if s.get("index_code") in pct_by_code:
                        s["index_pct"] = pct_by_code[s["index_code"]]
        self._cache.set_json("negative_sectors", negative_sectors)

        # 主线题材内涨幅 > 5% 的强势股
        mainline_surge = []
        if mainline_thscode:
            members = await self._fetch("/api/a-share-index/constituents/ths-stock-list",
                                        params={"thscode": mainline_thscode})
            name_by_code = {}
            member_codes = []
            if isinstance(members, dict):
                for m in (members.get("item", []) or []):
                    if m.get("thscode"):
                        member_codes.append(m["thscode"])
                        name_by_code[m["thscode"]] = m.get("name", m["thscode"])
            for i in range(0, len(member_codes), 100):
                batch = member_codes[i:i + 100]
                snap = await self._fetch("/api/a-share/prices/snapshot",
                                         params={"thscodes": ",".join(batch)})
                if isinstance(snap, dict):
                    for it in (snap.get("item", []) or []):
                        pct = it.get("price_change_ratio_pct")
                        if not (isinstance(pct, (int, float)) and 5 < pct < 9):
                            continue
                        code = it.get("thscode") or ""
                        ticker = it.get("ticker") or (code.split(".")[0] if code else "")
                        if code.upper().endswith(".BJ"):
                            continue  # 北交所
                        if ticker.startswith(("300", "301", "688")):
                            continue  # 创业板/科创板
                        name = name_by_code.get(code, code)
                        if "ST" in name.upper():
                            continue  # ST
                        mainline_surge.append({
                            "thscode": code,
                            "name": name,
                            "price_change_ratio_pct": pct,
                        })
            mainline_surge.sort(key=lambda x: -x["price_change_ratio_pct"])
        self._cache.set_json("mainline_surge", mainline_surge)

        # 首板信号（主线 = 属于主线题材指数；概念映射失败时降级词频）
        mainline_codes = {mainline_thscode} if mainline_thscode else set()
        main_names = {s["name"] for s in sectors}
        float_cap = self._cache.get_json("float_cap") or {}
        signals = []
        for it in items:
            if mainline_codes:
                is_main = bool((stock_concepts.get(it.thscode) or set()) & mainline_codes)
                sig = classify_first_board(it, main_names, float_cap, self._cfg, is_mainline=is_main)
            else:
                sig = classify_first_board(it, main_names, float_cap, self._cfg)
            if sig is not None:
                sig["concepts"] = stock_concept_names.get(it.thscode, [])
                signals.append(sig)
        signals.sort(key=lambda s: -s["score"])
        self._cache.set_json("first_board_signals", signals)

        # 首板一字封单：竞价涨停的首板（封板时间 <= 09:25），不混入 9:30 才涨停的票
        first_board_one_line = [
            {"thscode": it.thscode, "name": it.name,
             "reason": it.limit_up_reason,
             "seal_money": it.max_seal_money or it.seal_money or 0,
             "limit_up_time": it.limit_up_time}
            for it in items
            if it.continue_day_cnt == 1
            and (it.limit_up_time or "99:99") <= "09:25"
        ]
        first_board_one_line.sort(key=lambda x: -(x["seal_money"] or 0))
        self._cache.set_json("first_board_one_line", first_board_one_line)

        # 涨停池成交额（快照批量拉取 turnover）
        turnover_by_code: dict[str, float] = {}
        if codes:
            snap = await self._fetch("/api/a-share/prices/snapshot", params={"thscodes": ",".join(codes)})
            if isinstance(snap, dict):
                for q in (snap.get("item") or []):
                    if q.get("thscode") and q.get("turnover") is not None:
                        turnover_by_code[q["thscode"]] = q["turnover"]

        # 给涨停池/炸板池/跌停池回填概念名（供下钻过滤 + 各题材跌停数统计）
        pool_snap = self._cache.get_snapshot("limit_up_pool") or {}
        for code, item in pool_snap.items():
            item["concepts"] = stock_concept_names.get(code, [])
            tv = turnover_by_code.get(code)
            item["turnover"] = tv
            mc = float_cap.get(code)
            item["turnover_ratio_pct"] = round(tv / mc * 100, 2) if (tv and mc) else None
        self._cache.set_snapshot("limit_up_pool", pool_snap)
        break_snap = self._cache.get_snapshot("break_pool") or {}
        for code, item in break_snap.items():
            item["concepts"] = stock_concept_names.get(code, [])
        self._cache.set_snapshot("break_pool", break_snap)

        # 主线题材 theme_rank 已改由 LLM 判定（generate_theme_judgment），此处不再按字符关键词聚类
        down_snap = self._cache.get_snapshot("limit_down_pool") or {}
        for code, item in down_snap.items():
            item["concepts"] = stock_concept_names.get(code, [])
        self._cache.set_snapshot("limit_down_pool", down_snap)

        # 一进二汇总（晋级 + 掉队 + 晋级率）
        yesterday_first = set(self._cache.get_json("candidates") or [])
        summary = one_to_two_summary(items, yesterday_first)
        names = self._cache.get_json("candidate_names") or {}
        laggards = []
        lag_codes = summary["laggards"]
        for i in range(0, len(lag_codes), 100):
            batch = lag_codes[i:i + 100]
            snap = await self._fetch(
                "/api/a-share/prices/snapshot",
                params={"thscodes": ",".join(batch)},
            )
            pct_by_code = {}
            if isinstance(snap, dict):
                pct_by_code = {
                    it["thscode"]: it.get("price_change_ratio_pct")
                    for it in (snap.get("item", []) or [])
                }
            for c in batch:
                laggards.append({
                    "thscode": c,
                    "name": names.get(c, c),
                    "price_change_ratio_pct": pct_by_code.get(c),
                })
        self._cache.set_json("one_to_two", {
            "promoted": summary["promoted"],
            "laggards": laggards,
            "promotion_rate": summary["promotion_rate"],
        })

    async def daily_dict_load(self) -> None:
        catalog = await self._fetch("/api/a-share-index/catalog/ths-index-list",
                                    params={"tag": "cn_concept"})
        if isinstance(catalog, dict):
            self._cache.set_json("concept_catalog",
                                 {it["name"]: it["thscode"] for it in catalog.get("item", [])})
        prev_date = await self._get_prev_trading_date()
        if not prev_date:
            return
        yesterday_ms = _day_ms(prev_date)
        all_items = []
        page = 1
        while True:
            pool = await self._fetch("/api/a-share/special-data/limit-up-pool",
                                     params={"date_ms": yesterday_ms, "page": page, "size": 200})
            if not isinstance(pool, dict):
                return
            items = pool.get("item", []) or []
            all_items.extend(items)
            total = (pool.get("pagination") or {}).get("total", 0)
            if page * 200 >= total:
                break
            page += 1
        first_codes = []
        first_names = {}
        auction_candidates = []
        for it in all_items:
            code = it.get("thscode")
            if not code:
                continue
            if it.get("continue_day_cnt") == 1:
                first_codes.append(code)
                first_names[code] = it.get("name", code)
            auction_candidates.append({
                "thscode": code,
                "name": it.get("name", code),
                "continue_day_cnt": it.get("continue_day_cnt", 1),
                "limit_up_reason": it.get("limit_up_reason"),
            })
        self._cache.set_json("candidates", first_codes)
        self._cache.set_json("candidate_names", first_names)
        self._cache.set_json("auction_candidates", auction_candidates)

    async def _fetch_pool_all(self, date_ms: int) -> list[dict] | None:
        """分页拉全指定交易日涨停池（不过滤 ST，与 backtest_v2 一致）。

        拉取失败返回 None（与「当日确实无涨停」区分），调用方据此中止归档。
        """
        all_items: list[dict] = []
        page = 1
        while True:
            data = await self._fetch("/api/a-share/special-data/limit-up-pool",
                                     params={"date_ms": date_ms, "page": page, "size": 200})
            if not isinstance(data, dict):
                return None
            items = data.get("item", []) or []
            all_items.extend(items)
            total = (data.get("pagination") or {}).get("total", 0)
            if page * 200 >= total:
                break
            page += 1
        return all_items

    async def _archive_bars(self, codes: list[str], d_ms: int, d1_ms: int) -> None:
        end_ms = d1_ms + 86_400_000
        rows: list[dict] = []
        for i in range(0, len(codes), 10):
            batch = codes[i:i + 10]
            data = await self._fetch("/api/a-share/prices/historical-batch",
                                     params={"thscodes": ",".join(batch), "interval": "1d",
                                             "start": d_ms, "end": end_ms, "adjust": "none"})
            if not isinstance(data, dict):
                continue
            for stock in (data.get("item", []) or []):
                if not isinstance(stock, dict):
                    continue
                code = stock.get("thscode")
                for b in (stock.get("item", []) or []):
                    if not isinstance(b, dict):
                        continue
                    date = _ms_to_date(b.get("date_ms"))
                    if date is None:
                        continue
                    rows.append({
                        "date": date, "thscode": code,
                        "open_price": b.get("open_price"),
                        "high_price": b.get("high_price"),
                        "low_price": b.get("low_price"),
                        "close_price": b.get("close_price"),
                    })
        if rows:
            self._archive.upsert_daily_bars(rows)

    async def archive_eod(self, force: bool = False) -> None:
        """盘后归档：当日涨停池 + 封板率 + (当日池 ∪ 前一日池) 日线。幂等可重入。"""
        if self._archive is None:
            return
        # 只在盘后/休市触发，盘中冷启动跳过以省额度（15:10 cron 兜底）
        if not force and detect_phase(now_cn()) not in ("afterhours", "closed"):
            return
        ladder = await self._fetch("/api/a-share/special-data/limit-up-ladder")
        date_list = [d for d in ((ladder or {}).get("window") or {}).get("date_list", []) if d]
        if len(date_list) < 2:
            return
        d1, d = date_list[0], date_list[1]
        if self._archive.has_date(d1):
            return

        d1_ms, d_ms = _day_ms(d1), _day_ms(d)

        # D1 涨停池：拉取失败直接中止，下次重试（避免把失败当「无涨停」写死）
        d1_pool = await self._fetch_pool_all(d1_ms)
        if d1_pool is None:
            return
        d1_concepts = await self._fetch_concept_names([it.get("thscode") for it in d1_pool if it.get("thscode")])
        self._archive.replace_limit_up(d1, _pool_rows(d1, d1_pool, d1_concepts))

        # D1 情绪统计（稍后与完成标记一起写）
        stats = await self._fetch("/api/a-share/special-data/limit-up-statistics",
                                  params={"date": d1})

        # 前一日池：归档优先；缺失则补归档（首次运行/漏归档自愈）
        d_codes = self._archive.pool_codes(d)
        if not d_codes:
            d_pool = await self._fetch_pool_all(d_ms)
            if d_pool is not None:
                self._archive.replace_limit_up(d, _pool_rows(d, d_pool))
                d_codes = [it.get("thscode") for it in d_pool if it.get("thscode")]
        d1_codes = [it.get("thscode") for it in d1_pool if it.get("thscode")]

        # D1 炸板池 + 个股->概念映射（供本地回测 TSI 口径）
        break_codes = []
        bp = await self._fetch("/api/a-share/special-data/limit-break-pool",
                               params={"date_ms": d1_ms, "page": 1, "size": 200})
        if isinstance(bp, dict):
            break_codes = [it.get("thscode") for it in (bp.get("item") or []) if it.get("thscode")]
        self._archive.replace_break_pool(d1, break_codes)

        concept_rows: list[tuple[str, str]] = []
        for i in range(0, len(d1_codes), 100):
            batch = d1_codes[i:i + 100]
            data = await self._fetch("/api/a-share-index/constituents/ths-index-list-by-stock",
                                     params={"thscode": ",".join(batch), "type": "cn_concept"})
            if isinstance(data, dict):
                for entry in (data.get("item") or []):
                    code = entry.get("thscode")
                    if not code:
                        continue
                    for x in (entry.get("index_list") or []):
                        if isinstance(x, dict) and x.get("thscode") and not is_noise_concept(x.get("name", "")):
                            concept_rows.append((code, x["thscode"]))
        self._archive.replace_stock_concepts(d1, concept_rows)

        union = list(dict.fromkeys(d_codes + d1_codes))
        await self._archive_bars(union, d_ms, d1_ms)

        # 主题热度榜归档（题材轮动历史：最强前3 + 最弱后3）
        theme_rank = self._cache.get_json("theme_rank") or []
        if theme_rank:
            self._archive.save_theme_rank(d1, theme_rank[:3], list(reversed(theme_rank[-3:])))

        # 完成标记最后写：所有步骤成功后 has_date(d1) 才为真（幂等可重入）
        self._archive.upsert_daily_stats({
            "date": d1,
            "seal_rate": stats.get("seal_rate") if isinstance(stats, dict) else None,
            "limit_up_count": stats.get("limit_up_stock_count") if isinstance(stats, dict) else None,
            "open_count": stats.get("open_stock_count") if isinstance(stats, dict) else None,
        })

    async def _fetch_concept_rows(self, codes: list[str]) -> list[tuple[str, str]]:
        """个股->概念映射（当前关系，历史近似）。"""
        rows: list[tuple[str, str]] = []
        for i in range(0, len(codes), 100):
            batch = codes[i:i + 100]
            data = await self._fetch("/api/a-share-index/constituents/ths-index-list-by-stock",
                                     params={"thscode": ",".join(batch), "type": "cn_concept"})
            if isinstance(data, dict):
                for entry in (data.get("item") or []):
                    code = entry.get("thscode")
                    if not code:
                        continue
                    for x in (entry.get("index_list") or []):
                        if isinstance(x, dict) and x.get("thscode") and not is_noise_concept(x.get("name", "")):
                            rows.append((code, x["thscode"]))
        return rows

    async def _fetch_concept_names(self, codes: list[str]) -> dict[str, list[str]]:
        """个股 -> 概念名列表（供主题聚类兜底匹配，归档用）。"""
        stock_names: dict[str, list[str]] = {}
        for i in range(0, len(codes), 100):
            batch = codes[i:i + 100]
            data = await self._fetch("/api/a-share-index/constituents/ths-index-list-by-stock",
                                     params={"thscode": ",".join(batch), "type": "cn_concept"})
            if not isinstance(data, dict):
                continue
            for entry in (data.get("item") or []):
                code = entry.get("thscode")
                if not code:
                    continue
                names = [x.get("name") for x in (entry.get("index_list") or [])
                         if isinstance(x, dict) and x.get("type") == "cn_concept"
                         and x.get("name") and not is_noise_concept(x.get("name"))]
                if names:
                    stock_names[code] = names
        return stock_names

    async def _backfill_bars(self, codes: list[str], start_ms: int, end_ms: int) -> None:
        """批量拉日线并归档。"""
        rows = []
        for i in range(0, len(codes), 10):
            batch = codes[i:i + 10]
            data = await self._fetch("/api/a-share/prices/historical-batch",
                                     params={"thscodes": ",".join(batch), "interval": "1d",
                                             "start": start_ms, "end": end_ms, "adjust": "none"})
            if not isinstance(data, dict):
                continue
            for stock in (data.get("item", []) or []):
                if not isinstance(stock, dict):
                    continue
                code = stock.get("thscode")
                for b in (stock.get("item", []) or []):
                    if not isinstance(b, dict):
                        continue
                    date = _ms_to_date(b.get("date_ms"))
                    if date is None:
                        continue
                    rows.append({
                        "date": date, "thscode": code,
                        "open_price": b.get("open_price"),
                        "high_price": b.get("high_price"),
                        "low_price": b.get("low_price"),
                        "close_price": b.get("close_price"),
                    })
        if rows:
            self._archive.upsert_daily_bars(rows)

    async def backfill_archive(self, days: int = 30) -> int:
        """一次性补归档最近 N 个交易日（涨停池/炸板池/概念映射/日线）。返回归档天数。"""
        if self._archive is None:
            return 0
        ladder = await self._fetch("/api/a-share/special-data/limit-up-ladder")
        date_list = [d for d in ((ladder or {}).get("window") or {}).get("date_list", []) if d]
        if not date_list:
            return 0
        date_list = date_list[:days]

        existing = set(self._archive.trading_dates(days))
        all_codes: set[str] = set()
        count = 0
        for d in date_list:
            if d in existing:
                continue
            d_ms = _day_ms(d)
            pool = await self._fetch_pool_all(d_ms)
            if pool is None:
                continue
            self._archive.replace_limit_up(d, _pool_rows(d, pool))
            bp = await self._fetch("/api/a-share/special-data/limit-break-pool",
                                   params={"date_ms": d_ms, "page": 1, "size": 200})
            break_codes = [it.get("thscode") for it in (bp.get("item") or []) if it.get("thscode")] if isinstance(bp, dict) else []
            self._archive.replace_break_pool(d, break_codes)
            codes = [it.get("thscode") for it in pool if it.get("thscode")]
            concept_rows = await self._fetch_concept_rows(codes)
            self._archive.replace_stock_concepts(d, concept_rows)
            all_codes.update(codes)
            count += 1

        # 日线（覆盖整个窗口 + 最后一日次日）
        if all_codes and date_list:
            start_ms = _day_ms(date_list[-1])
            end_ms = _day_ms(date_list[0]) + 86_400_000
            await self._backfill_bars(list(all_codes), start_ms, end_ms)
        return count

    async def tick_high(self) -> None:
        phase = detect_phase(now_cn())
        if phase == "auction":
            stage = "final" if now_cn().strftime("%H:%M") >= "09:25" else "live"
            await self.poll_auction(stage)
            # 竞价时段清空「首板一字封单」，避免沿用上一交易日数据
            self._cache.set_json("first_board_one_line", [])
        elif phase == "intraday":
            if self._cache.get_json("float_cap_date") != now_cn().strftime("%Y-%m-%d"):
                await self.build_full_float_cap()
            await self.poll_limit_up_pool()
            await self.poll_break_pool()
            await self.poll_market_indexes()

    async def tick_mid(self) -> None:
        phase = detect_phase(now_cn())
        if phase == "intraday":
            await self.poll_mid_freq()
            await self.paper_trade_tick()
        elif phase == "afterhours":
            # 盘后市场已收，只推进模拟盘，不再高频轮询（省 API 额度）
            await self.paper_trade_tick()


def _yesterday_midnight_ms() -> int:
    y = (now_cn() - timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
    return int(y.timestamp() * 1000)


def _as_model(d: dict):
    from app.models.schemas import LimitUpPoolItem
    return LimitUpPoolItem(**d)


def _pool_rows(date: str, items: list[dict], concepts_map: dict[str, list[str]] | None = None) -> list[dict]:
    return [{
        "date": date,
        "thscode": it.get("thscode"),
        "name": it.get("name"),
        "limit_up_time": it.get("limit_up_time"),
        "reason": it.get("limit_up_reason"),
        "continue_day_cnt": it.get("continue_day_cnt") or 0,
        "seal_money": it.get("seal_money"),
        "max_seal_money": it.get("max_seal_money"),
        "concepts": json.dumps(concepts_map.get(it.get("thscode"), []) if concepts_map else [], ensure_ascii=False),
    } for it in items if it.get("thscode")]


def _day_ms(d: str) -> int:
    return int(datetime.strptime(d, "%Y-%m-%d").replace(tzinfo=CN_TZ).timestamp() * 1000)


def _ms_to_date(ms) -> str | None:
    if not isinstance(ms, (int, float)):
        return None
    return datetime.fromtimestamp(ms / 1000, tz=CN_TZ).strftime("%Y-%m-%d")


def _half_hour_bucket(dt) -> str:
    """把时间归到半小时桶：:00 或 :30，用于「较前日同时」对齐。午休成交额冻结，归到 11:30 桶。"""
    minute = 0 if dt.minute < 30 else 30
    hm = f"{dt.hour:02d}:{minute:02d}"
    if hm in ("12:00", "12:30"):
        return "11:30"
    return hm
