from __future__ import annotations


def _normalize_date(s: str) -> str:
    """兼容 YYYYMMDD 与 YYYY-MM-DD 两种日期形态，统一为 YYYY-MM-DD。"""
    s = (s or "").strip()
    if len(s) == 8 and s.isdigit():
        return f"{s[0:4]}-{s[4:6]}-{s[6:8]}"
    return s


async def compute_backtest(client, days: int) -> dict:
    """按最近 N 个交易日聚合涨停情绪时间序列。

    取 limit-up-ladder 的 window.date_list（最近交易日在前），逐日拉
    limit-up-statistics 提取封板率/家数/晋级率/最高连板；某天拉取失败则跳过。
    """
    try:
        ladder = await client.get("/api/a-share/special-data/limit-up-ladder")
    except Exception:
        ladder = None

    date_list: list[str] = []
    if isinstance(ladder, dict):
        window = ladder.get("window") or {}
        date_list = [
            _normalize_date(d) for d in (window.get("date_list") or []) if d
        ]
    dates = sorted(date_list[:days])

    series = []
    for d in dates:
        try:
            stats = await client.get(
                "/api/a-share/special-data/limit-up-statistics",
                params={"date": d},
            )
        except Exception:
            stats = None
        if not isinstance(stats, dict):
            continue

        boards = {b.get("board_level"): b for b in (stats.get("page_boards") or [])}
        exact = [e for e in (stats.get("exact_boards") or []) if isinstance(e, dict)]
        max_board = max(
            (e.get("board_num") for e in exact if e.get("board_num") is not None),
            default=None,
        )
        series.append({
            "date": d,
            "seal_rate": stats.get("seal_rate"),
            "limit_up_count": stats.get("limit_up_stock_count"),
            "open_count": stats.get("open_stock_count"),
            "promo_1to2": (boards.get("two") or {}).get("promotion_rate"),
            "promo_2to3": (boards.get("three") or {}).get("promotion_rate"),
            "promo_3to4": (boards.get("four") or {}).get("promotion_rate"),
            "promo_5plus": (boards.get("five_plus") or {}).get("promotion_rate"),
            "max_board": max_board,
        })

    return {"days": days, "series": series}
