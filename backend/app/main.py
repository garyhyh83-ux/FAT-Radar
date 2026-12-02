from __future__ import annotations
import asyncio
from contextlib import asynccontextmanager
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo
import redis as redis_lib
from fastapi import FastAPI
from apscheduler.schedulers.asyncio import AsyncIOScheduler
from app.core.config import get_settings
from app.core.settings_store import AppSettings, FEATURES
from app.core.ws_manager import ConnectionManager
from app.clients.ths_client import ThsClient
from app.clients.llm_client import LLMClient
from app.api.routes_market import router as market_router
from app.api.routes_stock import router as stock_router
from app.api.routes_backtest import router as backtest_router
from app.api.routes_settings import router as settings_router
from app.api.ws_endpoint import router as ws_router
from app.storage.redis_cache import RedisCache
from app.storage.duckdb_archive import DuckDBArchive
from app.schedulers.market_jobs import MarketJobs

_CN_TZ = ZoneInfo("Asia/Shanghai")


def _day_ms(d: str) -> int:
    return int(datetime.strptime(d, "%Y-%m-%d").replace(tzinfo=_CN_TZ).timestamp() * 1000)


def _ms_to_date(ms: int | None) -> str | None:
    if ms is None:
        return None
    return datetime.fromtimestamp(ms / 1000, tz=_CN_TZ).strftime("%Y-%m-%d")


async def _latest_trading_day_ms(client: ThsClient) -> int | None:
    """最近交易日：天梯接口盘前不含当天，date_list[0] 天然就是最近交易日。"""
    try:
        ladder = await client.get("/api/a-share/special-data/limit-up-ladder")
        if isinstance(ladder, dict):
            date_list = (ladder.get("window") or {}).get("date_list", []) or []
            if date_list:
                return _day_ms(date_list[0])
    except Exception:
        pass
    return None


def create_app(cache: RedisCache | None = None, archive: DuckDBArchive | None = None,
               start_scheduler: bool = False) -> FastAPI:
    settings = get_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        try:
            if start_scheduler:
                if app.state.archive is None:
                    Path(settings.duckdb_path).parent.mkdir(parents=True, exist_ok=True)
                    app.state.archive = DuckDBArchive(settings.duckdb_path)
                jobs = MarketJobs(client=app.state.ths, cache=app.state.cache,
                                  ws=app.state.ws_manager, cfg=settings, archive=app.state.archive,
                                  llm=app.state.llm, app_settings=app.state.app_settings)
                app.state.jobs = jobs
                # 冷启动：先拉核心数据（快），市值字典后台异步补
                app.state.ready = False
                try:
                    await jobs.daily_dict_load()
                    await jobs.archive_auction_seal()
                    asyncio.create_task(jobs.build_full_float_cap())  # 慢，后台跑，不阻塞启动
                    latest_ms = await _latest_trading_day_ms(app.state.ths)
                    display_date = _ms_to_date(latest_ms)
                    await jobs.poll_limit_up_pool(date_ms=latest_ms)
                    await jobs.poll_break_pool(date_ms=latest_ms)
                    await jobs.poll_mid_freq(date=display_date)
                    asyncio.create_task(jobs.archive_eod())  # 冷启动补归档（后台跑，不阻塞启动）
                    await jobs.poll_auction_benchmark()  # 竞价基准（当日为空回退上一交易日）
                    asyncio.create_task(jobs.generate_theme_judgment(force=True))  # 主线题材 LLM 判定，后台跑
                except Exception as e:
                    print(f"[main] 冷启动填充失败: {e}", flush=True)
                app.state.ready = True
                scheduler = AsyncIOScheduler(timezone="Asia/Shanghai")
                scheduler.add_job(jobs.tick_high, "interval", seconds=settings.high_freq_seconds, jitter=1)
                scheduler.add_job(jobs.tick_mid, "interval", seconds=settings.mid_freq_seconds, jitter=5)
                scheduler.add_job(jobs.daily_dict_load, "cron", hour=9, minute=0)
                scheduler.add_job(jobs.build_full_float_cap, "cron", hour=9, minute=25)
                scheduler.add_job(jobs.archive_auction_seal, "cron", hour=9, minute=25, day_of_week="mon-fri")
                scheduler.add_job(jobs.archive_eod, "cron", hour=15, minute=10, day_of_week="mon-fri")
                scheduler.add_job(jobs.generate_daily_review, "cron", hour=18, minute=10, day_of_week="mon-fri")
                scheduler.add_job(jobs.generate_premarket_review, "cron", hour=8, minute=30, day_of_week="mon-fri")
                scheduler.add_job(jobs.generate_intraday_summary, "interval", seconds=300, jitter=30)
                scheduler.add_job(jobs.generate_theme_judgment, "interval", seconds=300, jitter=30)
                scheduler.add_job(jobs.poll_concept_rank, "interval", seconds=300, jitter=30)
                scheduler.start()
                app.state.scheduler = scheduler
            yield
        finally:
            if start_scheduler:
                app.state.scheduler.shutdown(wait=False)
            await app.state.ths.close()
            app.state.cache.close()
            if app.state.archive is not None:
                app.state.archive.close()

    app = FastAPI(lifespan=lifespan)
    app.state.settings = settings
    if cache is None:
        cache = RedisCache(redis_lib.from_url(settings.redis_url, decode_responses=True))
    app.state.cache = cache
    app.state.app_settings = AppSettings(cache)
    app.state.ws_manager = ConnectionManager()
    app.state.ths = ThsClient(api_key=app.state.app_settings.get()["ths_api_key"],
                              base_url=app.state.app_settings.get()["ths_base_url"])
    app.state.llm = LLMClient(api_key=app.state.app_settings.get()["llm_api_key"],
                              base_url=app.state.app_settings.get()["llm_base_url"],
                              model=app.state.app_settings.get()["llm_model"])
    app.state.archive = archive
    app.state.ready = False
    app.include_router(market_router)
    app.include_router(ws_router)
    app.include_router(stock_router)
    app.include_router(backtest_router)
    app.include_router(settings_router)
    return app


app = create_app(start_scheduler=True)
