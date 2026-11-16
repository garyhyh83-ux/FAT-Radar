from __future__ import annotations
from fastapi import APIRouter, Request
from app.storage.redis_cache import RedisCache
from app.services.backtest import compute_backtest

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
