from __future__ import annotations
from collections import defaultdict


def _to_date(yyyymmdd: str) -> str:
    """yyyyMMdd -> yyyy-MM-dd"""
    return f"{yyyymmdd[:4]}-{yyyymmdd[4:6]}-{yyyymmdd[6:8]}"


async def compute_dragon_tiger_flow(client, days: int) -> dict:
    """龙虎榜概念资金流：近 N 交易日，按概念等分净额并累计。

    一只股票有多个概念时按概念数等分净额，保证概念聚合总额守恒。
    默认只纳入 range_days=1（当日榜），避免 1 日榜与 3 日榜重复。
    同时产出 net / org / hot 三条累计轨迹（全部榜 / 机构 / 游资）。
    """
    cal = await client.get("/api/a-share/calendar/trading-days")
    all_dates = [d.get("date") for d in (cal.get("item") or []) if d.get("date")]
    dates = all_dates[-days:] if all_dates else []

    net_day: dict[str, dict[str, float]] = defaultdict(lambda: defaultdict(float))
    org_day: dict[str, dict[str, float]] = defaultdict(lambda: defaultdict(float))
    hot_day: dict[str, dict[str, float]] = defaultdict(lambda: defaultdict(float))
    stock_net: dict[str, dict[str, float]] = defaultdict(lambda: defaultdict(float))
    latest_summary: dict | None = None
    raw_stock_net: dict[str, float] = {}

    for day in dates:
        data = await client.get(
            "/api/a-share/special-data/dragon-tiger-list",
            params={"board_type": "all", "date": _to_date(day)},
        )
        if not isinstance(data, dict):
            continue
        items = [it for it in (data.get("stock_items") or []) if it.get("range_days") == 1]
        if items:
            latest_summary = _summary(items)
            raw_stock_net = {}
            for it in items:
                name = it.get("name") or ""
                raw_stock_net[name] = raw_stock_net.get(name, 0) + (it.get("net_value") or 0)
        for it in items:
            concepts = [c.get("name") for c in (it.get("concept_list") or []) if c and c.get("name")]
            k = len(concepts)
            if k == 0:
                continue
            net = it.get("net_value") or 0
            org = it.get("org_net_value") or 0
            hot = it.get("hot_money_net_value") or 0
            name = it.get("name") or ""
            for c in concepts:
                net_day[c][day] += net / k
                org_day[c][day] += org / k
                hot_day[c][day] += hot / k
                stock_net[c][name] += net / k

    concepts = []
    for c in net_day:
        net_vals = _cumsum(net_day[c], dates)
        org_vals = _cumsum(org_day[c], dates)
        hot_vals = _cumsum(hot_day[c], dates)
        stocks = sorted(stock_net[c].items(), key=lambda kv: kv[1], reverse=True)
        concepts.append({
            "name": c,
            "values": net_vals,
            "org_values": org_vals,
            "hot_values": hot_vals,
            "end": net_vals[-1] if net_vals else 0.0,
            "org": org_vals[-1] if org_vals else 0.0,
            "hot": hot_vals[-1] if hot_vals else 0.0,
            "stocks": [{"name": n, "net": v} for n, v in stocks],
        })
    concepts.sort(key=lambda c: -abs(c["end"]))

    return {
        "days": days,
        "trade_dates": dates,  # yyyyMMdd，升序
        "summary": latest_summary or {},
        "raw_stocks": [{"name": n, "net": v} for n, v in sorted(raw_stock_net.items(), key=lambda kv: -kv[1])],
        "concepts": concepts,
    }


def _cumsum(day_map: dict[str, float], dates: list[str]) -> list[float]:
    vals = []
    cum = 0.0
    for day in dates:
        cum += day_map.get(day, 0.0)
        vals.append(cum)
    return vals


def _summary(items: list[dict]) -> dict:
    def s(key):
        return sum(it.get(key) or 0 for it in items)
    return {
        "stock_count": len(items),
        "buy_value": s("buy_value"),
        "sell_value": s("sell_value"),
        "net_value": s("net_value"),
        "org_net_value": s("org_net_value"),
        "hot_money_net_value": s("hot_money_net_value"),
    }
