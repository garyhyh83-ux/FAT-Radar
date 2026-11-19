from app.models.schemas import LimitUpPoolItem
from app.services.snapshot_diff import diff_limit_up_pool, diff_re_seal


def _item(code, seal, cnt=1):
    return LimitUpPoolItem(
        thscode=code, ticker=code[:6], name="x", is_st=False, is_new=False,
        last_price=10.0, price_change_ratio_pct=10.0, limit_up_time="09:40",
        limit_up_reason="x", continue_day_text="首板", continue_day_cnt=cnt,
        seal_money=seal, max_seal_money=seal, open_times=0,
    )


def test_new_limit_up_detected():
    prev = {"000001.SZ": _item("000001.SZ", 1e8)}
    cur = {"000001.SZ": _item("000001.SZ", 1e8), "000002.SZ": _item("000002.SZ", 2e8)}
    events = diff_limit_up_pool(prev, cur, seal_drop_pct=50.0)
    assert events == [{"code": "000002.SZ", "name": "x", "event": "NEW_LIMIT_UP", "seal_money": 2e8, "reason": "x"}]


def test_seal_drop_detected():
    prev = {"000001.SZ": _item("000001.SZ", 1e8)}
    cur = {"000001.SZ": _item("000001.SZ", 4e7)}  # 跌 60%
    events = diff_limit_up_pool(prev, cur, seal_drop_pct=50.0)
    assert events == [{"code": "000001.SZ", "name": "x", "event": "SEAL_DROP_50PCT", "seal_money": 4e7}]


def test_no_event_for_small_drop():
    prev = {"000001.SZ": _item("000001.SZ", 1e8)}
    cur = {"000001.SZ": _item("000001.SZ", 9e7)}  # 跌 10%
    assert diff_limit_up_pool(prev, cur, seal_drop_pct=50.0) == []


def test_re_seal_detected():
    assert diff_re_seal({"000001.SZ", "000002.SZ"}, {"000001.SZ"}) == [
        {"code": "000001.SZ", "event": "RE_SEAL"}
    ]
