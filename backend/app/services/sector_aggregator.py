from __future__ import annotations
import re
from app.models.schemas import LimitUpPoolItem

_REASON_SPLIT = re.compile(r"[+＋/、,，;；|&]+")


def split_reason(reason: str | None) -> list[str]:
    """把复合涨停原因按分隔符拆成单个题材关键词。"""
    if not reason:
        return []
    return [k.strip() for k in _REASON_SPLIT.split(reason) if k.strip()]


def aggregate_sectors(pool: list[LimitUpPoolItem]) -> list[dict]:
    """按涨停原因关键词词频聚合，家数降序。"""
    counts: dict[str, int] = {}
    for it in pool:
        for kw in split_reason(it.limit_up_reason):
            counts[kw] = counts.get(kw, 0) + 1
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
