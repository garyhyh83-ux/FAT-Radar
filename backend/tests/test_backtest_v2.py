import fakeredis
from fastapi.testclient import TestClient
from app.main import create_app
from app.storage.duckdb_archive import DuckDBArchive
from app.services.backtest_v2 import compute_backtest_v2, compute_backtest_v2_local, _day_ms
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
    def __init__(self, date_list, sample_date, seal_rates=None, sample_dates=None):
        self._date_list = date_list
        self._sample_date = sample_date
        self._seal_rates = seal_rates or {}
        self._sample_dates = sample_dates or [sample_date]
        self.calls = []

    async def get(self, path, **kw):
        params = kw.get("params") or {}
        self.calls.append((path, params))
        if "limit-up-ladder" in path:
            return {"window": {"date_list": self._date_list}, "item": []}
        if "limit-up-statistics" in path:
            seal = self._seal_rates.get(params.get("date"))
            if seal is None:
                return None
            return {"seal_rate": seal}
        if "limit-up-pool" in path:
            if params.get("date_ms") in {_day_ms(d) for d in self._sample_dates}:
                return {"pagination": {"total": len(POOL_ITEMS)}, "item": POOL_ITEMS}
            return {"pagination": {"total": 0}, "item": []}
        if "historical-batch" in path:
            start = params["start"]
            item = [
                {"thscode": c, "timestamp": start, "item": _bars(c, start)}
                for c in params["thscodes"].split(",")
            ]
            return {"item": item}
        if "limit-break-pool" in path:
            return {"pagination": {"total": 0}, "item": []}
        if "ths-index-list-by-stock" in path:
            reason_by_code = {it["thscode"]: it["limit_up_reason"] for it in POOL_ITEMS}
            concept_code = {"AI": "886001.TI", "机器人": "886002.TI", "算力": "886003.TI", "白酒": "886004.TI"}
            item = []
            for c in params["thscode"].split(","):
                reason = reason_by_code.get(c)
                index_list = [{"thscode": concept_code[reason], "name": reason, "type": "cn_concept"}] \
                    if reason and reason in concept_code else []
                item.append({"thscode": c, "index_list": index_list})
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


async def test_compute_backtest_v2_by_seal():
    # 4 个交易日 -> 3 个 (D, D+1) 对：
    #   11-11 -> 11-12 封板率 0.75（强市），池有样本
    #   11-12 -> 11-13 封板率 0.50（弱市），池有样本
    #   11-13 -> 11-14 封板率 0.50（弱市），池空
    client = BacktestV2FakeClient(
        date_list=["2026-11-14", "2026-11-13", "2026-11-12", "2026-11-11"],
        sample_date="2026-11-11",
        seal_rates={
            "2026-11-11": 0.8,
            "2026-11-12": 0.75,
            "2026-11-13": 0.5,
            "2026-11-14": 0.5,
        },
        sample_dates=["2026-11-11", "2026-11-12"],
    )
    result = await compute_backtest_v2(client, FLOAT_CAP, days=4)

    by_seal = result["by_seal"]
    assert len(by_seal) == 2
    strong, weak = by_seal

    assert strong["label"] == "强市"
    assert strong["seal_ge"] == 0.7
    assert strong["days"] == 1
    assert strong["mainline"]["sample_count"] == 1
    assert abs(strong["mainline"]["avg_close_return"] - 0.05) < 1e-9
    assert strong["noise"]["sample_count"] == 1
    assert abs(strong["noise"]["avg_close_return"] - (-0.05)) < 1e-9
    assert strong["noise"]["down_ratio"] == 1.0

    assert weak["label"] == "弱市"
    assert weak["seal_lt"] == 0.7
    assert weak["days"] == 2
    assert weak["mainline"]["sample_count"] == 1
    assert weak["noise"]["sample_count"] == 1
    assert abs(weak["noise"]["avg_close_return"] - (-0.05)) < 1e-9

    # 整体仍统计全部样本，不受分段影响
    assert result["mainline"]["sample_count"] == 2
    assert result["noise"]["sample_count"] == 2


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


def _build_local_archive():
    db = DuckDBArchive(":memory:")
    db.replace_limit_up("2026-11-10", [
        {"date": "2026-11-10", "thscode": MAIN_CODE, "name": "主线票",
         "limit_up_time": "09:30", "reason": "AI", "continue_day_cnt": 3, "seal_money": 1e8},
        {"date": "2026-11-10", "thscode": "600003.SH", "name": "填充1",
         "limit_up_time": "09:31", "reason": "AI", "continue_day_cnt": 2, "seal_money": 1e8},
        {"date": "2026-11-10", "thscode": "600004.SH", "name": "填充2",
         "limit_up_time": "09:32", "reason": "机器人", "continue_day_cnt": 1, "seal_money": 1e8},
        {"date": "2026-11-10", "thscode": "600005.SH", "name": "填充3",
         "limit_up_time": "09:33", "reason": "算力", "continue_day_cnt": 1, "seal_money": 1e8},
        {"date": "2026-11-10", "thscode": NOISE_CODE, "name": "杂毛票",
         "limit_up_time": "09:34", "reason": "白酒", "continue_day_cnt": 1, "seal_money": 1e8},
    ])
    db.upsert_daily_bars([
        {"date": "2026-11-10", "thscode": MAIN_CODE, "open_price": 9.8, "high_price": 10.0, "low_price": 9.7, "close_price": 10.0},
        {"date": "2026-11-11", "thscode": MAIN_CODE, "open_price": 10.3, "high_price": 10.6, "low_price": 10.2, "close_price": 10.5},
        {"date": "2026-11-10", "thscode": NOISE_CODE, "open_price": 19.0, "high_price": 20.0, "low_price": 18.9, "close_price": 20.0},
        {"date": "2026-11-11", "thscode": NOISE_CODE, "open_price": 19.6, "high_price": 19.8, "low_price": 18.9, "close_price": 19.0},
    ])
    # archive_eod 只给 d1 写 daily_stats；前一日 D 仅靠 limit_up_pool 进入交易日历（trading_dates 并集）
    db.upsert_daily_stats({"date": "2026-11-11", "seal_rate": 0.8, "limit_up_count": 5, "open_count": 1})
    # 炸板池 + 个股->概念映射（供本地回测 TSI 口径）
    db.replace_break_pool("2026-11-10", [])
    db.replace_stock_concepts("2026-11-10", [
        (MAIN_CODE, "886001.TI"),    # AI
        ("600003.SH", "886001.TI"),  # AI
        ("600004.SH", "886002.TI"),  # 机器人
        ("600005.SH", "886003.TI"),  # 算力
        (NOISE_CODE, "886004.TI"),   # 白酒
    ])
    return db


def test_compute_backtest_v2_local_groups():
    result = compute_backtest_v2_local(_build_local_archive(), FLOAT_CAP, days=30)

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


def test_compute_backtest_v2_local_by_seal():
    result = compute_backtest_v2_local(_build_local_archive(), FLOAT_CAP, days=30)
    by_seal = result["by_seal"]
    strong = next(s for s in by_seal if s["label"] == "强市")
    assert strong["days"] == 1
    assert strong["mainline"]["sample_count"] == 1
    assert abs(strong["mainline"]["avg_close_return"] - 0.05) < 1e-9
    assert strong["noise"]["down_ratio"] == 1.0


def test_backtest_v2_local_route():
    cache = RedisCache(fakeredis.FakeRedis())
    cache.set_json("float_cap", FLOAT_CAP)
    archive = _build_local_archive()
    app = create_app(cache=cache, archive=archive)
    client = TestClient(app)

    resp = client.get("/api/radar/backtest-v2/local?days=30")
    assert resp.status_code == 200
    body = resp.json()
    assert body["mainline"]["sample_count"] == 1
    assert body["noise"]["sample_count"] == 1


def test_backtest_v2_local_route_503_without_archive():
    cache = RedisCache(fakeredis.FakeRedis())
    app = create_app(cache=cache)  # 未传 archive
    resp = TestClient(app).get("/api/radar/backtest-v2/local?days=30")
    assert resp.status_code == 503
