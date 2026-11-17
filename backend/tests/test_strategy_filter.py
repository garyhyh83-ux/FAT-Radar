from app.models.schemas import LimitUpPoolItem
from app.services.strategy_filter import (
    is_first_board, classify_first_board, one_to_two_summary, auction_hit,
)
from app.core.config import Settings


def _item(code, cnt, reason, time="09:40", seal=1e8):
    return LimitUpPoolItem(
        thscode=code, ticker=code[:6], name="x", is_st=False, is_new=False,
        last_price=10.0, price_change_ratio_pct=10.0, limit_up_time=time,
        limit_up_reason=reason, continue_day_text=f"{cnt}连板", continue_day_cnt=cnt,
        seal_money=seal, max_seal_money=seal, open_times=0,
    )


def test_is_first_board():
    assert is_first_board(_item("000001.SZ", 1, "机器人"))
    assert not is_first_board(_item("000001.SZ", 2, "机器人"))


def test_classify_first_board_full_hit():
    cfg = Settings()
    sig = classify_first_board(
        _item("000001.SZ", 1, "机器人+减速器", time="09:35"),
        main_sectors={"机器人"},
        float_cap={"000001.SZ": 3e9},  # 30 亿
        cfg=cfg,
    )
    assert sig is not None
    assert sig["score"] == 3  # 主线 + 市值 + 早盘
    assert "主线" in sig["tags"]


def test_classify_first_board_unknown_cap():
    cfg = Settings()
    sig = classify_first_board(
        _item("000001.SZ", 1, "机器人", time="09:35"),
        main_sectors={"机器人"},
        float_cap={},
        cfg=cfg,
    )
    assert sig is not None
    assert sig["cap_known"] is False


def test_classify_first_board_uses_is_mainline_override():
    cfg = Settings()
    sig = classify_first_board(
        _item("000001.SZ", 1, "新能源", time="14:00"),
        main_sectors=set(),  # 空集，且 reason 不在其中
        float_cap={},        # 未知市值 -> 市值不达标
        cfg=cfg,
        is_mainline=True,    # 精确概念归属：主线命中
    )
    assert sig is not None
    assert "主线" in sig["tags"]
    assert sig["score"] == 1  # 只有主线分（无市值、非早盘），证明 is_mainline 驱动 sector_ok


def test_one_to_two_summary():
    yesterday_first = {"000001.SZ", "000002.SZ", "000003.SZ"}
    today = [_item("000001.SZ", 2, "机器人"), _item("000002.SZ", 1, "机器人")]
    summary = one_to_two_summary(today, yesterday_first)
    assert summary["promoted"] == ["000001.SZ"]
    assert summary["promotion_rate"] == 1 / 3
    assert "000003.SZ" in summary["laggards"]


def test_auction_hit():
    from app.models.schemas import AuctionSnapshotItem
    cfg = Settings()
    item = AuctionSnapshotItem(
        thscode="000001.SZ", ticker="000001", name="x", auction_price=10.5,
        auction_pct=5.0, auction_volume=1000, auction_amount=10500, auction_unmatched=100,
        auction_turnover_pct=0.1, auction_yesterday_ratio_pct=20.0, auction_volume_ratio=2.0,
        pre_close_price=10.0, open_price=10.5, last_price=10.5, float_market_cap=3e9,
    )
    assert auction_hit(item, cfg) is True


def test_market_temperature_ebb_period_is_cold():
    from app.services.strategy_filter import evaluate_market_temperature
    stats = {
        "seal_rate": 0.643, "limit_up_stock_count": 36, "limit_down_stock_count": 67,
        "max_board": 3, "open_stock_count": 20,
    }
    t = evaluate_market_temperature(stats)
    assert 20 <= t <= 45


def test_market_temperature_strong_period_is_hot():
    from app.services.strategy_filter import evaluate_market_temperature
    stats = {
        "seal_rate": 0.85, "limit_up_stock_count": 100, "limit_down_stock_count": 5,
        "max_board": 7, "open_stock_count": 10,
    }
    t = evaluate_market_temperature(stats)
    assert t >= 75
