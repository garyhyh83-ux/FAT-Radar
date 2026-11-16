import fakeredis
from fastapi.testclient import TestClient
from app.main import create_app
from app.services.backtest_v2 import compute_backtest_v2, _day_ms
from app.storage.redis_cache import RedisCache

MAIN_CODE = "600001.SH"
NOISE_CODE = "600002.SH"
FLOAT_CAP = {MAIN_CODE: 3e9, NOISE_CODE: 2e10}
DAY_MS = 86_400_000


def _pool_item(code, name, reason, cnt):
    return {
        "thscode": code, "ticker": code.split(".")[0], "name": name,
        "is_st": False, "is_new": False, "last_price": 10.0,
        "price_change_ratio_pct": 10.0, "limit_up_time": "09:30",
        "limit_up_reason": reason, "continue_day_text": f"{cnt}连板",
        "continue_day_cnt": cnt, "seal_money": 1e8, "max_seal_money": 2e8,
        "open_times": 0,
    }


# 主线前排：AI 3 连板 + 市值 30 亿；杂毛首板：白酒首板 + 市值 200 亿。
# 填充项让 top3 = {AI, 机器人, 算力}，从而「白酒」不属主线。
POOL_ITEMS = [
    _pool_item(MAIN_CODE, "主线票", "AI", 3),
    _pool_item("600003.SH", "填充1", "AI", 2),
    _pool_item("600004.SH", "填充2", "机器人", 1),
    _pool_item("600005.SH", "填充3", "算力", 1),
    _pool_item(NOISE_CODE, "杂毛票", "白酒", 1),
]


def _bars(code, start):
    if code == MAIN_CODE:
        # D close=10, D+1 open=10.3, close=10.5
        return [
            {"date_ms": start, "close_price": 10.0},
            {"date_ms": start + DAY_MS, "open_price": 10.3, "close_price": 10.5},
        ]
    # D close=20, D+1 open=19.6, close=19
    return [
        {"date_ms": start, "close_price": 20.0},
        {"date_ms": start + DAY_MS, "open_price": 19.6, "close_price": 19.0},
    ]


class BacktestV2FakeClient:
    def __init__(self, date_list, sample_date):
        self._date_list = date_list
        self._sample_date = sample_date
        self.calls = []

    async def get(self, path, **kw):
        params = kw.get("params") or {}
        self.calls.append((path, params))
        if "limit-up-ladder" in path:
            return {"window": {"date_list": self._date_list}, "item": []}
        if "limit-up-pool" in path:
            if params.get("date_ms") == _day_ms(self._sample_date):
                return {"pagination": {"total": len(POOL_ITEMS)}, "item": POOL_ITEMS}
            return {"pagination": {"total": 0}, "item": []}
        if "historical-batch" in path:
            start = params["start"]
            item = [
                {"thscode": c, "timestamp": start, "item": _bars(c, start)}
                for c in params["thscodes"].split(",")
            ]
            return {"item": item}
        return None


async def test_compute_backtest_v2_groups():
    client = BacktestV2FakeClient(
        date_list=["2026-11-12", "2026-11-11", "2026-11-10"],
        sample_date="2026-11-10",
    )
    result = await compute_backtest_v2(client, FLOAT_CAP, days=3)

    assert result["days"] == 3

    mainline = result["mainline"]
    assert mainline["sample_count"] == 1
    assert abs(mainline["avg_open_return"] - 0.03) < 1e-9
    assert abs(mainline["avg_close_return"] - 0.05) < 1e-9
    assert mainline["gap_down_ratio"] == 0.0
    assert mainline["down_ratio"] == 0.0

    noise = result["noise"]
    assert noise["sample_count"] == 1
    assert abs(noise["avg_open_return"] - (-0.02)) < 1e-9
    assert abs(noise["avg_close_return"] - (-0.05)) < 1e-9
    assert noise["gap_down_ratio"] == 1.0
    assert noise["down_ratio"] == 1.0


async def test_compute_backtest_v2_skips_last_day_without_next():
    # 两天 date_list -> 只有最早一天有次日，仅计算一天
    client = BacktestV2FakeClient(
        date_list=["2026-11-11", "2026-11-10"],
        sample_date="2026-11-10",
    )
    result = await compute_backtest_v2(client, FLOAT_CAP, days=2)
    assert result["mainline"]["sample_count"] == 1
    assert result["noise"]["sample_count"] == 1


def test_backtest_v2_route_caches():
    cache = RedisCache(fakeredis.FakeRedis())
    cache.set_json("float_cap", FLOAT_CAP)
    app = create_app(cache=cache)
    fake = BacktestV2FakeClient(
        date_list=["2026-11-11", "2026-11-10"],
        sample_date="2026-11-10",
    )
    app.state.ths = fake
    client = TestClient(app)

    resp = client.get("/api/radar/backtest-v2?days=2")
    assert resp.status_code == 200
    body = resp.json()
    assert body["mainline"]["sample_count"] == 1
    assert body["noise"]["sample_count"] == 1

    # 第二次命中缓存：把 ths 置空仍返回一致结果
    app.state.ths = None
    resp2 = client.get("/api/radar/backtest-v2?days=2")
    assert resp2.status_code == 200
    assert resp2.json() == body
