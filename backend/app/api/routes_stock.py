from __future__ import annotations
from fastapi import APIRouter, Request
from app.storage.redis_cache import RedisCache

router = APIRouter()


@router.get("/api/radar/stock/{thscode}")
async def stock_lens(thscode: str, request: Request):
    cache: RedisCache = request.app.state.cache
    client = request.app.state.ths

    key = f"lens:{thscode}"
    cached = cache.get_json(key)
    if cached is not None:
        return cached

    result = {
        "thscode": thscode,
        "concepts": await _fetch_concepts(client, thscode),
        "anomaly": await _fetch_anomaly(client, thscode),
        "dragon_tiger": await _fetch_dragon_tiger(client, thscode),
    }
    cache.set_json(key, result, ttl=300)
    return result


async def _fetch_concepts(client, thscode: str) -> list:
    try:
        data = await client.get(
            "/api/a-share-index/constituents/ths-index-list-by-stock",
            params={"thscode": thscode},
        )
    except Exception:
        return []
    if not isinstance(data, dict):
        return []
    items = data.get("item", []) or []
    if not items:
        return []
    index_list = items[0].get("index_list", []) or []
    # 只保留题材概念与行业，过滤掉特色指数(融资融券/沪股通)与地域(北京/上海)等噪声
    return [x for x in index_list if x.get("type") in ("cn_concept", "industry")]


async def _fetch_anomaly(client, thscode: str) -> dict | None:
    try:
        data = await client.get(
            "/api/a-share/special-data/anomaly-analysis-stock",
            params={"thscodes": thscode},
        )
    except Exception:
        return None
    if not isinstance(data, dict):
        return None
    items = data.get("item", []) or []
    return items[0] if items else None


async def _fetch_dragon_tiger(client, thscode: str):
    try:
        return await client.get(
            "/api/a-share/special-data/dragon-tiger-stock-institution",
            params={"thscode": thscode},
        )
    except Exception:
        return None
