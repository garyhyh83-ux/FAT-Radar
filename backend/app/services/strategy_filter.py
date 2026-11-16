from __future__ import annotations
from app.core.config import Settings
from app.models.schemas import LimitUpPoolItem, AuctionSnapshotItem
from app.services.sector_aggregator import split_reason


def is_first_board(item: LimitUpPoolItem) -> bool:
    return item.continue_day_cnt == 1 and not item.is_st and not item.is_new


def classify_first_board(
    item: LimitUpPoolItem,
    main_sectors: set[str],
    float_cap: dict[str, float],
    cfg: Settings,
    is_mainline: bool | None = None,
) -> dict | None:
    """首板信号：主线 + 市值<50亿 + 封板时间早（三因子打分）。"""
    if not is_first_board(item):
        return None
    cap = float_cap.get(item.thscode)
    cap_known = cap is not None
    cap_ok = cap_known and cap < cfg.max_float_market_cap
    if is_mainline is None:
        sector_ok = any(kw in main_sectors for kw in split_reason(item.limit_up_reason))
    else:
        sector_ok = is_mainline
    early_ok = item.limit_up_time <= cfg.first_board_limit_time

    tags = []
    if sector_ok:
        tags.append("主线")
    if cap_ok:
        tags.append("小市值")
    if early_ok:
        tags.append("时间先锋")
    score = sum([1 if sector_ok else 0, 1 if cap_ok else 0, 1 if early_ok else 0])

    return {
        "thscode": item.thscode,
        "name": item.name,
        "reason": item.limit_up_reason,
        "limit_up_time": item.limit_up_time,
        "seal_money": item.seal_money,
        "open_times": item.open_times,
        "tags": tags,
        "score": score,
        "cap_known": cap_known,
        "resealed": bool(getattr(item, "resealed", False)),
    }


def one_to_two_summary(
    today_pool: list[LimitUpPoolItem], yesterday_first_board: set[str]
) -> dict:
    """一进二：今日 2 板 ∩ 昨日首板 = 晋级；昨日首板未晋级 = 掉队。"""
    promoted_codes = [
        it.thscode for it in today_pool
        if it.continue_day_cnt == 2 and it.thscode in yesterday_first_board
    ]
    today_codes = {it.thscode for it in today_pool}
    laggards = [c for c in yesterday_first_board if c not in today_codes]
    rate = len(promoted_codes) / len(yesterday_first_board) if yesterday_first_board else 0.0
    return {"promoted": promoted_codes, "laggards": laggards, "promotion_rate": rate}


def auction_hit(item: AuctionSnapshotItem, cfg: Settings) -> bool:
    """竞价抢筹：高开 3%~7%。"""
    return cfg.auction_pct_min <= item.auction_pct <= cfg.auction_pct_max
