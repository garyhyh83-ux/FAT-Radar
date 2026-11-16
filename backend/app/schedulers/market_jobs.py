from __future__ import annotations
from app.core.config import Settings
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


def _as_model(d: dict):
    from app.models.schemas import LimitUpPoolItem
    return LimitUpPoolItem(**d)
