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


class ThrowingClient:
    async def get(self, path, **kw):
        raise RuntimeError("boom")


class PagedClient:
    def __init__(self, pages, total):
        self._pages = pages
        self._total = total
        self.calls = []

    async def get(self, path, **kw):
        self.calls.append((path, kw))
        page = kw["params"]["page"]
        return {"pagination": {"total": self._total}, "item": self._pages.get(page, [])}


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


async def test_fetch_swallows_and_returns_none():
    jobs = MarketJobs(client=ThrowingClient(), cache=RedisCache(fakeredis.FakeRedis()),
                      ws=FakeWS(), cfg=None)
    assert await jobs._fetch("/api/x") is None


async def test_poll_limit_up_survives_client_error():
    cache = RedisCache(fakeredis.FakeRedis())
    ws = FakeWS()
    jobs = MarketJobs(client=ThrowingClient(), cache=cache, ws=ws, cfg=None)
    await jobs.poll_limit_up_pool()  # 不应抛异常
    assert cache.get_snapshot("limit_up_pool") is None


async def test_poll_limit_up_paginates_all_pages():
    client = PagedClient({1: [_item("000001.SZ", 1e8)], 2: [_item("000002.SZ", 2e8)]}, total=250)
    cache = RedisCache(fakeredis.FakeRedis())
    ws = FakeWS()
    jobs = MarketJobs(client=client, cache=cache, ws=ws, cfg=None)
    await jobs.poll_limit_up_pool()
    snap = cache.get_snapshot("limit_up_pool")
    assert "000001.SZ" in snap
    assert "000002.SZ" in snap


def test_to_stats_promotion_rates():
    jobs = MarketJobs(client=None, cache=RedisCache(fakeredis.FakeRedis()), ws=None, cfg=None)
    stats = {
        "seal_rate": 0.65, "open_stock_count": 25, "limit_up_stock_count": 46,
        "page_boards": [
            {"board_level": "one", "stock_count": 28, "promotion_rate": None},
            {"board_level": "two", "stock_count": 14, "promotion_rate": 0.25},
            {"board_level": "three", "stock_count": 1, "promotion_rate": 0.13},
            {"board_level": "four", "stock_count": 0, "promotion_rate": 0.0},
            {"board_level": "five_plus", "stock_count": 3, "promotion_rate": 0.75},
        ],
    }
    out = jobs._to_stats(stats)
    assert out["promotion_rates"]["1to2"] == 0.25
    assert out["promotion_rates"]["5plus"] == 0.75
