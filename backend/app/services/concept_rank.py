from __future__ import annotations

_BATCH = 50


async def fetch_concept_rank(client) -> list[dict]:
    """所有 A 股概念指数，按涨跌幅降序，附涨停家数。"""
    catalog = await client.get(
        "/api/a-share-index/catalog/ths-index-list", params={"tag": "cn_concept"}
    )
    items = []
    if isinstance(catalog, dict):
        items = catalog.get("item") or []

    codes = [it.get("thscode") for it in items if it.get("thscode")]
    quotes = await _batch_snapshot(client, codes, "/api/a-share-index/prices/snapshot")
    limit_up_count = await _limit_up_count_by_concept(client)

    concepts = []
    for it in items:
        thscode = it.get("thscode")
        q = quotes.get(thscode) or {}
        pct = q.get("price_change_ratio_pct")
        concepts.append({
            "thscode": thscode,
            "name": it.get("name"),
            "price_change_ratio_pct": pct,
            "last_price": q.get("last_price"),
            "limit_up_count": limit_up_count.get(thscode, 0),
        })
    concepts.sort(key=lambda c: -(c["price_change_ratio_pct"] if c["price_change_ratio_pct"] is not None else -1e9))
    return concepts


async def fetch_concept_stocks(client, thscode: str) -> list[dict]:
    """某概念指数当前成分股，按涨跌幅降序，附连板数（0=非涨停，1=首板，N=N板）。"""
    data = await client.get(
        "/api/a-share-index/constituents/ths-stock-list", params={"thscode": thscode}
    )
    items = []
    if isinstance(data, dict):
        items = data.get("item") or []

    codes = [it.get("thscode") for it in items if it.get("thscode")]
    quotes = await _batch_snapshot(client, codes, "/api/a-share/prices/snapshot")
    board_map = await _limit_up_board_map(client)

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
            "board_cnt": board_map.get(thscode, 0),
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


async def _limit_up_board_map(client) -> dict:
    """涨停池（最近交易日）→ {stock_thscode: 连板数}。"""
    cal = await client.get("/api/a-share/calendar/trading-days")
    date_ms = None
    if isinstance(cal, dict):
        cal_items = cal.get("item") or []
        if cal_items:
            date_ms = cal_items[-1].get("date_ms")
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
    return board_map


async def _limit_up_count_by_concept(client) -> dict:
    """涨停池 → 个股反查概念，聚合每个概念 thscode 的涨停家数。"""
    board_map = await _limit_up_board_map(client)
    codes = list(board_map.keys())

    count: dict[str, int] = {}
    for i in range(0, len(codes), 100):
        chunk = codes[i:i + 100]
        data = await client.get(
            "/api/a-share-index/constituents/ths-index-list-by-stock",
            params={"thscode": ",".join(chunk), "type": "cn_concept"},
        )
        if isinstance(data, dict):
            for item in (data.get("item") or []):
                for idx in (item.get("index_list") or []):
                    code = idx.get("thscode")
                    if code:
                        count[code] = count.get(code, 0) + 1
    return count
