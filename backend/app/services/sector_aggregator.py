from __future__ import annotations
from app.models.schemas import LimitUpPoolItem


def aggregate_sectors(pool: list[LimitUpPoolItem]) -> list[dict]:
    """按涨停原因词频聚合，家数降序。"""
    counts: dict[str, int] = {}
    for it in pool:
        reason = (it.limit_up_reason or "").strip()
        if reason:
            counts[reason] = counts.get(reason, 0) + 1
    return [
        {"name": k, "limit_up_count": v}
        for k, v in sorted(counts.items(), key=lambda kv: -kv[1])
    ]


def fuzzy_match_index(reason: str, catalog: dict[str, str]) -> str | None:
    """reason -> 概念指数 thscode 的模糊匹配（catalog: name -> thscode）。"""
    if not reason:
        return None
    if reason in catalog:
        return catalog[reason]
    for name, thscode in catalog.items():
        if reason in name or name in reason:
            return thscode
    return None
