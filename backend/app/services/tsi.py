from __future__ import annotations


def compute_tsi(lu: int, seal_sum: float, max_board: int, break_count: int, amplification: float | None = None) -> float:
    """题材强度指数：广度 30% + 封单 30% + 量能 25% + 身位 15% - 炸板惩罚。"""
    s_breadth = min(100.0, lu * 15.0 + max(0, max_board - 1) * 5.0)
    s_seal = min(100.0, (seal_sum / 1e8) * 20.0)
    s_volume = min(100.0, max(0.0, (amplification or 0.0)) * 50.0)
    s_position = min(100.0, max_board * 20.0)
    p_break = min(30.0, break_count * 10.0)
    tsi = 0.30 * s_breadth + 0.30 * s_seal + 0.25 * s_volume + 0.15 * s_position - p_break
    return round(max(0.0, tsi), 1)


def aggregate_concept_stats(lu_detail: dict, break_codes: set, stock_concepts: dict) -> dict:
    """按概念聚合涨停/封单/连板/炸板。

    lu_detail: {stock_thscode: {"board": int, "seal": float}}
    break_codes: 炸板 stock_thscode 集合
    stock_concepts: {stock_thscode: set[concept_thscode]}
    返回 {concept_thscode: {"lu", "seal", "board", "break"}}
    """
    stats: dict = {}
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


def concept_tsi(stats: dict, amplification: dict | None = None) -> dict:
    """{concept_thscode: tsi}。"""
    amp = amplification or {}
    return {
        c: compute_tsi(st["lu"], st["seal"], st["board"], st["break"], amp.get(c))
        for c, st in stats.items()
    }
