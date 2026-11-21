from __future__ import annotations

_BATCH = 50


async def fetch_concept_rank(client) -> list[dict]:
    """所有 A 股概念指数，按涨跌幅降序。"""
    catalog = await client.get(
        "/api/a-share-index/catalog/ths-index-list", params={"tag": "cn_concept"}
    )
    items = []
    if isinstance(catalog, dict):
        items = catalog.get("item") or []

    codes = [it.get("thscode") for it in items if it.get("thscode")]
    quotes = await _batch_snapshot(client, codes, "/api/a-share-index/prices/snapshot")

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
        })
    concepts.sort(key=lambda c: -(c["price_change_ratio_pct"] if c["price_change_ratio_pct"] is not None else -1e9))
    return concepts


async def fetch_concept_stocks(client, thscode: str) -> list[dict]:
    """某概念指数当前成分股，按涨跌幅降序。"""
    data = await client.get(
        "/api/a-share-index/constituents/ths-stock-list", params={"thscode": thscode}
    )
    items = []
    if isinstance(data, dict):
        items = data.get("item") or []

    codes = [it.get("thscode") for it in items if it.get("thscode")]
    quotes = await _batch_snapshot(client, codes, "/api/a-share/prices/snapshot")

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
