from __future__ import annotations

# LLM 功能开关（name -> 显示名）
FEATURES: dict[str, str] = {
    "premarket": "盘前简报",
    "potential_themes": "今日潜力题材",
    "theme_judgment": "主线题材判定",
    "intraday_summary": "盘中盘面综述",
    "daily_review": "盘后复盘",
    "chat": "盘中实时参谋（问答）",
    "stock_decision": "个股决策摘要",
    "concept_logic": "题材逻辑解读",
    "paper_attribution": "模拟盘策略归因",
}


def _mask(key: str) -> str:
    if not key:
        return ""
    if len(key) <= 8:
        return key[:2] + "****"
    return key[:4] + "****" + key[-4:]


def _is_masked(key: str) -> bool:
    return "****" in (key or "")


class AppSettings:
    """运行时系统设置：API Key + LLM 功能开关。存 Redis，.env 兜底。"""

    def __init__(self, cache):
        self._cache = cache
        self._data: dict = {}
        self.reload()

    def _defaults(self) -> dict:
        from app.core.config import get_settings
        s = get_settings()
        return {
            "ths_api_key": s.ths_api_key,
            "ths_base_url": s.ths_base_url,
            "llm_api_key": s.llm_api_key,
            "llm_base_url": s.llm_base_url,
            "llm_model": s.llm_model,
            "features": {name: True for name in FEATURES},
        }

    def reload(self) -> dict:
        data = self._cache.get_json("app_settings")
        if not isinstance(data, dict):
            data = self._defaults()
            self._cache.set_json("app_settings", data)
        data.setdefault("features", {})
        for name in FEATURES:
            data["features"].setdefault(name, True)
        self._data = data
        return self._data

    def get(self) -> dict:
        return self._data

    def masked(self) -> dict:
        d = dict(self._data)
        d["ths_api_key"] = _mask(d.get("ths_api_key", ""))
        d["llm_api_key"] = _mask(d.get("llm_api_key", ""))
        return d

    def save(self, data: dict) -> dict:
        d = self._data
        for k in ("ths_api_key", "llm_api_key"):
            v = (data.get(k) or "").strip()
            if v and not _is_masked(v):
                d[k] = v
        for k in ("ths_base_url", "llm_base_url", "llm_model"):
            v = (data.get(k) or "").strip()
            if v:
                d[k] = v
        feats = data.get("features")
        if isinstance(feats, dict):
            for name in FEATURES:
                if name in feats:
                    d["features"][name] = bool(feats[name])
        self._cache.set_json("app_settings", d)
        return d

    def is_on(self, name: str) -> bool:
        return bool(self._data.get("features", {}).get(name, True))
