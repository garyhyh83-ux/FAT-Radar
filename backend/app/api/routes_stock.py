from __future__ import annotations
from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Request
from app.storage.redis_cache import RedisCache

router = APIRouter()

_CN_TZ = timezone(timedelta(hours=8))


def _ms_to_date(ms) -> str | None:
    """把接口返回的毫秒时间戳转成 YYYY-MM-DD（东八区）。"""
    if not ms:
        return None
    try:
        return datetime.fromtimestamp(int(ms) / 1000, tz=_CN_TZ).strftime("%Y-%m-%d")
    except (TypeError, ValueError, OSError):
        return None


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
        "monitor": await _fetch_monitor(client, thscode),
        "hot_rank": await _fetch_hot_rank(client, thscode),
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


async def _fetch_monitor(client, thscode: str) -> dict | None:
    """重点监控/严重异动名单：命中则返回监控区间（start_date/end_date 已格式化）。"""
    try:
        data = await client.get(
            "/api/a-share/special-data/abnormal-monitor-list",
            params={"state": "current", "page": 1, "size": 30},
        )
    except Exception:
        return None
    if not isinstance(data, dict):
        return None
    items = data.get("item", []) or []
    if not isinstance(items, list):
        return None
    for rec in items:
        if isinstance(rec, dict) and rec.get("thscode") == thscode:
            return {
                "thscode": rec.get("thscode"),
                "name": rec.get("name"),
                "monitor_label": rec.get("monitor_label"),
                "start_date": _ms_to_date(rec.get("start_date_ms")),
                "end_date": _ms_to_date(rec.get("end_date_ms")),
            }
    return None


async def _fetch_hot_rank(client, thscode: str) -> dict | None:
    """热股榜：命中则返回 rank/rank_change，缺失字段给 None。"""
    try:
        data = await client.get(
            "/api/a-share/special-data/hot-stock-list",
            params={"limit": 50},
        )
    except Exception:
        return None
    if not isinstance(data, dict):
        return None
    items = data.get("item", []) or []
    if not isinstance(items, list):
        return None
    for rec in items:
        if isinstance(rec, dict) and rec.get("thscode") == thscode:
            return {
                "rank": rec.get("rank"),
                "rank_change": rec.get("rank_change"),
            }
    return None
