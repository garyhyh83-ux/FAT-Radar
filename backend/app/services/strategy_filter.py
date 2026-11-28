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


def evaluate_sentiment_cycle(stats: dict) -> dict:
    """短线情绪周期判定：冰点期 / 发酵期 / 高潮期 / 退潮期。

    按「市场结构与情绪周期」规则：以涨停家数为主要判据
    （<30 冰点、30~59 发酵、≥60 高潮），辅以连板高度与风险信号（跌停/炸板率/封板率）。
    """
    seal_rate = stats.get("seal_rate") or 0.0
    max_board = stats.get("max_board") or 1
    jinjia_rate = (stats.get("promotion_rates") or {}).get("2to3") or 0.0
    limit_down_cnt = stats.get("limit_down_stock_count") or 0
    limit_up_cnt = stats.get("limit_up_stock_count") or 0
    open_cnt = stats.get("open_stock_count") or 0

    touched = limit_up_cnt + open_cnt
    break_rate = open_cnt / touched if touched else 0.0

    # 退潮/分歧：大面积跌停 + 高炸板率 + 封板率极低
    if limit_down_cnt >= 15 or break_rate >= 0.30 or seal_rate < 0.52:
        phase = "退潮期"
        advice = "严禁接力，注意防守"
    # 高潮/加速：涨停家数 ≥ 60（情绪狂热）
    elif limit_up_cnt >= 60:
        phase = "高潮期"
        advice = "盛极而衰，注意兑现"
    # 发酵/主升：涨停 30~59 家，且出现连板梯队（≥ 3 板）
    elif limit_up_cnt >= 30 and max_board >= 3:
        phase = "发酵期"
        advice = "进攻窗口，聚焦主线"
    # 冰点/启动：涨停 < 30 家，或连板 ≤ 2 板
    else:
        phase = "冰点期"
        advice = "混沌试错，控制仓位"

    return {
        "phase": phase,
        "advice": advice,
        "seal_rate": seal_rate,
        "max_board": max_board,
        "jinjia_rate": jinjia_rate,
        "break_rate": break_rate,
    }


def evaluate_market_temperature(stats: dict) -> float:
    """市场温度 0-100：封板率(以50%为中性)/涨停/跌停/连板高度/炸板率加权合成。"""
    seal_rate = stats.get("seal_rate") or 0.0
    limit_up = stats.get("limit_up_stock_count") or 0
    limit_down = stats.get("limit_down_stock_count") or 0
    max_board = stats.get("max_board") or 1
    open_cnt = stats.get("open_stock_count") or 0
    touched = limit_up + open_cnt
    break_rate = open_cnt / touched if touched else 0.0

    temp = 50.0
    temp += (seal_rate - 0.5) * 60.0
    temp += min(limit_up, 100.0) / 100.0 * 20.0
    temp -= min(limit_down, 100.0) / 100.0 * 30.0
    temp += min(max_board, 10) / 10.0 * 5.0
    temp -= break_rate * 30.0
    return max(0.0, min(100.0, temp))
