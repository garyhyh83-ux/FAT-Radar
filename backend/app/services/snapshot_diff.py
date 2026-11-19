from __future__ import annotations
from app.models.schemas import LimitUpPoolItem


def diff_limit_up_pool(
    prev: dict[str, LimitUpPoolItem],
    cur: dict[str, LimitUpPoolItem],
    seal_drop_pct: float = 50.0,
) -> list[dict]:
    """对比两帧涨停池，产出 NEW_LIMIT_UP / SEAL_DROP_50PCT 事件。"""
    events: list[dict] = []
    for code, item in cur.items():
        if code not in prev:
            events.append({"code": code, "name": item.name, "event": "NEW_LIMIT_UP", "seal_money": item.seal_money, "reason": item.limit_up_reason})
        else:
            prev_seal = prev[code].seal_money
            if prev_seal > 0 and item.seal_money < prev_seal * (1 - seal_drop_pct / 100.0):
                events.append({"code": code, "name": item.name, "event": "SEAL_DROP_50PCT", "seal_money": item.seal_money})
    return events


def diff_re_seal(prev_break_codes: set[str], cur_limit_up_codes: set[str]) -> list[dict]:
    """炸板池标的重新出现在涨停池 → RE_SEAL。"""
    return [{"code": c, "event": "RE_SEAL"} for c in cur_limit_up_codes if c in prev_break_codes]
