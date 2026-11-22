from __future__ import annotations
import json


class RedisCache:
    def __init__(self, client):
        self._r = client

    def set_json(self, key: str, obj, ttl: int | None = None) -> None:
        self._r.set(key, json.dumps(obj, ensure_ascii=False), ex=ttl)

    def get_json(self, key: str):
        raw = self._r.get(key)
        if not raw:
            return None
        try:
            return json.loads(raw)
        except Exception:
            return None

    def set_snapshot(self, pool: str, items: dict) -> None:
        self.set_json(f"snapshot:{pool}", items)

    def get_snapshot(self, pool: str) -> dict | None:
        return self.get_json(f"snapshot:{pool}")

    def close(self) -> None:
        self._r.close()
