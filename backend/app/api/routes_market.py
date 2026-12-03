from __future__ import annotations
from pathlib import Path
from fastapi import APIRouter, Depends, Request
from app.core.config import detect_phase, now_cn
from app.storage.redis_cache import RedisCache
from app.services.dragon_tiger_flow import compute_dragon_tiger_flow
from app.services.ladder_matrix import compute_ladder_matrix
from app.services.concept_rank import fetch_concept_rank, fetch_concept_stocks

router = APIRouter()

_DUMP_DIR = Path(__file__).resolve().parent.parent.parent / "data"


def get_cache(request: Request) -> RedisCache:
    return request.app.state.cache


@router.get("/api/health")
async def health(request: Request):
    return {"ok": True, "ready": getattr(request.app.state, "ready", False)}


@router.get("/api/radar/news-detail")
async def news_detail(request: Request, seq: str):
    """公告详情与解读（seq 传快讯的 id）。"""
    cache = request.app.state.cache
    key = f"news_detail:{seq}"
    cached = cache.get_json(key)
    if cached is not None:
        return cached
    try:
        data = await request.app.state.ths.get("/api/news/notice/detail", params={"seq": seq})
    except Exception:
        data = {}
    result = data if isinstance(data, dict) else {}
    cache.set_json(key, result, ttl=1800)
    return result


@router.get("/api/radar/intraday-summary")
async def intraday_summary(cache: RedisCache = Depends(get_cache)):
    """盘中盘面综述（一句话）。"""
    return cache.get_json("intraday_summary") or {}


@router.get("/api/radar/intraday-summaries")
async def intraday_summaries(cache: RedisCache = Depends(get_cache), date: str | None = None):
    """盘中盘面综述历史列表（按日，最新在前）。"""
    d = date or now_cn().strftime("%Y-%m-%d")
    return cache.get_json(f"intraday_summaries:{d}") or []


@router.post("/api/radar/intraday-summary/regenerate")
async def intraday_summary_regenerate(request: Request):
    """手动重新生成盘中盘面综述（绕过时段检查，供测试）。"""
    jobs = getattr(request.app.state, "jobs", None)
    if jobs is None:
        return {"error": "jobs 未初始化"}
    await jobs.generate_intraday_summary(force=True)
    return request.app.state.cache.get_json("intraday_summary") or {}


@router.get("/api/radar/sector-logic")
async def sector_logic(request: Request, thscode: str):
    """主线题材逻辑解读：为什么这个题材强。"""
    cache = request.app.state.cache
    client = request.app.state.ths
    llm = getattr(request.app.state, "llm", None)
    app_settings = getattr(request.app.state, "app_settings", None)
    if llm is None or not getattr(llm, "configured", False) or (app_settings is not None and not app_settings.is_on("concept_logic")):
        return {}
    key = f"sector_logic:{thscode}"
    cached = cache.get_json(key)
    if cached is not None:
        return cached

    from app.services.daily_review import generate_sector_logic

    # 从 concept_rank（全量概念）匹配 tsi / limit_up_count；main_sectors 只有 top3 会漏
    concept_rank = cache.get_json("concept_rank") or []
    sector = next((s for s in concept_rank if s.get("thscode") == thscode), None)

    stocks = await fetch_concept_stocks(client, thscode, cache)
    limit_up_pool = cache.get_snapshot("limit_up_pool") or {}
    limit_up_stocks = []
    for s in stocks:
        if (s.get("board_cnt") or 0) >= 1:
            pool_item = limit_up_pool.get(s.get("thscode")) or {}
            limit_up_stocks.append({
                "name": s.get("name"),
                "board": s.get("board_cnt"),
                "reason": pool_item.get("limit_up_reason"),
                "seal_money": pool_item.get("seal_money"),
            })

    # 最高板 / 封单额从涨停股列表实时计算（不依赖 main_sectors）
    max_board = max((s["board"] for s in limit_up_stocks), default=None)
    seal_money_sum = sum((s.get("seal_money") or 0) for s in limit_up_stocks)

    context = {
        "name": (sector or {}).get("name"),
        "tsi": (sector or {}).get("tsi"),
        "limit_up_count": (sector or {}).get("limit_up_count") or len(limit_up_stocks),
        "seal_money": round(seal_money_sum / 1e8, 2) if seal_money_sum else None,
        "max_board": max_board,
        "limit_up_stocks": limit_up_stocks,
    }
    try:
        content = await generate_sector_logic(context, llm)
    except Exception:
        return {}
    result = {"content": content}
    cache.set_json(key, result, ttl=600)
    return result


@router.get("/api/radar/potential-themes")
async def potential_themes(request: Request):
    """今日潜力题材（盘前分析提取的 3 个可能爆发题材）。"""
    cache = request.app.state.cache
    today = now_cn().strftime("%Y-%m-%d")
    return cache.get_json(f"potential_themes:{today}") or []


@router.get("/api/radar/snapshot")
async def snapshot(cache: RedisCache = Depends(get_cache)):
    return {
        "phase": detect_phase(now_cn()),
        "stats": cache.get_json("stats") or {},
        "yesterday_stats": cache.get_json("yesterday_stats") or {},
        "main_sectors": cache.get_json("main_sectors") or [],
        "negative_sectors": cache.get_json("negative_sectors") or [],
        "skyrocket": cache.get_json("skyrocket") or [],
        "hot_rank": cache.get_json("hot_rank") or [],
        "limit_up_pool": list((cache.get_snapshot("limit_up_pool") or {}).values()),
        "first_board_signals": cache.get_json("first_board_signals") or [],
        "mainline_surge": cache.get_json("mainline_surge") or [],
        "market_indexes": cache.get_json("market_indexes") or [],
        "market_turnover": cache.get_json("market_turnover") or {},
        "break_pool": list((cache.get_snapshot("break_pool") or {}).values()),
        "limit_down_pool": list((cache.get_snapshot("limit_down_pool") or {}).values()),
        "auction_seal_compare": cache.get_json("auction_seal_compare") or [],
        "first_board_one_line": cache.get_json("first_board_one_line") or [],
        "auction_benchmark": cache.get_json("auction_benchmark") or [],
        "one_to_two": cache.get_json("one_to_two") or {},
        "ladder": cache.get_json("ladder") or [],
        "dragon_tiger": cache.get_json("dragon_tiger") or {},
        "news_flash": cache.get_json("news_flash") or [],
        "hot_topics": cache.get_json("hot_topics") or [],
        "abnormal_monitor": cache.get_json("abnormal_monitor") or [],
        "abnormal_monitor_history": cache.get_json("abnormal_monitor_history") or [],
        "anomaly_analysis": cache.get_json("anomaly_analysis") or [],
        "theme_rank": cache.get_json("theme_rank") or [],
    }


@router.get("/api/radar/dragon-tiger-flow")
async def dragon_tiger_flow(request: Request, days: int = 20):
    """龙虎榜概念资金流：近 N 交易日概念累计净额轨迹。"""
    days = max(1, min(days, 60))
    cache = request.app.state.cache
    # 点击龙虎榜时按需刷新榜单：17:30 前用前一日缓存，17:30 后拉当日一次
    jobs = getattr(request.app.state, "jobs", None)
    if jobs is not None:
        await jobs.poll_dragon_tiger()
    key = f"dragon_tiger_flow:{days}"
    cached = cache.get_json(key)
    if cached is not None:
        return cached
    try:
        result = await compute_dragon_tiger_flow(request.app.state.ths, days)
    except Exception as e:
        # API 配额耗尽/异常时优雅降级，避免前端卡在「加载中」
        result = {
            "days": days,
            "trade_dates": [],
            "summary": {},
            "raw_stocks": [],
            "concepts": [],
            "error": str(e),
        }
    cache.set_json(key, result, ttl=300)
    return result


@router.get("/api/radar/ladder-matrix")
async def ladder_matrix(request: Request):
    """连板天梯矩阵 + 涨停池统计（近 30 日连板梯队）。"""
    cache = request.app.state.cache
    key = "ladder_matrix"
    cached = cache.get_json(key)
    if cached is not None:
        return cached
    result = await compute_ladder_matrix(request.app.state.ths, _DUMP_DIR)
    cache.set_json(key, result, ttl=1800)
    return result


@router.get("/api/radar/concept-rank")
async def concept_rank(request: Request):
    """所有 A 股概念指数，按涨跌幅降序。"""
    cache = request.app.state.cache
    key = "concept_rank"
    cached = cache.get_json(key)
    if cached is not None:
        return cached
    concepts = await fetch_concept_rank(request.app.state.ths, cache)
    cache.set_json(key, concepts, ttl=600)
    return concepts


@router.get("/api/radar/concept-stocks")
async def concept_stocks(request: Request, thscode: str):
    """某概念指数成分股，按涨跌幅降序。"""
    cache = request.app.state.cache
    key = f"concept_stocks:{thscode}"
    cached = cache.get_json(key)
    if cached is not None:
        return cached
    stocks = await fetch_concept_stocks(request.app.state.ths, thscode, cache)
    cache.set_json(key, stocks, ttl=300)
    return stocks


@router.post("/api/radar/backfill")
async def backfill(request: Request, days: int = 30):
    """一次性补归档最近 N 个交易日（涨停池/炸板池/概念映射/日线）。"""
    jobs = getattr(request.app.state, "jobs", None)
    if jobs is None:
        return {"archived_days": 0, "error": "jobs 未初始化"}
    count = await jobs.backfill_archive(days)
    return {"archived_days": count}


@router.post("/api/radar/archive/clear")
async def archive_clear(request: Request):
    """清空 DuckDB 归档（历史回测数据）。"""
    archive = getattr(request.app.state, "archive", None)
    if archive is None:
        return {"cleared": False, "error": "归档未启用"}
    archive.clear_all()
    return {"cleared": True}
