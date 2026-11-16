from app.models.schemas import LimitUpPoolItem, LimitUpStatistics, AuctionSnapshotItem

LIMIT_UP_JSON = {
    "thscode": "603986.SH", "ticker": "603986", "name": "兆易创新",
    "is_st": False, "is_new": False, "last_price": 118.23,
    "price_change_ratio_pct": 10.0008, "limit_up_time": "09:34",
    "open_times": 1, "limit_up_reason": "存储芯片",
    "continue_day_text": "2连板", "continue_day_cnt": 2,
    "seal_money": 123456789.12, "max_seal_money": 234567890.12,
}

def test_limit_up_pool_item_parses():
    item = LimitUpPoolItem(**LIMIT_UP_JSON)
    assert item.thscode == "603986.SH"
    assert item.seal_money == 123456789.12

def test_limit_up_reason_null_coerced():
    item = LimitUpPoolItem(**{**LIMIT_UP_JSON, "limit_up_reason": None})
    assert item.limit_up_reason is None

def test_auction_item_float_cap():
    item = AuctionSnapshotItem(
        thscode="600519.SH", ticker="600519", name="贵州茅台",
        auction_price=1421.0, auction_pct=0.35, auction_volume=12600,
        auction_amount=17904600, auction_unmatched=800,
        auction_turnover_pct=0.01, auction_yesterday_ratio_pct=82.4,
        auction_volume_ratio=1.12, pre_close_price=1416.04,
        open_price=1421.0, last_price=1421.0, float_market_cap=1785000000000,
    )
    assert item.float_market_cap == 1785000000000

def test_statistics_page_boards():
    stats = LimitUpStatistics(
        timestamp=1791957420015, trade_date="2026-10-12",
        seal_rate=0.647887323943662, open_stock_count=25,
        limit_up_stock_count=46, touched_limit_up_stock_count=71,
        page_boards=[{"board_level": "two", "stock_count": 14, "promotion_rate": 0.25}],
        exact_boards=[{"board_num": 2, "stock_count": 14}],
    )
    assert stats.seal_rate == 0.647887323943662
    assert stats.page_boards[0].promotion_rate == 0.25
