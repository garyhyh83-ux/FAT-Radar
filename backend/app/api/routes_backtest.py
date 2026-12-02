from __future__ import annotations
from fastapi import APIRouter, HTTPException, Request, UploadFile, File
from app.storage.redis_cache import RedisCache
from app.core.config import now_cn
from app.services.backtest import compute_backtest
from app.services.backtest_v2 import compute_backtest_v2, compute_backtest_v2_local
from app.services.sim_trade import simulate_trade, init_paper_state

router = APIRouter()


@router.get("/api/radar/backtest")
async def backtest(request: Request, days: int = 30):
    days = max(1, min(days, 60))
    cache: RedisCache = request.app.state.cache
    client = request.app.state.ths

    key = f"backtest:{days}"
    cached = cache.get_json(key)
    if cached is not None:
        return cached

    result = await compute_backtest(client, days)
    cache.set_json(key, result, ttl=3600)
    return result


@router.get("/api/radar/backtest-v2")
async def backtest_v2(request: Request, days: int = 30):
    days = max(1, min(days, 30))
    cache: RedisCache = request.app.state.cache
    key = f"backtest_v2:{days}"
    cached = cache.get_json(key)
    if cached is not None:
        return cached
    float_cap = cache.get_json("float_cap") or {}
    result = await compute_backtest_v2(request.app.state.ths, float_cap, days)
    cache.set_json(key, result, ttl=86400)
    return result


@router.get("/api/radar/backtest-v2/local")
async def backtest_v2_local(request: Request, days: int = 30):
    days = max(1, min(days, 30))
    archive = request.app.state.archive
    if archive is None:
        raise HTTPException(status_code=503, detail="归档未启用")
    float_cap = request.app.state.cache.get_json("float_cap") or {}
    return compute_backtest_v2_local(archive, float_cap, days)


@router.get("/api/radar/sim-trade")
async def sim_trade(request: Request, days: int = 20):
    days = max(1, min(days, 30))
    archive = request.app.state.archive
    if archive is None:
        raise HTTPException(status_code=503, detail="归档未启用")
    return simulate_trade(archive, days)


@router.get("/api/radar/paper-trade")
async def paper_trade(request: Request):
    cache = request.app.state.cache
    return cache.get_json("paper_trade") or init_paper_state()


@router.post("/api/radar/paper-trade/reset")
async def paper_trade_reset(request: Request):
    cache = request.app.state.cache
    state = init_paper_state()
    cache.set_json("paper_trade", state)
    return state


@router.get("/api/radar/paper-trade-attribution")
async def paper_trade_attribution(request: Request):
    """模拟盘策略归因（LLM）。"""
    cache = request.app.state.cache
    archive = getattr(request.app.state, "archive", None)
    llm = getattr(request.app.state, "llm", None)
    app_settings = getattr(request.app.state, "app_settings", None)
    if llm is None or not getattr(llm, "configured", False) or (app_settings is not None and not app_settings.is_on("paper_attribution")):
        return {}
    key = "paper_trade_attribution"
    cached = cache.get_json(key)
    if cached is not None:
        return cached

    from app.services.daily_review import generate_attribution

    paper = cache.get_json("paper_trade") or {}
    trades = paper.get("trades") or []
    start_capital = paper.get("start_capital") or 30000
    capital = paper.get("capital") or 0
    holding = paper.get("holding")
    final_value = capital
    if holding:
        final_value += (holding.get("shares") or 0) * (holding.get("price") or 0)
    return_pct = round((final_value - start_capital) / start_capital * 100, 2) if start_capital else 0

    trades_ctx = []
    for t in trades:
        bd = t.get("buy_date")
        stats = archive.get_daily_stats(bd) if archive and bd else {}
        trades_ctx.append({
            "name": t.get("name"),
            "concept": t.get("concept"),
            "buy_date": bd,
            "sell_date": t.get("sell_date"),
            "sell_method": t.get("sell_method"),
            "pnl_pct": t.get("pnl_pct"),
            "buy_context": stats,
        })

    context = {
        "strategy": "主线首板打板 + 集合竞价卖",
        "overall_return_pct": return_pct,
        "trade_count": len(trades_ctx),
        "trades": trades_ctx,
    }
    try:
        content = await generate_attribution(context, llm)
    except Exception:
        return {}
    result = {"content": content}
    cache.set_json(key, result, ttl=3600)
    return result


@router.post("/api/radar/intraday-chat")
async def intraday_chat(request: Request):
    """模式二：盘中实时参谋（问答）。"""
    llm = getattr(request.app.state, "llm", None)
    app_settings = getattr(request.app.state, "app_settings", None)
    if llm is None or not getattr(llm, "configured", False) or (app_settings is not None and not app_settings.is_on("chat")):
        return {"reply": ""}
    body = await request.json()
    message = body.get("message", "") if isinstance(body, dict) else ""
    if not message.strip():
        return {"reply": ""}
    from app.services.daily_review import build_intraday_context, generate_intraday_chat
    context = build_intraday_context(request.app.state.cache)
    try:
        reply = await generate_intraday_chat(context, message, llm)
    except Exception:
        return {"reply": ""}
    return {"reply": reply}


@router.get("/api/radar/next-day-candidates")
async def next_day_candidates(request: Request):
    """AI 筛选次日一进二候选（首板挖掘）。"""
    cache = request.app.state.cache
    llm = getattr(request.app.state, "llm", None)
    if llm is None:
        return []
    key = "next_day_candidates"
    cached = cache.get_json(key)
    if cached is not None:
        return cached

    from app.services.daily_review import generate_next_day_candidates, parse_json_array

    main_sectors = cache.get_json("main_sectors") or []
    # 剔除首板一字（开盘即封死，买不进，不适合一进二）
    first_boards = [
        f for f in (cache.get_json("first_board_signals") or [])
        if not ((f.get("limit_up_time") or "99:99") <= "09:30" and (f.get("open_times") or 0) == 0)
    ]
    stats = cache.get_json("stats") or {}
    context = {
        "emotion": (stats.get("sentiment") or {}).get("phase"),
        "mainline": [{"name": s.get("name"), "tsi": s.get("tsi")} for s in main_sectors[:3]],
        "first_boards": [
            {"thscode": f.get("thscode"), "name": f.get("name"), "reason": f.get("reason"),
             "seal_money": round((f.get("seal_money") or 0) / 1e8, 2),
             "limit_up_time": f.get("limit_up_time"),
             "concepts": f.get("concepts")}
            for f in first_boards
        ],
    }
    try:
        content = await generate_next_day_candidates(context, llm)
        candidates = parse_json_array(content)
    except Exception:
        candidates = []
    cache.set_json(key, candidates, ttl=1800)
    return candidates


def _to_thscode(code: str) -> str:
    """6 位代码 或 SZ/SH/BJ+6位 → 带交易所后缀的 thscode。"""
    code = (code or "").strip().upper()
    if not code:
        return ""
    if "." in code:
        return code
    if len(code) == 8 and code[:2] in ("SZ", "SH", "BJ"):
        return code[2:] + "." + code[:2]
    if code.startswith("6") or code.startswith("9"):
        return code + ".SH"
    if code.startswith("4") or code.startswith("8"):
        return code + ".BJ"
    return code + ".SZ"


def _parse_watchlist_text(text: str) -> list[dict]:
    """解析备选库文本（tab 分隔：代码 名称 概念...），返回 [{thscode, name}]。"""
    items: list[dict] = []
    seen: set[str] = set()
    for line in text.splitlines():
        line = line.strip()
        if not line:
            continue
        cols = line.split("\t")
        code = cols[0].strip() if cols else ""
        if not code or code in ("代码", "code", "Code"):
            continue
        name = cols[1].strip() if len(cols) > 1 else ""
        t = _to_thscode(code)
        if not t or t in seen:
            continue
        seen.add(t)
        items.append({"thscode": t, "name": name or code})
    return items


@router.post("/api/radar/watchlist")
async def watchlist_import(request: Request):
    """导入备选库（text 为文件内容，或 codes 为代码列表）。"""
    cache = request.app.state.cache
    body = await request.json()
    text = body.get("text", "") if isinstance(body, dict) else ""
    items = _parse_watchlist_text(text) if text else []
    if not items:
        codes = body.get("codes", []) if isinstance(body, dict) else []
        items = [{"thscode": _to_thscode(str(c)), "name": str(c)} for c in codes if _to_thscode(str(c))]
    cache.set_json("watchlist", items)
    return {"count": len(items)}


@router.post("/api/radar/watchlist/upload")
async def watchlist_upload(request: Request, file: UploadFile = File(...)):
    """上传备选库文件（GBK/UTF-8 自适应），解析并保存。"""
    cache = request.app.state.cache
    raw = await file.read()
    text = None
    for enc in ("utf-8", "gbk", "gb18030"):
        try:
            text = raw.decode(enc)
            break
        except Exception:
            continue
    if text is None:
        text = raw.decode("utf-8", errors="ignore")
    items = _parse_watchlist_text(text)
    cache.set_json("watchlist", items)
    return {"count": len(items)}


@router.get("/api/radar/watchlist")
async def watchlist_get(request: Request):
    items = request.app.state.cache.get_json("watchlist") or []
    return {"count": len(items), "items": items}


@router.get("/api/radar/watchlist-scan")
async def watchlist_scan(request: Request):
    """扫描备选库：TSI 前三主线 + 涨幅 5%~9%。"""
    cache = request.app.state.cache
    client = request.app.state.ths
    watchlist = cache.get_json("watchlist") or []
    if not watchlist:
        return []

    from app.services.theme_cluster import load_themes
    theme_rank = cache.get_json("theme_rank") or []
    top3_names = [t.get("name") for t in theme_rank[:3] if t.get("name")]
    top3_keywords: list[str] = []
    for t in load_themes():
        if t.get("name") in top3_names:
            top3_keywords.extend(t.get("keywords", []))

    thscodes = [it.get("thscode") for it in watchlist if it.get("thscode")]
    name_map = {it.get("thscode"): it.get("name") for it in watchlist}

    snapshots: dict = {}
    for i in range(0, len(thscodes), 100):
        batch = thscodes[i:i + 100]
        data = await client.get("/api/a-share/prices/snapshot", params={"thscodes": ",".join(batch)})
        for it in (data or {}).get("item") or []:
            if it.get("thscode"):
                snapshots[it["thscode"]] = it

    candidates: list[str] = []
    for t in thscodes:
        pct = (snapshots.get(t) or {}).get("price_change_ratio_pct")
        if pct is not None and 5 < pct < 9:
            candidates.append(t)

    result: list = []
    for i in range(0, len(candidates), 100):
        batch = candidates[i:i + 100]
        data = await client.get(
            "/api/a-share-index/constituents/ths-index-list-by-stock",
            params={"thscode": ",".join(batch), "type": "cn_concept"},
        )
        for entry in (data or {}).get("item") or []:
            stock = entry.get("thscode")
            concepts = " ".join(str(x.get("name")) for x in (entry.get("index_list") or []) if x.get("name"))
            if any(kw and kw.upper() in concepts.upper() for kw in top3_keywords):
                snap = snapshots.get(stock) or {}
                result.append({
                    "thscode": stock,
                    "ticker": (snap.get("ticker") or stock.split(".")[0]),
                    "name": name_map.get(stock) or snap.get("name"),
                    "price_change_ratio_pct": snap.get("price_change_ratio_pct"),
                    "last_price": snap.get("last_price"),
                })

    result.sort(key=lambda x: -(x.get("price_change_ratio_pct") or 0))
    return result


@router.get("/api/radar/theme-rotation")
async def theme_rotation(request: Request, days: int = 20):
    """近 N 个交易日的主题热度榜（题材轮动历史）。"""
    days = max(1, min(days, 60))
    archive = getattr(request.app.state, "archive", None)
    if archive is None:
        return []
    return archive.get_theme_rank_history(days)


@router.get("/api/radar/user-trades")
async def user_trades_get(request: Request, date: str | None = None):
    """某天的用户完整成交流水；date 缺省时取最新有流水的交易日。"""
    archive = getattr(request.app.state, "archive", None)
    if archive is None:
        return []
    if date is None:
        dates = archive.list_user_trade_dates()
        if not dates:
            return []
        date = dates[0]
    return archive.get_user_trades(date)


@router.post("/api/radar/user-trades")
async def user_trades_set(request: Request):
    """保存某天的用户完整成交流水（用于复盘）。"""
    archive = getattr(request.app.state, "archive", None)
    body = await request.json()
    date = body.get("date") if isinstance(body, dict) else None
    records = body.get("records", []) if isinstance(body, dict) else body
    if archive is not None and date:
        archive.save_user_trades(date, records)
    return {"date": date, "count": len(records)}


@router.get("/api/radar/user-positions")
async def user_positions(request: Request):
    """累计净持仓（所有交易日买入-卖出，仅保留净多头），未卖出的持仓跨天保留。"""
    archive = getattr(request.app.state, "archive", None)
    if archive is None:
        return []
    return archive.get_user_positions()


@router.get("/api/radar/holdings-quotes")
async def holdings_quotes(request: Request, codes: str):
    """批量获取持仓股实时快照（last_price / price_change_ratio_pct）。codes 为逗号分隔 thscode。"""
    cache = request.app.state.cache
    client = request.app.state.ths
    key = f"holdings_quotes:{codes}"
    cached = cache.get_json(key)
    if cached is not None:
        return cached
    result: dict = {}
    try:
        data = await client.get("/api/a-share/prices/snapshot", params={"thscodes": codes})
        for it in (data or {}).get("item") or []:
            if not isinstance(it, dict):
                continue
            code = it.get("thscode") or it.get("ticker")
            result[code] = {
                "last_price": it.get("last_price"),
                "price_change_ratio_pct": it.get("price_change_ratio_pct"),
            }
    except Exception:
        pass
    cache.set_json(key, result, ttl=30)
    return result


@router.get("/api/radar/daily-review")
async def daily_review(request: Request):
    """今日盘后复盘报告。"""
    today = now_cn().strftime("%Y-%m-%d")
    cache = request.app.state.cache
    cached = cache.get_json(f"daily_review:{today}")
    if cached is not None:
        return cached
    archive = getattr(request.app.state, "archive", None)
    content = archive.get_report(today, "afterhours") if archive else None
    return {"content": content} if content else {}


@router.post("/api/radar/daily-review/regenerate")
async def daily_review_regenerate(request: Request):
    """重新生成今日复盘报告。"""
    jobs = getattr(request.app.state, "jobs", None)
    if jobs is None:
        return {"error": "jobs 未初始化"}
    try:
        await jobs.generate_daily_review()
    except Exception as e:
        return {"error": f"{type(e).__name__}: {e}"}
    today = now_cn().strftime("%Y-%m-%d")
    return request.app.state.cache.get_json(f"daily_review:{today}") or {}


@router.get("/api/radar/premarket-review")
async def premarket_review(request: Request):
    """今日盘前简报。"""
    today = now_cn().strftime("%Y-%m-%d")
    cache = request.app.state.cache
    cached = cache.get_json(f"premarket_review:{today}")
    if cached is not None:
        return cached
    archive = getattr(request.app.state, "archive", None)
    content = archive.get_report(today, "premarket") if archive else None
    return {"content": content} if content else {}


@router.post("/api/radar/premarket-review/regenerate")
async def premarket_review_regenerate(request: Request):
    """重新生成今日盘前简报。"""
    jobs = getattr(request.app.state, "jobs", None)
    if jobs is None:
        return {"error": "jobs 未初始化"}
    try:
        await jobs.generate_premarket_review()
    except Exception as e:
        return {"error": f"{type(e).__name__}: {e}"}
    today = now_cn().strftime("%Y-%m-%d")
    return request.app.state.cache.get_json(f"premarket_review:{today}") or {}


@router.get("/api/radar/reviews")
async def reviews(request: Request, date: str):
    """某天的历史报告（盘前/盘后）。"""
    archive = getattr(request.app.state, "archive", None)
    if archive is None:
        return {"date": date, "reports": {}}
    reports = {}
    for t in ("premarket", "afterhours"):
        c = archive.get_report(date, t)
        if c:
            reports[t] = c
    return {"date": date, "reports": reports}


@router.get("/api/radar/review-dates")
async def review_dates(request: Request):
    """已有报告的日期列表（降序）。"""
    archive = getattr(request.app.state, "archive", None)
    return archive.list_report_dates() if archive else []
