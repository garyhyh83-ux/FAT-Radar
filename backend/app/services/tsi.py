from __future__ import annotations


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
    """题材强度指数（相对归一化）：
    TSI = 0.30·S广度 + 0.30·S封单 + 0.25·S量能 + 0.15·S身位 − P炸板

    各子项按「原始值 / 全市场最大值 × 100」归一化，使最强题材拿到满分，
    避免绝对公式在少数涨停时就饱和、以及炸板绝对家数对大题材的过度惩罚。
    """
    amp = amplification or {}
    raw: dict = {}
    for c, st in stats.items():
        raw[c] = {
            "breadth": st["lu"] + max(0, st["board"] - 1) * 0.5,
            "seal": st["seal"],
            "volume": max(0.0, amp.get(c) or 0.0),
            "position": st["board"],
            "break": st["break"],
        }
    if not raw:
        return {}

    max_breadth = max(r["breadth"] for r in raw.values()) or 1
    max_seal = max(r["seal"] for r in raw.values()) or 1
    max_volume = max(r["volume"] for r in raw.values()) or 1
    max_position = max(r["position"] for r in raw.values()) or 1
    max_break = max(r["break"] for r in raw.values()) or 1

    out: dict = {}
    for c, r in raw.items():
        s_breadth = 100.0 * r["breadth"] / max_breadth
        s_seal = 100.0 * r["seal"] / max_seal
        s_volume = 100.0 * r["volume"] / max_volume
        s_position = 100.0 * r["position"] / max_position
        p_break = 20.0 * r["break"] / max_break
        tsi = 0.30 * s_breadth + 0.30 * s_seal + 0.25 * s_volume + 0.15 * s_position - p_break
        out[c] = round(max(0.0, tsi), 1)
    return out
