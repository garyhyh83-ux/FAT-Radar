from __future__ import annotations
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path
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


def _to_thscode(code: str) -> str:
    """6 位代码 → 带交易所后缀的 thscode。"""
    code = code.strip()
    if "." in code:
        return code
    if code.startswith(("6", "9")):
        return code + ".SH"
    if code.startswith(("4", "8")):
        return code + ".BJ"
    return code + ".SZ"


@router.get("/api/radar/search-stock")
async def search_stock(request: Request, q: str):
    """按名称/代码搜索股票（涨停池/炸板池/跌停池/持仓股）。"""
    q = (q or "").strip()
    if not q:
        return []
    cache = request.app.state.cache
    archive = getattr(request.app.state, "archive", None)

    name_map: dict[str, str] = {}
    for key in ("limit_up_pool", "break_pool", "limit_down_pool"):
        for code, it in (cache.get_snapshot(key) or {}).items():
            if code and it.get("name"):
                name_map[code] = it["name"]
    if archive:
        for p in archive.get_user_positions():
            code = _to_thscode(p.get("code") or "")
            if code and p.get("name"):
                name_map[code] = p["name"]

    q_lower = q.lower()
    results = []
    for code, name in name_map.items():
        ticker = code.split(".")[0]
        if q_lower in name.lower() or q in ticker:
            results.append({"thscode": code, "ticker": ticker, "name": name})
    results.sort(key=lambda x: (not x["name"].lower().startswith(q_lower), x["ticker"]))
    return results[:10]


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
        today = datetime.now(_CN_TZ).strftime("%Y-%m-%d")
        data = None
        try:
            data = await client.get(
                "/api/a-share/special-data/dragon-tiger-stock-institution",
                params={"thscode": thscode, "date": today},
            )
        except Exception:
            data = None
        # 当日无上榜 或 非交易日报错 → 回退默认（最近已披露交易日）
        if not (isinstance(data, dict) and (data.get("item") or [])):
            data = await client.get(
                "/api/a-share/special-data/dragon-tiger-stock-institution",
                params={"thscode": thscode},
            )
        return data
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


@router.get("/api/radar/stock-decision")
async def stock_decision(thscode: str, request: Request):
    """个股决策摘要：利好/利空/结论。"""
    cache = request.app.state.cache
    client = request.app.state.ths
    llm = getattr(request.app.state, "llm", None)
    app_settings = getattr(request.app.state, "app_settings", None)
    if llm is None or not getattr(llm, "configured", False) or (app_settings is not None and not app_settings.is_on("stock_decision")):
        return {}
    key = f"stock_decision:{thscode}"
    cached = cache.get_json(key)
    if cached is not None:
        return cached

    from app.services.daily_review import generate_stock_decision

    concepts = await _fetch_concepts(client, thscode)
    anomaly = await _fetch_anomaly(client, thscode)
    monitor = await _fetch_monitor(client, thscode)
    hot_rank = await _fetch_hot_rank(client, thscode)

    last_price = None
    pct = None
    name = None
    try:
        snap = await client.get("/api/a-share/prices/snapshot", params={"thscodes": thscode})
        items = (snap or {}).get("item") or []
        if items:
            it = items[0]
            last_price = it.get("last_price")
            pct = it.get("price_change_ratio_pct")
            name = it.get("name")
    except Exception:
        pass

    limit_up_pool = cache.get_snapshot("limit_up_pool") or {}
    board_cnt = (limit_up_pool.get(thscode) or {}).get("continue_day_cnt") or 0

    # 龙虎榜：从缓存的全量龙虎榜列表查该股（含净买入/机构/游资）；机构接口只有席位、无净额
    dt_item = {}
    dt_trade_date = None
    dt_cache = cache.get_json("dragon_tiger") or {}
    for it in (dt_cache.get("stock_items") or []):
        if it.get("thscode") == thscode:
            dt_item = it
            break
    dt_trade_date = dt_cache.get("trade_date")

    context = {
        "name": name,
        "code": thscode,
        "concepts": [c.get("name") for c in concepts if c.get("name")],
        "anomaly": {"tag": (anomaly or {}).get("tag_name"), "content": (anomaly or {}).get("analysis_content")},
        "dragon_tiger": {
            "trade_date": dt_trade_date,
            "net_value": dt_item.get("net_value"),
            "org_net": dt_item.get("org_net_value"),
            "hot_money_net": dt_item.get("hot_money_net_value"),
            "buy_value": dt_item.get("buy_value"),
            "sell_value": dt_item.get("sell_value"),
        },
        "monitor": (monitor or {}).get("monitor_label"),
        "hot_rank": hot_rank,
        "kline": {"continue_day_cnt": board_cnt, "change_pct": pct, "last_price": last_price},
    }
    try:
        content = await generate_stock_decision(context, llm)
    except Exception:
        return {}
    result = {"content": content}
    cache.set_json(key, result, ttl=300)
    return result


@router.get("/api/radar/stock-kline/{thscode}")
async def stock_kline(thscode: str, request: Request):
    cache: RedisCache = request.app.state.cache
    client = request.app.state.ths

    key = f"kline:{thscode}"
    cached = cache.get_json(key)
    if cached is not None:
        return cached

    result = await _compute_kline(client, thscode)
    cache.set_json(key, result, ttl=300)
    return result


async def _compute_kline(client, thscode: str) -> dict:
    # 1. 最新快照
    snap_item = None
    try:
        data = await client.get("/api/a-share/prices/snapshot", params={"thscodes": thscode})
        if isinstance(data, dict):
            items = data.get("item") or []
            snap_item = items[0] if items else None
    except Exception:
        snap_item = None

    # 2. 历史日K（约 250 交易日，前复权；450 自然日覆盖）
    now = datetime.now(_CN_TZ)
    end_ms = int(now.timestamp() * 1000)
    start_ms = int((now - timedelta(days=450)).timestamp() * 1000)
    bars = []
    try:
        data = await client.get(
            "/api/a-share/prices/historical",
            params={"thscode": thscode, "interval": "1d",
                    "start": start_ms, "end": end_ms, "adjust": "forward"},
        )
        if isinstance(data, dict):
            bars = data.get("item") or []
    except Exception:
        bars = []

    # 原始长序列写临时文件（不在对话中展开）
    dump_dir = Path(__file__).resolve().parent.parent.parent / "data"
    dump_dir.mkdir(parents=True, exist_ok=True)
    (dump_dir / f"kline_{thscode.replace('.', '_')}.json").write_text(
        json.dumps({"thscode": thscode, "snapshot": snap_item, "bars": bars},
                   ensure_ascii=False, indent=2), encoding="utf-8")

    closes = [b.get("close_price") or 0 for b in bars]
    turnovers = [b.get("turnover") or 0 for b in bars]
    n = len(closes)

    def ma(window: int) -> float | None:
        if n < window:
            return None
        return sum(closes[-window:]) / window

    return {
        "thscode": thscode,
        "snapshot": snap_item,
        "bars": bars,
        "indicators": {
            "range_change": (closes[-1] - closes[0]) / closes[0] if n >= 2 and closes[0] else None,
            "ma5": ma(5),
            "ma20": ma(20),
            "ma60": ma(60),
            "max_drawdown_60": _max_drawdown(closes[-60:]) if n >= 60 else None,
            "avg_turnover_20": sum(turnovers[-20:]) / 20 if n >= 20 else None,
        },
    }


def _max_drawdown(closes: list) -> float | None:
    """区间最大回撤（负值，如 -0.15 表示 -15%）。"""
    if not closes:
        return None
    peak = closes[0]
    mdd = 0.0
    for c in closes:
        if c > peak:
            peak = c
        if peak > 0:
            dd = (c - peak) / peak
            if dd < mdd:
                mdd = dd
    return mdd
