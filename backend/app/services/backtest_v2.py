from __future__ import annotations
from dataclasses import dataclass
from datetime import datetime
from zoneinfo import ZoneInfo

from app.models.schemas import LimitUpPoolItem
from app.services.sector_aggregator import aggregate_sectors, is_noise_concept, split_reason
from app.services.tsi import aggregate_concept_stats, concept_tsi

CN = ZoneInfo("Asia/Shanghai")
MAX_CAP = 5_000_000_000.0   # 50 亿
MIN_NOISE_CAP = 10_000_000_000.0  # 100 亿
DAY_MS = 86_400_000
SEAL_STRONG = 0.7


def _day_ms(d: str) -> int:
    return int(datetime.strptime(d, "%Y-%m-%d").replace(tzinfo=CN).timestamp() * 1000)


def _new_acc() -> dict:
    return {"sample_count": 0, "sum_open": 0.0, "sum_close": 0.0,
            "gap_down": 0, "down": 0}


def _agg(a: dict) -> dict:
    n = a["sample_count"]
    return {
        "sample_count": n,
        "avg_open_return": (a["sum_open"] / n) if n else 0.0,
        "avg_close_return": (a["sum_close"] / n) if n else 0.0,
        "gap_down_ratio": (a["gap_down"] / n) if n else 0.0,
        "down_ratio": (a["down"] / n) if n else 0.0,
    }


@dataclass
class PoolRow:
    """轻量涨停池条目，仅含分组所需字段；本地回测从归档还原。"""
    thscode: str
    limit_up_reason: str | None
    continue_day_cnt: int
    seal_money: float


def _group_pool(items, float_cap: dict) -> tuple[list[str], list[str]]:
    """按主线 Top3 + 连板数 + 市值分组，返回 (主线前排, 杂毛首板) 代码列表。

    items 仅需 .thscode / .continue_day_cnt / .limit_up_reason 属性。
    """
    sectors = aggregate_sectors(items)
    top3 = {s["name"] for s in sectors[:3]}
    main_codes: list[str] = []
    noise_codes: list[str] = []
    for it in items:
        cap = float_cap.get(it.thscode)
        if cap is None:
            continue
        in_mainline = bool(set(split_reason(it.limit_up_reason)) & top3)
        if it.continue_day_cnt >= 3 and cap < MAX_CAP and in_mainline:
            main_codes.append(it.thscode)
        elif it.continue_day_cnt == 1 and cap > MIN_NOISE_CAP and not in_mainline:
            noise_codes.append(it.thscode)
    return main_codes, noise_codes


def _group_pool_tsi(items, float_cap: dict, stock_concepts: dict, tsi_map: dict) -> tuple[list[str], list[str]]:
    """按 TSI 主线 Top3 + 连板数 + 市值分组。"""
    top3 = {c for c, _ in sorted(tsi_map.items(), key=lambda kv: -kv[1])[:3]}
    main_codes: list[str] = []
    noise_codes: list[str] = []
    for it in items:
        cap = float_cap.get(it.thscode)
        if cap is None:
            continue
        in_mainline = bool((stock_concepts.get(it.thscode) or set()) & top3)
        if it.continue_day_cnt >= 3 and cap < MAX_CAP and in_mainline:
            main_codes.append(it.thscode)
        elif it.continue_day_cnt == 1 and cap > MIN_NOISE_CAP and not in_mainline:
            noise_codes.append(it.thscode)
    return main_codes, noise_codes


async def _fetch_day_concepts(client, items, date_ms) -> tuple[dict, dict]:
    """回测某日：拉炸板池 + 反查概念，计算 TSI。返回 (stock_concepts, tsi_map)。"""
    break_codes: set[str] = set()
    try:
        bp = await client.get("/api/a-share/special-data/limit-break-pool",
                              params={"date_ms": date_ms, "page": 1, "size": 200})
        if isinstance(bp, dict):
            for it in (bp.get("item") or []):
                if it.get("thscode"):
                    break_codes.add(it["thscode"])
    except Exception:
        pass

    codes = [it.thscode for it in items]
    all_codes = list(dict.fromkeys(codes + list(break_codes)))
    stock_concepts: dict[str, set[str]] = {}
    for i in range(0, len(all_codes), 100):
        batch = all_codes[i:i + 100]
        try:
            data = await client.get(
                "/api/a-share-index/constituents/ths-index-list-by-stock",
                params={"thscode": ",".join(batch), "type": "cn_concept"},
            )
        except Exception:
            continue
        if isinstance(data, dict):
            for entry in (data.get("item") or []):
                code = entry.get("thscode")
                if not code:
                    continue
                cs = set()
                for x in (entry.get("index_list") or []):
                    if isinstance(x, dict) and x.get("thscode") and not is_noise_concept(x.get("name", "")):
                        cs.add(x["thscode"])
                stock_concepts[code] = cs

    lu_detail = {it.thscode: {"board": it.continue_day_cnt or 1,
                              "seal": it.max_seal_money or it.seal_money or 0} for it in items}
    stats = aggregate_concept_stats(lu_detail, break_codes, stock_concepts)
    tsi_map = concept_tsi(stats)  # 量能=0（回测不拉历史成交额）
    return stock_concepts, tsi_map


def _record_return(accs: list[dict], close_d, open_d1, close_d1) -> None:
    """把一条样本的次日竞价/收盘收益累加进各分组累计器。"""
    if close_d is None or open_d1 is None or close_d1 is None or close_d == 0:
        return
    open_ret = (open_d1 - close_d) / close_d
    close_ret = (close_d1 - close_d) / close_d
    for acc in accs:
        acc["sample_count"] += 1
        acc["sum_open"] += open_ret
        acc["sum_close"] += close_ret
        if open_ret < 0:
            acc["gap_down"] += 1
        if close_ret < 0:
            acc["down"] += 1


async def _fetch_pool(client, date_ms: int) -> list[dict]:
    all_items: list[dict] = []
    page = 1
    while True:
        data = await client.get(
            "/api/a-share/special-data/limit-up-pool",
            params={"date_ms": date_ms, "page": page, "size": 200},
        )
        if not isinstance(data, dict):
            break
        items = data.get("item") or []
        all_items.extend(items)
        total = (data.get("pagination") or {}).get("total", 0)
        if page * 200 >= total:
            break
        page += 1
    return all_items


async def _collect_returns(client, codes: list[str], d_ms: int, d1_ms: int,
                           end_ms: int, *accs: dict) -> None:
    for i in range(0, len(codes), 10):
        batch = codes[i:i + 10]
        try:
            data = await client.get(
                "/api/a-share/prices/historical-batch",
                params={"thscodes": ",".join(batch), "interval": "1d",
                        "start": d_ms, "end": end_ms, "adjust": "none"},
            )
        except Exception:
            continue
        if not isinstance(data, dict):
            continue
        for stock in (data.get("item") or []):
            if not isinstance(stock, dict):
                continue
            close_d = open_d1 = close_d1 = None
            for b in (stock.get("item") or []):
                if not isinstance(b, dict):
                    continue
                ms = b.get("date_ms")
                if ms == d_ms:
                    close_d = b.get("close_price")
                elif ms == d1_ms:
                    open_d1 = b.get("open_price")
                    close_d1 = b.get("close_price")
            _record_return(list(accs), close_d, open_d1, close_d1)


async def _fetch_seal_map(client, trading: list[str]) -> dict:
    """逐日拉取封板率；拉取失败或返回 None 时跳过该天。"""
    seal_map: dict[str, float] = {}
    for d in trading:
        try:
            stats = await client.get(
                "/api/a-share/special-data/limit-up-statistics",
                params={"date": d},
            )
        except Exception:
            continue
        if not isinstance(stats, dict):
            continue
        seal = stats.get("seal_rate")
        if isinstance(seal, (int, float)):
            seal_map[d] = float(seal)
    return seal_map


async def compute_backtest_v2(client, float_cap: dict, days: int) -> dict:
    """按最近 N 个交易日分组统计「主线前排连板」与「杂毛首板」的次日收益。"""
    try:
        ladder = await client.get("/api/a-share/special-data/limit-up-ladder")
    except Exception:
        ladder = None

    date_list: list[str] = []
    if isinstance(ladder, dict):
        window = ladder.get("window") or {}
        date_list = [d for d in (window.get("date_list") or []) if d]
    trading = sorted(date_list[:days])

    seal_map = await _fetch_seal_map(client, trading)

    mainline = _new_acc()
    noise = _new_acc()
    strong_mainline = _new_acc()
    strong_noise = _new_acc()
    weak_mainline = _new_acc()
    weak_noise = _new_acc()
    strong_days: set[str] = set()
    weak_days: set[str] = set()

    for idx in range(len(trading) - 1):
        d = trading[idx]
        d1 = trading[idx + 1]
        d_ms = _day_ms(d)
        d1_ms = _day_ms(d1)
        # prices/historical-batch 的 end 是排他上界（含 start 日、不含 end 时刻），
        # 因此取 D1 次日零点，才能同时拿到 D 与 D1 两根日线。
        end_ms = d1_ms + DAY_MS

        # 按卖出日（D+1）的封板率分段；封板率缺失则只计入整体、不进任何分段。
        seal = seal_map.get(d1)
        if seal is not None and seal >= SEAL_STRONG:
            seg = "strong"
            strong_days.add(d1)
        elif seal is not None and seal >= 0:
            seg = "weak"
            weak_days.add(d1)
        else:
            seg = None

        try:
            raw_items = await _fetch_pool(client, d_ms)
        except Exception:
            continue
        if not raw_items:
            continue

        items = [LimitUpPoolItem(**it) for it in raw_items
                 if isinstance(it, dict) and it.get("thscode")]
        stock_concepts, tsi_map = await _fetch_day_concepts(client, items, d_ms)
        main_codes, noise_codes = _group_pool_tsi(items, float_cap, stock_concepts, tsi_map)

        main_accs = [mainline]
        noise_accs = [noise]
        if seg == "strong":
            main_accs.append(strong_mainline)
            noise_accs.append(strong_noise)
        elif seg == "weak":
            main_accs.append(weak_mainline)
            noise_accs.append(weak_noise)

        await _collect_returns(client, main_codes, d_ms, d1_ms, end_ms, *main_accs)
        await _collect_returns(client, noise_codes, d_ms, d1_ms, end_ms, *noise_accs)

    return {
        "days": days,
        "mainline": _agg(mainline),
        "noise": _agg(noise),
        "by_seal": [
            {"label": "强市", "seal_ge": SEAL_STRONG, "days": len(strong_days),
             "mainline": _agg(strong_mainline), "noise": _agg(strong_noise)},
            {"label": "弱市", "seal_lt": SEAL_STRONG, "days": len(weak_days),
             "mainline": _agg(weak_mainline), "noise": _agg(weak_noise)},
        ],
    }


def _accumulate(bars: dict, d: str, d1: str, codes: list[str], accs: list[dict]) -> None:
    for code in codes:
        b_d = bars.get((d, code))
        b_d1 = bars.get((d1, code))
        if not b_d or not b_d1:
            continue
        _record_return(accs, b_d["close"], b_d1["open"], b_d1["close"])


def compute_backtest_v2_local(archive, float_cap: dict, days: int) -> dict:
    """从 DuckDB 归档本地重算「主线前排 vs 杂毛首板」次日收益。

    交易日历取自 daily_stats（归档每天都有），样本价格取自 daily_bars，
    无需任何实时 API 调用。
    """
    dates = sorted(archive.trading_dates(days))
    seal_map = archive.seal_map()

    mainline = _new_acc()
    noise = _new_acc()
    strong_mainline = _new_acc()
    strong_noise = _new_acc()
    weak_mainline = _new_acc()
    weak_noise = _new_acc()
    strong_days: set[str] = set()
    weak_days: set[str] = set()

    for idx in range(len(dates) - 1):
        d = dates[idx]
        d1 = dates[idx + 1]
        pool = [PoolRow(thscode=r["thscode"], limit_up_reason=r["reason"],
                        continue_day_cnt=r["continue_day_cnt"], seal_money=r["seal_money"] or 0)
                for r in archive.pool_rows(d)]
        if not pool:
            continue
        stock_concepts = archive.stock_concepts_map(d)
        if stock_concepts:
            # TSI 口径（归档有概念映射/炸板池时）
            break_codes = set(archive.break_codes(d))
            lu_detail = {it.thscode: {"board": it.continue_day_cnt or 1, "seal": it.seal_money or 0} for it in pool}
            stats = aggregate_concept_stats(lu_detail, break_codes, stock_concepts)
            tsi_map = concept_tsi(stats)
            main_codes, noise_codes = _group_pool_tsi(pool, float_cap, stock_concepts, tsi_map)
        else:
            # 归档初期无概念映射：降级词频
            main_codes, noise_codes = _group_pool(pool, float_cap)

        seal = seal_map.get(d1)
        if seal is not None and seal >= SEAL_STRONG:
            seg = "strong"
            strong_days.add(d1)
        elif seal is not None and seal >= 0:
            seg = "weak"
            weak_days.add(d1)
        else:
            seg = None

        bars = archive.bars_map([d, d1])
        main_accs = [mainline]
        noise_accs = [noise]
        if seg == "strong":
            main_accs.append(strong_mainline)
            noise_accs.append(strong_noise)
        elif seg == "weak":
            main_accs.append(weak_mainline)
            noise_accs.append(weak_noise)

        _accumulate(bars, d, d1, main_codes, main_accs)
        _accumulate(bars, d, d1, noise_codes, noise_accs)

    return {
        "days": days,
        "mainline": _agg(mainline),
        "noise": _agg(noise),
        "by_seal": [
            {"label": "强市", "seal_ge": SEAL_STRONG, "days": len(strong_days),
             "mainline": _agg(strong_mainline), "noise": _agg(strong_noise)},
            {"label": "弱市", "seal_lt": SEAL_STRONG, "days": len(weak_days),
             "mainline": _agg(weak_mainline), "noise": _agg(weak_noise)},
        ],
    }
