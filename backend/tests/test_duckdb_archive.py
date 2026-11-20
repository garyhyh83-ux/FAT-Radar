import duckdb
from app.storage.duckdb_archive import DuckDBArchive


def test_append_and_query_limit_up():
    db = DuckDBArchive(":memory:")
    rows = [{"date": "2026-11-16", "thscode": "000001.SZ", "name": "x",
             "limit_up_time": "09:40", "reason": "机器人", "continue_day_cnt": 1,
             "seal_money": 1e8}]
    db.append_limit_up(rows)
    out = db.query("SELECT COUNT(*) AS n FROM limit_up_pool")
    assert out[0][0] == 1


def _bar(date, code, open_p, close_p):
    return {"date": date, "thscode": code, "open_price": open_p,
            "high_price": open_p, "low_price": close_p, "close_price": close_p}


def test_daily_bars_upsert_and_bars_map():
    db = DuckDBArchive(":memory:")
    db.upsert_daily_bars([
        _bar("2026-11-10", "600001.SH", 9.8, 10.0),
        _bar("2026-11-11", "600001.SH", 10.3, 10.5),
    ])
    bars = db.bars_map(["2026-11-10", "2026-11-11"])
    assert bars[("2026-11-10", "600001.SH")]["close"] == 10.0
    assert bars[("2026-11-11", "600001.SH")]["open"] == 10.3

    # 幂等：同 (date, thscode) 覆盖而非追加
    db.upsert_daily_bars([_bar("2026-11-10", "600001.SH", 1.0, 2.0)])
    assert db.query("SELECT COUNT(*) FROM daily_bars")[0][0] == 2
    assert db.bars_map(["2026-11-10"])[("2026-11-10", "600001.SH")]["close"] == 2.0


def test_daily_stats_upsert_seal_map_and_has_date():
    db = DuckDBArchive(":memory:")
    assert not db.has_date("2026-11-11")
    db.upsert_daily_stats({"date": "2026-11-11", "seal_rate": 0.72,
                           "limit_up_count": 46, "open_count": 25})
    assert db.has_date("2026-11-11")
    assert db.seal_map()["2026-11-11"] == 0.72
    assert db.trading_dates(10) == ["2026-11-11"]


def test_replace_limit_up_is_idempotent():
    db = DuckDBArchive(":memory:")
    rows = [{"date": "2026-11-10", "thscode": "600001.SH", "name": "x",
             "limit_up_time": "09:40", "reason": "AI", "continue_day_cnt": 1,
             "seal_money": 1e8}]
    db.replace_limit_up("2026-11-10", rows)
    db.replace_limit_up("2026-11-10", rows)  # 再跑一遍不产生重复
    assert db.query("SELECT COUNT(*) FROM limit_up_pool")[0][0] == 1
    assert db.pool_codes("2026-11-10") == ["600001.SH"]
    assert db.pool_rows("2026-11-10")[0]["reason"] == "AI"


def test_auction_seal_upsert_and_map():
    db = DuckDBArchive(":memory:")
    db.upsert_auction_seal([
        {"date": "2026-11-20", "thscode": "600001.SH", "name": "主线票",
         "seal_amount": 1.5e8, "auction_pct": 10.0, "continue_day_cnt": 2, "limit_up_reason": "AI"},
    ])
    db.upsert_auction_seal([  # 覆盖同 (date, thscode)
        {"date": "2026-11-20", "thscode": "600001.SH", "name": "主线票",
         "seal_amount": 2e8, "auction_pct": 9.5, "continue_day_cnt": 2, "limit_up_reason": "AI"},
    ])
    m = db.auction_seal_map("2026-11-20")
    assert m["600001.SH"]["seal_amount"] == 2e8
    assert m["600001.SH"]["limit_up_reason"] == "AI"
    assert db.query("SELECT COUNT(*) FROM auction_seal")[0][0] == 1
