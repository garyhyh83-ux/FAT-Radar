from __future__ import annotations
import json
import re
from collections import Counter
from pathlib import Path

_KEYWORDS_PATH = Path(__file__).resolve().parent.parent.parent / "theme_keywords.json"


def load_themes() -> list[dict]:
    """读取外部关键词库文件（可编辑持续更新）。"""
    try:
        data = json.loads(_KEYWORDS_PATH.read_text(encoding="utf-8"))
        return data.get("themes", [])
    except Exception:
        return []


def cluster_themes(limit_up_pool: list[dict]) -> dict:
    """涨停池按涨停原因聚合到主题，返回 {主题: {lu, seal, board, weight, codes, reasons}}。

    一票可归多个主题；涨停原因为空时回退用概念标签匹配。codes 为该主题命中的股票代码（供下钻）。
    reasons 为该主题所有涨停原因的关键词（供提取最强子概念）。
    """
    themes = load_themes()
    stats: dict = {}

    def _hit(text: str) -> list[str]:
        if not text:
            return []
        hits = []
        for t in themes:
            for kw in t.get("keywords", []):
                if kw and kw.upper() in text:
                    hits.append(t["name"])
                    break
        return hits

    for it in limit_up_pool:
        code = it.get("thscode")
        seal = it.get("max_seal_money") or it.get("seal_money") or 0
        board = it.get("continue_day_cnt") or 1
        reason = (it.get("limit_up_reason") or "").upper()

        names = _hit(reason) if reason else []
        if not names:
            concepts = " ".join(str(c) for c in (it.get("concepts") or []))
            names = _hit(concepts.upper())

        parts = [p.strip() for p in re.split(r"[+/、,，;；]+", reason) if p.strip()]

        for name in names:
            t = next((x for x in themes if x["name"] == name), None)
            s = stats.setdefault(name, {"lu": 0, "seal": 0.0, "board": 0, "weight": (t or {}).get("weight", 1.0), "codes": [], "reasons": []})
            s["lu"] += 1
            s["seal"] += seal
            s["board"] = max(s["board"], board)
            if code:
                s["codes"].append(code)
            s["reasons"].extend(parts)

    return stats


def theme_rank(stats: dict) -> list[dict]:
    """主题热度分：涨停45% + 连板25% + 封单20% + 均封10%，降序，附最强子概念。"""
    if not stats:
        return []
    max_lu = max((s["lu"] for s in stats.values()), default=1) or 1
    max_board = max((s["board"] for s in stats.values()), default=1) or 1
    max_seal = max((s["seal"] for s in stats.values()), default=1) or 1
    max_avg = max((s["seal"] / s["lu"] for s in stats.values() if s["lu"] > 0), default=1) or 1

    theme_kws = {t["name"]: set(t.get("keywords", [])) for t in load_themes()}

    out: list[dict] = []
    for name, s in stats.items():
        avg_seal = s["seal"] / s["lu"] if s["lu"] > 0 else 0
        score = (
            0.45 * (100 * s["lu"] / max_lu)
            + 0.25 * (100 * s["board"] / max_board)
            + 0.20 * (100 * s["seal"] / max_seal)
            + 0.10 * (100 * avg_seal / max_avg)
        ) * s.get("weight", 1.0)

        # 最强子概念：涨停原因里最频繁的关键词（排除主题名和主题自身关键词）
        sub_concept = None
        kws = theme_kws.get(name, set())
        for kw, _ in Counter(s.get("reasons", [])).most_common():
            if kw and kw != name.upper() and kw not in kws:
                sub_concept = kw
                break

        out.append({
            "name": name,
            "lu": s["lu"],
            "seal": s["seal"],
            "board": s["board"],
            "score": round(score, 1),
            "sub_concept": sub_concept,
            "codes": s.get("codes", []),
        })
    out.sort(key=lambda x: -x["score"])
    return out
