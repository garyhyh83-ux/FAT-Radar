import fakeredis
from app.schedulers.market_jobs import MarketJobs
from app.storage.redis_cache import RedisCache
from app.models.schemas import LimitUpPoolItem


class FakeClient:
    def __init__(self, pages):
        self._pages = pages
        self.calls = []

    async def get(self, path, **kw):
        self.calls.append(path)
        return {"pagination": {"total": len(self._pages)}, "item": self._pages}


class FakeWS:
    def __init__(self):
        self.sent = []

    async def broadcast(self, msg):
        self.sent.append(msg)


def _item(code, seal, cnt=1):
    return {
        "thscode": code, "ticker": code[:6], "name": "x", "is_st": False, "is_new": False,
        "last_price": 10.0, "price_change_ratio_pct": 10.0, "limit_up_time": "09:40",
        "limit_up_reason": "机器人", "continue_day_text": "首板", "continue_day_cnt": cnt,
        "seal_money": seal, "max_seal_money": seal, "open_times": 0,
    }


async def test_poll_limit_up_stores_and_broadcasts_new():
    cache = RedisCache(fakeredis.FakeRedis())
    ws = FakeWS()
    client = FakeClient([_item("000001.SZ", 1e8)])
    jobs = MarketJobs(client=client, cache=cache, ws=ws, cfg=None)
    await jobs.poll_limit_up_pool()

    snap = cache.get_snapshot("limit_up_pool")
    assert "000001.SZ" in snap
    # 第一帧：全部视为新涨停
    assert any(e["event"] == "NEW_LIMIT_UP" for e in ws.sent[-1]["events"])
