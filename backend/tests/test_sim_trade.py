from app.storage.duckdb_archive import DuckDBArchive
from app.services.sim_trade import simulate_trade

MAIN_CODE = "600001.SH"
NOISE_CODE = "600002.SH"


def _build_archive():
    db = DuckDBArchive(":memory:")
    # D1 涨停池：主线 机器人（有二板）里最早首板 = 首板票 09:30
    db.replace_limit_up("2026-11-10", [
        {"date": "2026-11-10", "thscode": MAIN_CODE, "name": "首板票", "limit_up_time": "09:30",
         "reason": "机器人", "continue_day_cnt": 1, "seal_money": 1e8},
        {"date": "2026-11-10", "thscode": "600003.SH", "name": "二板票", "limit_up_time": "09:35",
         "reason": "机器人", "continue_day_cnt": 2, "seal_money": 1e8},
        {"date": "2026-11-10", "thscode": NOISE_CODE, "name": "杂毛首板", "limit_up_time": "09:40",
         "reason": "白酒", "continue_day_cnt": 1, "seal_money": 1e8},
    ])
    db.replace_break_pool("2026-11-10", [])
    db.replace_stock_concepts("2026-11-10", [
        (MAIN_CODE, "886001.TI"),    # AI
        ("600003.SH", "886001.TI"),  # AI
        (NOISE_CODE, "886004.TI"),   # 白酒
    ])
    db.upsert_daily_bars([
        {"date": "2026-11-10", "thscode": MAIN_CODE, "open_price": 9.5, "high_price": 10.0,
         "low_price": 9.4, "close_price": 10.0},
        {"date": "2026-11-11", "thscode": MAIN_CODE, "open_price": 10.3, "high_price": 10.6,
         "low_price": 10.2, "close_price": 10.5},
    ])
    # D2 无涨停池（首板票未封板），仅 daily_stats 让其进入交易日历
    db.upsert_daily_stats({"date": "2026-11-11", "seal_rate": 0.8, "limit_up_count": 0, "open_count": 0})
    return db


def test_simulate_trade_buys_first_board_and_sells_at_open():
    result = simulate_trade(_build_archive(), days=30)

    auction = result["methods"]["auction"]
    assert auction["trade_count"] == 1
    t = auction["trades"][0]
    assert t["code"] == MAIN_CODE
    assert t["name"] == "首板票"
    assert t["buy_price"] == 10.0
    assert t["sell_price"] == 10.3
    # 收益率 10.3/10.0 - 1 = 3%
    assert abs(t["pnl_pct"] - 0.03) < 1e-9
    # 曲线净值：买入日 30000（满仓 3000 股×10），卖出日 30900
    assert auction["curve"][0]["value"] == 30000
    assert auction["curve"][1]["value"] == 30900
    # 买入日持有首板票
    assert auction["curve"][0]["holding"]["code"] == MAIN_CODE
    assert auction["curve"][0]["bought"]["name"] == "首板票"
