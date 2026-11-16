import fakeredis
from fastapi.testclient import TestClient
from app.main import create_app
from app.services.backtest import compute_backtest
from app.storage.redis_cache import RedisCache


def _stats(seal, limit_up, open_cnt, promo_2, promo_3, promo_4, promo_5, boards):
    return {
        "seal_rate": seal,
        "open_stock_count": open_cnt,
        "limit_up_stock_count": limit_up,
        "page_boards": [
            {"board_level": "one", "stock_count": limit_up, "promotion_rate": None},
            {"board_level": "two", "stock_count": 8, "promotion_rate": promo_2},
            {"board_level": "three", "stock_count": 2, "promotion_rate": promo_3},
            {"board_level": "four", "stock_count": 1, "promotion_rate": promo_4},
            {"board_level": "five_plus", "stock_count": 0, "promotion_rate": promo_5},
        ],
        "exact_boards": [{"board_num": b, "stock_count": 1} for b in boards],
    }


class BacktestFakeClient:
    def __init__(self, date_list, stats_by_date):
        self._date_list = date_list
        self._stats = stats_by_date
        self.calls = []

    async def get(self, path, **kw):
        self.calls.append((path, kw))
        if "limit-up-ladder" in path:
            return {"window": {"date_list": self._date_list}, "item": []}
        if "limit-up-statistics" in path:
            return self._stats.get(kw["params"]["date"])
        return None


async def test_compute_backtest_returns_series():
    client = BacktestFakeClient(
        date_list=["20261114", "20261113", "20261112"],
        stats_by_date={
            "2026-11-14": _stats(0.66, 32, 16, 0.27, 0.50, 0.50, 0.0, [4, 3, 2]),
            "2026-11-13": _stats(0.63, 37, 21, 0.15, 0.40, 0.50, 0.0, [4, 3, 2]),
            "2026-11-12": _stats(0.55, 28, 20, 0.20, 0.33, 0.0, 0.0, [2]),
        },
    )
    result = await compute_backtest(client, days=3)
    assert result["days"] == 3
    series = result["series"]
    assert len(series) == 3
    # YYYYMMDD 转 YYYY-MM-DD 并按日期升序
    assert [s["date"] for s in series] == ["2026-11-12", "2026-11-13", "2026-11-14"]

    first = series[0]
    for key in ("date", "seal_rate", "limit_up_count", "open_count",
                "promo_1to2", "promo_2to3", "promo_3to4", "promo_5plus", "max_board"):
        assert key in first

    # max_board 取 exact_boards 中最大 board_num
    assert series[2]["max_board"] == 4
    assert series[0]["max_board"] == 2
    assert series[2]["promo_1to2"] == 0.27


async def test_compute_backtest_skips_failed_day():
    client = BacktestFakeClient(
        date_list=["2026-11-14", "2026-11-13", "2026-11-12"],
        stats_by_date={
            "2026-11-14": _stats(0.66, 32, 16, 0.27, 0.50, 0.50, 0.0, [4]),
            # 2026-11-13 缺失 -> 跳过该天
            "2026-11-12": _stats(0.55, 28, 20, 0.20, 0.33, 0.0, 0.0, [2]),
        },
    )
    result = await compute_backtest(client, days=3)
    assert [s["date"] for s in result["series"]] == ["2026-11-12", "2026-11-14"]


class RouteFakeThs:
    def __init__(self):
        self.calls = 0

    async def get(self, path, **kw):
        self.calls += 1
        if "limit-up-ladder" in path:
            return {"window": {"date_list": ["2026-11-13"]}, "item": []}
        if "limit-up-statistics" in path:
            return _stats(0.63, 37, 21, 0.15, 0.40, 0.50, 0.0, [4])
        return None


def test_backtest_route_caches():
    cache = RedisCache(fakeredis.FakeRedis())
    app = create_app(cache=cache)
    fake = RouteFakeThs()
    app.state.ths = fake
    client = TestClient(app)

    resp = client.get("/api/radar/backtest?days=3")
    assert resp.status_code == 200
    body = resp.json()
    assert body["days"] == 3
    assert len(body["series"]) == 1

    # 第二次命中缓存：把 ths 置空，若仍返回 200 且结果一致说明走了缓存
    app.state.ths = None
    resp2 = client.get("/api/radar/backtest?days=3")
    assert resp2.status_code == 200
    assert resp2.json() == body
