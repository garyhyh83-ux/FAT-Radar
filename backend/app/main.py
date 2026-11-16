from __future__ import annotations
from contextlib import asynccontextmanager
import redis as redis_lib
from fastapi import FastAPI
from apscheduler.schedulers.asyncio import AsyncIOScheduler
from app.core.config import get_settings
from app.core.ws_manager import ConnectionManager
from app.clients.ths_client import ThsClient
from app.api.routes_market import router as market_router
from app.api.routes_stock import router as stock_router
from app.api.routes_backtest import router as backtest_router
from app.api.ws_endpoint import router as ws_router
from app.storage.redis_cache import RedisCache
from app.schedulers.market_jobs import MarketJobs


def create_app(cache: RedisCache | None = None, start_scheduler: bool = False) -> FastAPI:
    settings = get_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        try:
            if start_scheduler:
                scheduler = AsyncIOScheduler(timezone="Asia/Shanghai")
                jobs = MarketJobs(client=app.state.ths, cache=app.state.cache,
                                  ws=app.state.ws_manager, cfg=settings)
                scheduler.add_job(jobs.tick_high, "interval", seconds=settings.high_freq_seconds)
                scheduler.add_job(jobs.tick_mid, "interval", seconds=settings.mid_freq_seconds)
                scheduler.add_job(jobs.daily_dict_load, "cron", hour=9, minute=0)
                scheduler.add_job(jobs.build_full_float_cap, "cron", hour=9, minute=25)
                scheduler.start()
                app.state.scheduler = scheduler
            yield
        finally:
            if start_scheduler:
                app.state.scheduler.shutdown(wait=False)
            await app.state.ths.close()
            app.state.cache.close()

    app = FastAPI(lifespan=lifespan)
    app.state.settings = settings
    if cache is None:
        cache = RedisCache(redis_lib.from_url(settings.redis_url, decode_responses=True))
    app.state.cache = cache
    app.state.ws_manager = ConnectionManager()
    app.state.ths = ThsClient(api_key=settings.ths_api_key, base_url=settings.ths_base_url)
    app.include_router(market_router)
    app.include_router(ws_router)
    app.include_router(stock_router)
    app.include_router(backtest_router)
    return app


app = create_app(start_scheduler=True)
