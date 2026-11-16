from __future__ import annotations
from contextlib import asynccontextmanager
from fastapi import FastAPI
from app.core.config import get_settings
from app.core.ws_manager import ConnectionManager
from app.api.routes_market import router as market_router
from app.api.ws_endpoint import router as ws_router
from app.storage.redis_cache import RedisCache


def create_app(cache: RedisCache | None = None, start_scheduler: bool = False) -> FastAPI:
    settings = get_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        # 测试/无调度模式：只提供静态缓存查询
        yield

    app = FastAPI(lifespan=lifespan)
    app.state.settings = settings
    app.state.cache = cache or RedisCache(None)
    app.state.ws_manager = ConnectionManager()
    app.include_router(market_router)
    app.include_router(ws_router)
    return app


app = create_app()
