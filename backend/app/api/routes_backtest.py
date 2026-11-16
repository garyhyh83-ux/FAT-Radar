from __future__ import annotations
from fastapi import APIRouter, Request
from app.storage.redis_cache import RedisCache
from app.services.backtest import compute_backtest
from app.services.backtest_v2 import compute_backtest_v2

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
