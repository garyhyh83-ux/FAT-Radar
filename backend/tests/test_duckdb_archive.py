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
