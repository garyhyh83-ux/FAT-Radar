from __future__ import annotations
from fastapi import APIRouter, HTTPException, Request
from app.storage.redis_cache import RedisCache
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
