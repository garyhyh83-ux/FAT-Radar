from __future__ import annotations
from datetime import datetime, timedelta, timezone

from app.services.tsi import concept_tsi, aggregate_concept_stats
from app.services.sector_aggregator import is_noise_concept

_BATCH = 50
_CN_TZ = timezone(timedelta(hours=8))


async def fetch_concept_rank(client, cache) -> list[dict]:
    """所有 A 股概念指数，附涨停家数 + 题材强度指数 TSI。"""
    catalog = await client.get(
        "/api/a-share-index/catalog/ths-index-list", params={"tag": "cn_concept"}
    )
    items = []
    if isinstance(catalog, dict):
        items = [it for it in (catalog.get("item") or []) if not is_noise_concept(it.get("name"))]

    codes = [it.get("thscode") for it in items if it.get("thscode")]
    quotes = await _batch_snapshot(client, codes, "/api/a-share-index/prices/snapshot")
    current_turnover = {c: (quotes.get(c) or {}).get("turnover") or 0 for c in codes}
    prev_avg = await _prev_avg_turnover(client, cache, codes)
    amplification = {}
    for c in codes:
        avg = prev_avg.get(c)
        cur = current_turnover.get(c) or 0
        if avg and cur:
            amplification[c] = cur / avg
    stats = await _concept_stats(client)
    tsi_map = concept_tsi(stats, amplification)

    concepts = []
    for it in items:
        thscode = it.get("thscode")
        q = quotes.get(thscode) or {}
        pct = q.get("price_change_ratio_pct")
        st = stats.get(thscode, {})
        lu = st.get("lu", 0)
        tsi = tsi_map.get(thscode, 0)
        concepts.append({
            "thscode": thscode,
            "name": it.get("name"),
            "price_change_ratio_pct": pct,
            "last_price": q.get("last_price"),
            "limit_up_count": lu,
            "tsi": tsi,
        })
    concepts.sort(key=lambda c: -(c["price_change_ratio_pct"] if c["price_change_ratio_pct"] is not None else -1e9))
    return concepts


async def fetch_concept_stocks(client, thscode: str, cache) -> list[dict]:
    """某概念指数当前成分股，按涨跌幅降序，附连板数（0=非涨停，1=首板，N=N板）。"""
    data = await client.get(
        "/api/a-share-index/constituents/ths-stock-list", params={"thscode": thscode}
    )
    items = []
    if isinstance(data, dict):
        items = data.get("item") or []

    codes = [it.get("thscode") for it in items if it.get("thscode")]
    quotes = await _batch_snapshot(client, codes, "/api/a-share/prices/snapshot")
    board_map = await _limit_up_board_map(client, cache)
    limit_down_codes = await _limit_down_codes(client, cache)

    stocks = []
    for it in items:
        thscode = it.get("thscode")
        q = quotes.get(thscode) or {}
        pct = q.get("price_change_ratio_pct")
        stocks.append({
            "thscode": thscode,
            "name": it.get("name"),
            "price_change_ratio_pct": pct,
            "last_price": q.get("last_price"),
            "turnover": q.get("turnover"),
            "board_cnt": board_map.get(thscode, 0),
            "limit_down": thscode in limit_down_codes,
        })
    stocks.sort(key=lambda s: -(s["price_change_ratio_pct"] if s["price_change_ratio_pct"] is not None else -1e9))
    return stocks


async def _batch_snapshot(client, codes: list[str], path: str) -> dict:
    out = {}
    for i in range(0, len(codes), _BATCH):
        chunk = codes[i:i + _BATCH]
        snap = await client.get(path, params={"thscodes": ",".join(chunk)})
        if isinstance(snap, dict):
            for q in (snap.get("item") or []):
                if q.get("thscode"):
                    out[q["thscode"]] = q
    return out


async def _prev_avg_turnover(client, cache, codes: list[str]) -> dict:
    """概念指数前 5 个交易日均成交额（每日缓存，避免盘中反复拉历史）。"""
    key = "concept_prev_avg_turnover"
    cached = cache.get_json(key)
    if cached is not None:
        return cached

    now = datetime.now(_CN_TZ)
    end_ms = int(now.timestamp() * 1000)
    start_ms = int((now - timedelta(days=30)).timestamp() * 1000)

    prev_avg: dict[str, float] = {}
    for i in range(0, len(codes), 10):
        chunk = codes[i:i + 10]
        data = await client.get(
            "/api/a-share-index/prices/historical-batch",
            params={"thscodes": ",".join(chunk), "interval": "1d", "start": start_ms, "end": end_ms},
        )
        if not isinstance(data, dict):
            continue
        for group in (data.get("item") or []):
            thscode = group.get("thscode")
            bars = group.get("item") or []
            if not thscode or len(bars) < 6:
                continue
            prev = [b.get("turnover") or 0 for b in bars[-6:-1]]
            if prev:
                prev_avg[thscode] = sum(prev) / len(prev)
    cache.set_json(key, prev_avg, ttl=21600)  # 6 小时
    return prev_avg


async def _latest_date_ms(client) -> int | None:
    cal = await client.get("/api/a-share/calendar/trading-days")
    if isinstance(cal, dict):
        cal_items = cal.get("item") or []
        if cal_items:
            return cal_items[-1].get("date_ms")
    return None


async def _limit_down_codes(client, cache) -> set[str]:
    """跌停池 → thscode 集合（缓存 60s，跨概念共享）。"""
    key = "concept_limit_down_codes"
    cached = cache.get_json(key)
    if cached is not None:
        return set(cached)
    date_ms = await _latest_date_ms(client)
    if not date_ms:
        return set()
    codes: set[str] = set()
    page = 1
    while True:
        data = await client.get(
            "/api/a-share/special-data/limit-down-pool",
            params={"date_ms": date_ms, "page": page, "size": 200},
        )
        if not isinstance(data, dict):
            break
        items = data.get("item") or []
        for it in items:
            if it.get("thscode"):
                codes.add(it["thscode"])
        total = (data.get("pagination") or {}).get("total", 0)
        if not items or page * 200 >= total:
            break
        page += 1
    cache.set_json(key, list(codes), ttl=60)
    return codes


async def _limit_up_board_map(client, cache) -> dict:
    """涨停池（最近交易日）→ {stock_thscode: 连板数}（缓存 60s，跨概念共享）。"""
    key = "concept_limit_up_board"
    cached = cache.get_json(key)
    if cached is not None:
        return cached
    date_ms = await _latest_date_ms(client)
    if not date_ms:
        return {}

    board_map: dict[str, int] = {}
    page = 1
    while True:
        data = await client.get(
            "/api/a-share/special-data/limit-up-pool",
            params={"date_ms": date_ms, "page": page, "size": 200,
                    "sort_field": "continue_day_cnt", "sort_dir": "desc"},
        )
        if not isinstance(data, dict):
            break
        items = data.get("item") or []
        for it in items:
            if it.get("thscode"):
                board_map[it["thscode"]] = it.get("continue_day_cnt") or 0
        total = (data.get("pagination") or {}).get("total", 0)
        if not items or page * 200 >= total:
            break
        page += 1
    cache.set_json(key, board_map, ttl=60)
    return board_map


async def _limit_up_detail(client) -> dict:
    """涨停池 → {thscode: {"board": int, "seal": float}}。"""
    date_ms = await _latest_date_ms(client)
    if not date_ms:
        return {}

    detail: dict[str, dict] = {}
    page = 1
    while True:
        data = await client.get(
            "/api/a-share/special-data/limit-up-pool",
            params={"date_ms": date_ms, "page": page, "size": 200,
                    "sort_field": "continue_day_cnt", "sort_dir": "desc"},
        )
        if not isinstance(data, dict):
            break
        items = data.get("item") or []
        for it in items:
            code = it.get("thscode")
            if code:
                detail[code] = {
                    "board": it.get("continue_day_cnt") or 0,
                    "seal": it.get("max_seal_money") or it.get("seal_money") or 0,
                }
        total = (data.get("pagination") or {}).get("total", 0)
        if not items or page * 200 >= total:
            break
        page += 1
    return detail


async def _break_codes(client) -> set[str]:
    """炸板池 → thscode 集合。"""
    date_ms = await _latest_date_ms(client)
    if not date_ms:
        return set()

    codes: set[str] = set()
    page = 1
    while True:
        data = await client.get(
            "/api/a-share/special-data/limit-break-pool",
            params={"date_ms": date_ms, "page": page, "size": 200},
        )
        if not isinstance(data, dict):
            break
        items = data.get("item") or []
        for it in items:
            if it.get("thscode"):
                codes.add(it["thscode"])
        total = (data.get("pagination") or {}).get("total", 0)
        if not items or page * 200 >= total:
            break
        page += 1
    return codes


async def _concept_stats(client) -> dict:
    """涨停池 + 炸板池 → 每概念 {lu, seal, board, break}。"""
    lu_detail = await _limit_up_detail(client)
    break_codes = await _break_codes(client)
    all_codes = list(set(list(lu_detail.keys()) + list(break_codes)))

    stock_concepts: dict[str, list[str]] = {}
    for i in range(0, len(all_codes), 100):
        chunk = all_codes[i:i + 100]
        data = await client.get(
            "/api/a-share-index/constituents/ths-index-list-by-stock",
            params={"thscode": ",".join(chunk), "type": "cn_concept"},
        )
        if isinstance(data, dict):
            for item in (data.get("item") or []):
                stock = item.get("thscode")
                if stock:
                    stock_concepts[stock] = [idx.get("thscode") for idx in (item.get("index_list") or []) if idx.get("thscode") and not is_noise_concept(idx.get("name"))]

    stats: dict[str, dict] = {}
    for stock, concepts in stock_concepts.items():
        for c in concepts:
            s = stats.setdefault(c, {"lu": 0, "seal": 0.0, "board": 0, "break": 0})
            if stock in lu_detail:
                s["lu"] += 1
                s["seal"] += lu_detail[stock]["seal"]
                s["board"] = max(s["board"], lu_detail[stock]["board"])
            if stock in break_codes:
                s["break"] += 1
    return stats
