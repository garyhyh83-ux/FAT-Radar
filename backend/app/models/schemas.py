from __future__ import annotations
from pydantic import BaseModel


class ApiEnvelope(BaseModel):
    """统一响应信封。"""
    code: int
    message: str = ""
    request_id: str | None = None
    data: dict | list | None = None


class LimitUpPoolItem(BaseModel):
    thscode: str
    ticker: str
    name: str
    is_st: bool
    is_new: bool
    last_price: float
    price_change_ratio_pct: float
    limit_up_time: str
    limit_up_reason: str | None = None
    continue_day_text: str
    continue_day_cnt: int
    seal_money: float
    max_seal_money: float
    open_times: int | None = None
    resealed: bool = False
    turnover: float | None = None
    turnover_ratio_pct: float | None = None


class LimitDownPoolItem(BaseModel):
    thscode: str
    ticker: str
    name: str
    last_price: float
    price_change_ratio_pct: float
    first_limit_time: str
    last_limit_time: str
    turnover_ratio_pct: float


class BreakPoolItem(BaseModel):
    thscode: str
    ticker: str
    name: str
    last_price: float
    price_change_ratio_pct: float
    open_times: int
    first_seal_time: str | None = None
    last_seal_time: str | None = None
    turnover_ratio_pct: float
    turnover: float


class PageBoard(BaseModel):
    board_level: str
    stock_count: int
    promotion_rate: float | None = None


class ExactBoard(BaseModel):
    board_num: int
    stock_count: int


class LimitUpStatistics(BaseModel):
    timestamp: int
    trade_date: str
    seal_rate: float | None = None
    open_stock_count: int
    limit_up_stock_count: int
    touched_limit_up_stock_count: int
    page_boards: list[PageBoard] = []
    exact_boards: list[ExactBoard] = []


class AuctionSnapshotItem(BaseModel):
    thscode: str
    ticker: str
    name: str
    auction_price: float
    auction_pct: float
    auction_volume: float
    auction_amount: float
    auction_unmatched: float
    auction_turnover_pct: float
    auction_yesterday_ratio_pct: float
    auction_volume_ratio: float
    pre_close_price: float
    open_price: float
    last_price: float
    float_market_cap: float


class SkyrocketItem(BaseModel):
    thscode: str
    ticker: str
    name: str
    rank: int
    heat: str
    rank_change: int
    rank_trend: str


class IndexSnapshotItem(BaseModel):
    thscode: str
    ticker: str
    last_price: float
    price_change: float
    price_change_ratio_pct: float
    open_price: float
    high_price: float
    low_price: float
    prev_price: float
    volume: float
    turnover: float


class PriceSnapshotItem(BaseModel):
    thscode: str
    ticker: str
    last_price: float
    price_change: float
    price_change_ratio_pct: float
    open_price: float
    high_price: float
    low_price: float
    prev_price: float
    volume: float
    turnover: float
