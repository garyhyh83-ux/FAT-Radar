from __future__ import annotations
from datetime import datetime, timedelta
from app.core.config import Settings, detect_phase
from app.storage.redis_cache import RedisCache
from app.services.snapshot_diff import diff_limit_up_pool


class MarketJobs:
    def __init__(self, client, cache: RedisCache, ws, cfg: Settings | None):
        self._client = client
        self._cache = cache
        self._ws = ws
        self._cfg = cfg or Settings()

    async def poll_limit_up_pool(self) -> None:
        data = await self._client.get("/api/a-share/special-data/limit-up-pool",
                                      params={"page": 1, "size": 200, "sort_field": "limit_up_time"})
        items = data.get("item", []) if isinstance(data, dict) else []
        cur = {it["thscode"]: it for it in items}
        prev = self._cache.get_snapshot("limit_up_pool") or {}
        prev_models = {k: _as_model(v) for k, v in prev.items()}
        cur_models = {k: _as_model(v) for k, v in cur.items()}

        events = diff_limit_up_pool(prev_models, cur_models, self._cfg.seal_drop_pct)
        self._cache.set_snapshot("limit_up_pool", cur)
        if events:
            await self._ws.broadcast({"type": "FLASH_EVENT", "events": events})

    async def poll_break_pool(self) -> None:
        data = await self._client.get("/api/a-share/special-data/limit-break-pool",
                                      params={"page": 1, "size": 200})
        items = data.get("item", []) if isinstance(data, dict) else []
        self._cache.set_snapshot("break_pool", {it["thscode"]: it for it in items})

    async def poll_auction(self) -> None:
        candidates = self._cache.get_json("candidates") or []
        auction = self._cache.get_snapshot("auction") or {}
        cap = self._cache.get_json("float_cap") or {}
        for i in range(0, len(candidates), 100):
            batch = candidates[i:i + 100]
            data = await self._client.get("/api/a-share/auction/snapshot",
                                          params={"thscodes": ",".join(batch), "stage": "live"})
            items = data.get("item", []) if isinstance(data, dict) else []
            for it in items:
                auction[it["thscode"]] = it
                if "float_market_cap" in it:
                    cap[it["thscode"]] = it["float_market_cap"]
        self._cache.set_snapshot("auction", auction)
        self._cache.set_json("float_cap", cap)

    async def poll_mid_freq(self) -> None:
        stats = await self._client.get("/api/a-share/special-data/limit-up-statistics")
        if isinstance(stats, dict):
            self._cache.set_json("stats", self._to_stats(stats))
        sky = await self._client.get("/api/a-share/special-data/skyrocket-list",
                                     params={"period": "hour", "limit": 30})
        if isinstance(sky, dict):
            self._cache.set_json("skyrocket", sky.get("item", []))
        ladder = await self._client.get("/api/a-share/special-data/limit-up-ladder")
        if isinstance(ladder, dict):
            self._cache.set_json("ladder", ladder.get("item", []))
        down = await self._client.get("/api/a-share/special-data/limit-down-pool",
                                      params={"page": 1, "size": 1})
        if isinstance(down, dict):
            self._cache.set_json("limit_down_count", (down.get("pagination") or {}).get("total", 0))

    def _to_stats(self, stats: dict) -> dict:
        boards = {b.get("board_level"): b for b in stats.get("page_boards", [])}
        promo = {
            "1to2": (boards.get("two") or {}).get("promotion_rate"),
            "2to3": (boards.get("three") or {}).get("promotion_rate"),
            "3to4": (boards.get("four") or {}).get("promotion_rate"),
            "5plus": (boards.get("five_plus") or {}).get("promotion_rate"),
        }
        return {
            "seal_rate": stats.get("seal_rate"),
            "open_stock_count": stats.get("open_stock_count", 0),
            "limit_up_stock_count": stats.get("limit_up_stock_count", 0),
            "limit_down_stock_count": self._cache.get_json("limit_down_count") or 0,
            "promotion_rates": promo,
        }

    async def daily_dict_load(self) -> None:
        catalog = await self._client.get("/api/a-share-index/catalog/ths-index-list",
                                         params={"tag": "cn_concept"})
        if isinstance(catalog, dict):
            self._cache.set_json("concept_catalog",
                                 {it["name"]: it["thscode"] for it in catalog.get("item", [])})
        yesterday_ms = _yesterday_midnight_ms()
        pool = await self._client.get("/api/a-share/special-data/limit-up-pool",
                                      params={"date_ms": yesterday_ms, "page": 1, "size": 200})
        if isinstance(pool, dict):
            first = [it["thscode"] for it in pool.get("item", []) if it.get("continue_day_cnt") == 1]
            self._cache.set_json("candidates", first)

    async def tick_high(self) -> None:
        phase = detect_phase(datetime.now())
        if phase == "auction":
            await self.poll_auction()
        elif phase == "intraday":
            await self.poll_limit_up_pool()
            await self.poll_break_pool()

    async def tick_mid(self) -> None:
        if detect_phase(datetime.now()) in ("intraday", "afterhours"):
            await self.poll_mid_freq()


def _yesterday_midnight_ms() -> int:
    y = (datetime.now() - timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
    return int(y.timestamp() * 1000)


def _as_model(d: dict):
    from app.models.schemas import LimitUpPoolItem
    return LimitUpPoolItem(**d)
