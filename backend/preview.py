"""预览入口：用内存 fakeredis + 实时调度器，绕过本机 Redis 依赖，盘中也自动轮询。

用法：
    THS_API_KEY=sk-xxx python -m uvicorn preview:app --host 0.0.0.0 --port 8000
"""
from contextlib import asynccontextmanager
from datetime import datetime
from zoneinfo import ZoneInfo
import fakeredis
from fastapi import FastAPI
from apscheduler.schedulers.asyncio import AsyncIOScheduler
from app.core.config import get_settings, detect_phase, now_cn
from app.core.ws_manager import ConnectionManager
from app.clients.ths_client import ThsClient
from app.storage.redis_cache import RedisCache
from app.schedulers.market_jobs import MarketJobs
from app.api.routes_market import router as market_router
from app.api.routes_stock import router as stock_router
from app.api.routes_backtest import router as backtest_router
from app.api.ws_endpoint import router as ws_router


class NoopWS:
    async def broadcast(self, msg):
        pass


_CN_TZ = ZoneInfo("Asia/Shanghai")


def _day_ms(d: str) -> int:
    return int(datetime.strptime(d, "%Y-%m-%d").replace(tzinfo=_CN_TZ).timestamp() * 1000)


async def _populate(client: ThsClient, cache: RedisCache, settings) -> None:
    if not settings.ths_api_key:
        print("[preview] 未配置 THS_API_KEY，跳过真实数据填充", flush=True)
        return
    jobs = MarketJobs(client=client, cache=cache, ws=NoopWS(), cfg=settings)
    print("[preview] 拉取概念目录 + 昨日候选池 ...", flush=True)
    await jobs.daily_dict_load()
    print("[preview] 建全市场流通市值字典（约 55 次请求，需几秒）...", flush=True)
    await jobs.build_full_float_cap()
    # 盘前/非交易时段当天无数据：取最近一个交易日
    latest_ms = None
    try:
        ladder = await client.get("/api/a-share/special-data/limit-up-ladder")
        if isinstance(ladder, dict):
            date_list = (ladder.get("window") or {}).get("date_list", []) or []
            if date_list:
                # 盘前当天数据未生成，用上一个交易日（date_list[1]）
                idx = 1 if detect_phase(now_cn()) == "premarket" and len(date_list) > 1 else 0
                latest_ms = _day_ms(date_list[idx])
    except Exception:
        pass
    print("[preview] 拉取涨停/炸板池（最近交易日）...", flush=True)
    await jobs.poll_limit_up_pool(date_ms=latest_ms)
    await jobs.poll_break_pool(date_ms=latest_ms)
    print("[preview] 拉取竞价终态 ...", flush=True)
    await jobs.poll_auction(stage="final")
    print("[preview] 计算情绪统计 + 主线题材 + 首板信号 + 一进二 ...", flush=True)
    await jobs.poll_mid_freq()
    print("[preview] 数据填充完成", flush=True)


_settings = get_settings()
_cache = RedisCache(fakeredis.FakeRedis())


@asynccontextmanager
async def lifespan(app: FastAPI):
    try:
        await _populate(app.state.ths, app.state.cache, app.state.settings)
    except Exception as e:
        print(f"[preview] 数据填充失败: {e}", flush=True)
    # 启动调度器：盘中自动轮询，预览也能实时更新
    scheduler = AsyncIOScheduler(timezone="Asia/Shanghai")
    jobs = MarketJobs(client=app.state.ths, cache=app.state.cache,
                      ws=app.state.ws_manager, cfg=app.state.settings)
    scheduler.add_job(jobs.tick_high, "interval", seconds=4)
    scheduler.add_job(jobs.tick_mid, "interval", seconds=45)
    scheduler.add_job(jobs.daily_dict_load, "cron", hour=9, minute=0)
    scheduler.add_job(jobs.build_full_float_cap, "cron", hour=9, minute=25)
    scheduler.start()
    try:
        yield
    finally:
        scheduler.shutdown(wait=False)
        await app.state.ths.close()


app = FastAPI(lifespan=lifespan)
app.state.settings = _settings
app.state.cache = _cache
app.state.ws_manager = ConnectionManager()
app.state.ths = ThsClient(api_key=_settings.ths_api_key, base_url=_settings.ths_base_url)
app.include_router(market_router)
app.include_router(stock_router)
app.include_router(backtest_router)
app.include_router(ws_router)
