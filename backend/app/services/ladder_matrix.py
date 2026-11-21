from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

BOARD_KEYS = ["two_board", "three_board", "four_board", "five_board", "six_board", "seven_over"]
BOARD_LABELS = ["2板", "3板", "4板", "5板", "6板", "7板+"]

_CN_TZ = timezone(timedelta(hours=8))


def _date_to_ms(datestr: str) -> int:
    """yyyyMMdd 或 YYYY-MM-DD -> 上海时区当日 00:00:00 的毫秒戳。"""
    s = (datestr or "").strip().replace("-", "")
    if len(s) != 8 or not s.isdigit():
        return 0
    dt = datetime.strptime(s, "%Y%m%d").replace(tzinfo=_CN_TZ)
    return int(dt.timestamp() * 1000)


async def compute_ladder_matrix(client, dump_dir: Path) -> dict:
    """连板天梯矩阵 + 涨停池统计。

    1. 无入参拉 limit-up-ladder（近 30 交易日连板梯队），完整结果写临时文件。
    2. 拉 limit-up-pool（目标交易日、分页、continue_day_cnt 降序）取全部涨停池。
    3. 统计涨停数量、最高连板、各连板层级数量、近 30 日最高板高度变化。
    """
    # 1. 连板天梯
    ladder = await client.get("/api/a-share/special-data/limit-up-ladder")
    if not isinstance(ladder, dict):
        ladder = {}

    dump_dir.mkdir(parents=True, exist_ok=True)
    (dump_dir / "limit_up_ladder_full.json").write_text(
        json.dumps(ladder, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    date_list = (ladder.get("window") or {}).get("date_list") or []
    items = ladder.get("item") or []

    rows = []
    max_board_trend = []
    for it in items:
        date = it.get("date")
        boards = it.get("boards") or {}
        counts = [len(boards.get(k) or []) for k in BOARD_KEYS]
        max_board = None
        for idx in range(len(BOARD_KEYS) - 1, -1, -1):
            if counts[idx] > 0:
                max_board = idx + 2  # two_board=2 ... seven_over=7
                break
        rows.append({"date": date, "counts": counts})
        max_board_trend.append({"date": date, "max_board": max_board})

    # 2. 涨停池（最新交易日，分页，按连板数降序）
    latest_date = date_list[0] if date_list else None
    pool_items: list[dict] = []
    total = 0
    if latest_date:
        page = 1
        while True:
            data = await client.get(
                "/api/a-share/special-data/limit-up-pool",
                params={
                    "date_ms": _date_to_ms(latest_date),
                    "page": page,
                    "size": 200,
                    "sort_field": "continue_day_cnt",
                    "sort_dir": "desc",
                },
            )
            if not isinstance(data, dict):
                break
            page_items = data.get("item") or []
            pool_items.extend(page_items)
            total = (data.get("pagination") or {}).get("total", 0) or total
            if not page_items or page * 200 >= total:
                break
            page += 1

    limit_up_count = total or len(pool_items)
    max_board = max((it.get("continue_day_cnt") or 0) for it in pool_items) if pool_items else None

    # 各连板层级数量（按 continue_day_cnt 统计，含首板）
    level_map: dict[int, int] = {}
    for it in pool_items:
        c = it.get("continue_day_cnt") or 0
        level_map[c] = level_map.get(c, 0) + 1
    board_level_counts = [{"level": k, "count": v} for k, v in sorted(level_map.items())]

    return {
        "trade_date": latest_date,
        "limit_up_count": limit_up_count,
        "max_board": max_board,
        "board_level_counts": board_level_counts,
        "max_board_trend": max_board_trend,
        "matrix": {"levels": BOARD_LABELS, "rows": rows},
        "pool_items": [
            {
                "name": it.get("name"),
                "continue_day_cnt": it.get("continue_day_cnt"),
                "limit_up_reason": it.get("limit_up_reason"),
            }
            for it in pool_items
        ],
    }
