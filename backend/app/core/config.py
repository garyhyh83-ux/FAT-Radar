from __future__ import annotations
from datetime import datetime, time
from zoneinfo import ZoneInfo
from pydantic_settings import BaseSettings, SettingsConfigDict

CN_TZ = ZoneInfo("Asia/Shanghai")


def now_cn() -> datetime:
    return datetime.now(CN_TZ)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    ths_api_key: str = ""
    ths_base_url: str = "https://fuyao.aicubes.cn"
    redis_url: str = "redis://localhost:6379/0"
    duckdb_path: str = "data/radar.duckdb"

    llm_api_key: str = ""
    llm_base_url: str = "https://api.deepseek.com"
    llm_model: str = "deepseek-chat"

    auction_freq_seconds: float = 4.0
    high_freq_seconds: float = 4.0
    mid_freq_seconds: float = 45.0

    max_float_market_cap: float = 5_000_000_000.0  # 50 亿
    first_board_limit_time: str = "10:30"
    auction_pct_min: float = 3.0
    auction_pct_max: float = 7.0
    one_to_two_auction_pct_min: float = 2.0
    seal_drop_pct: float = 50.0
    main_sector_top_n: int = 3


def detect_phase(now: datetime) -> str:
    """判定交易阶段。传入的 datetime 应为 Asia/Shanghai 时间。"""
    if now.weekday() >= 5:  # 周六周日
        return "closed"
    t = now.time()
    if time(9, 15) <= t < time(9, 30):  # 集合竞价 + 开盘前（9:25-9:30 继续轮询，避免数据滞后）
        return "auction"
    if time(9, 30) <= t <= time(11, 30) or time(13, 0) <= t <= time(15, 0):
        return "intraday"
    if time(11, 30) < t < time(13, 0):
        return "lunch"
    if t < time(9, 15):
        return "premarket"
    return "afterhours"


def get_settings() -> Settings:
    return Settings()
