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


# 通用/特色/地域类概念，不算题材主线，需从精确概念映射中过滤
_NOISE_CONCEPT_KEYWORDS = (
    "融资融券", "转融", "股通", "st", "大湾区", "粤港澳", "京津冀", "长三角", "珠三角", "雄安",
)


def is_noise_concept(name: str | None) -> bool:
    """判断概念名称是否为噪声（融资融券/沪深股通/ST/地域等），不参与主线题材计数。"""
    if not name:
        return True
    n = name.lower()
    return any(k.lower() in n for k in _NOISE_CONCEPT_KEYWORDS)
