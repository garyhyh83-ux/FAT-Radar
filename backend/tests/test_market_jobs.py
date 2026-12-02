from datetime import datetime, timedelta

import fakeredis
from app.schedulers.market_jobs import MarketJobs, _day_ms, _half_hour_bucket
from app.storage.redis_cache import RedisCache
from app.storage.duckdb_archive import DuckDBArchive
from app.models.schemas import LimitUpPoolItem
from app.core.config import now_cn


class FakeClient:
    def __init__(self, pages):
        self._pages = pages
        self.calls = []

    async def get(self, path, **kw):
        self.calls.append(path)
        if "news/flash/list" in path:
            return {"items": [
                {"id": "n1", "title": "央行开展逆回购", "summary": None,
                 "encoded_url": "https://example.com/n1", "create_time_ms": 1700000000000},
                {"id": "n2", "title": "某公司发布业绩预告", "summary": "预增",
                 "encoded_url": "https://example.com/n2", "create_time_ms": 1700000060000},
            ]}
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


async def test_poll_limit_up_marks_reseal_from_break_pool():
    cache = RedisCache(fakeredis.FakeRedis())
    ws = FakeWS()
    cache.set_snapshot("break_pool", {"000001.SZ": {"thscode": "000001.SZ"}})
    client = FakeClient([_item("000001.SZ", 1e8)])
    jobs = MarketJobs(client=client, cache=cache, ws=ws, cfg=None)
    await jobs.poll_limit_up_pool()

    snap = cache.get_snapshot("limit_up_pool")
    assert snap["000001.SZ"]["resealed"] is True
    assert any(e["event"] == "RE_SEAL" for e in ws.sent[-1]["events"])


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


class PathFakeClient:
    """按精确 path 分发响应的客户端，供 build_full_float_cap 测试使用。"""

    def __init__(self, responses):
        self._responses = responses
        self.calls = []

    async def get(self, path, **kw):
        self.calls.append(path)
        return self._responses.get(path)


class StrategyFakeClient:
    """按 path 子串分发响应的客户端，供 poll_mid_freq 集成测试使用。"""

    def __init__(self, responses):
        self._responses = responses
        self.calls = []

    async def get(self, path, **kw):
        self.calls.append(path)
        for key, resp in self._responses.items():
            if key in path:
                return resp
        return None


def _signal_item(code, name, reason, limit_up_time, cnt=1):
    return {
        "thscode": code, "ticker": code[:6], "name": name, "is_st": False, "is_new": False,
        "last_price": 10.0, "price_change_ratio_pct": 10.0, "limit_up_time": limit_up_time,
        "limit_up_reason": reason, "continue_day_text": "首板", "continue_day_cnt": cnt,
        "seal_money": 1e8, "max_seal_money": 1e8, "open_times": 0,
    }


async def test_poll_mid_freq_computes_strategy_outputs():
    cache = RedisCache(fakeredis.FakeRedis())
    ws = FakeWS()
    # A=「机器人概念」+小市值+早盘09:35；B=「新能源概念」+大市值+晚盘
    cache.set_snapshot("limit_up_pool", {
        "000001.SZ": _signal_item("000001.SZ", "A机器人", "机器人", "09:35"),
        "000002.SZ": _signal_item("000002.SZ", "B新能源", "新能源", "14:00"),
        "000003.SZ": _signal_item("000003.SZ", "C机器人二板", "机器人", "10:00", cnt=2),
    })
    cache.set_json("float_cap", {"000001.SZ": 3e9, "000002.SZ": 8e9, "000003.SZ": 5e9})
    cache.set_json("candidates", ["000001.SZ", "000004.SZ"])
    cache.set_json("candidate_names", {"000001.SZ": "A机器人", "000004.SZ": "D机器人"})

    client = StrategyFakeClient({
        "limit-up-statistics": {
            "seal_rate": 0.65, "open_stock_count": 25, "limit_up_stock_count": 46,
            "page_boards": [],
        },
        "limit-down-pool": {"pagination": {"total": 3}},
        "skyrocket-list": {"item": []},
        "limit-up-ladder": {"item": []},
        "ths-index-list-by-stock": {"item": [
            {"thscode": "000001.SZ", "index_list": [
                {"thscode": "886001.TI", "name": "机器人概念", "type": "cn_concept"}]},
            {"thscode": "000002.SZ", "index_list": [
                {"thscode": "886002.TI", "name": "新能源概念", "type": "cn_concept"}]},
            {"thscode": "000003.SZ", "index_list": [
                {"thscode": "886001.TI", "name": "机器人概念", "type": "cn_concept"}]},
        ]},
        "prices/snapshot": {"item": [
            {"thscode": "886001.TI", "price_change_ratio_pct": 3.21},
            {"thscode": "000004.SZ", "price_change_ratio_pct": -2.5},
        ]},
    })
    jobs = MarketJobs(client=client, cache=cache, ws=ws, cfg=None)
    await jobs.poll_mid_freq()

    main_sectors = cache.get_json("main_sectors")
    assert main_sectors[0]["name"] == "机器人概念"
    assert main_sectors[0]["limit_up_count"] == 2
    assert main_sectors[0]["index_code"] == "886001.TI"
    assert main_sectors[0]["index_pct"] == 3.21
    assert main_sectors[0]["label"] == "主线"

    signals = cache.get_json("first_board_signals")
    by_code = {s["thscode"]: s for s in signals}
    assert by_code["000001.SZ"]["score"] > by_code["000002.SZ"]["score"]
    assert "主线" in by_code["000001.SZ"]["tags"]

    one_to_two = cache.get_json("one_to_two")
    assert "promotion_rate" in one_to_two
    laggards = one_to_two["laggards"]
    lag = next(l for l in laggards if l["thscode"] == "000004.SZ")
    assert lag["name"] == "D机器人"
    assert lag["price_change_ratio_pct"] == -2.5


async def test_build_full_float_cap_populates_and_guards():
    cache = RedisCache(fakeredis.FakeRedis())
    client = PathFakeClient({
        "/api/meta/tickers/list": {
            "item": [{"thscode": "000001.SZ"}, {"thscode": "000002.SZ"}],
        },
        "/api/a-share/auction/snapshot": {
            "item": [
                {"thscode": "000001.SZ", "float_market_cap": 3e9},
                {"thscode": "000002.SZ", "float_market_cap": None},
            ],
        },
    })
    jobs = MarketJobs(client=client, cache=cache, ws=FakeWS(), cfg=None)

    await jobs.build_full_float_cap()

    cap = cache.get_json("float_cap")
    assert cap["000001.SZ"] == 3e9
    assert "000002.SZ" not in cap  # null 市值被跳过
    assert cache.get_json("float_cap_date") is not None

    calls_before = len(client.calls)
    await jobs.build_full_float_cap()
    assert len(client.calls) == calls_before  # 日期守卫生效，不重复请求


async def test_poll_mid_freq_broadcasts_stats_update():
    cache = RedisCache(fakeredis.FakeRedis())
    ws = FakeWS()
    client = StrategyFakeClient({
        "limit-down-pool": {"pagination": {"total": 0}},
        "limit-up-statistics": {
            "seal_rate": 0.5, "open_stock_count": 1, "limit_up_stock_count": 2,
            "page_boards": [],
        },
        "skyrocket-list": {"item": []},
        "limit-up-ladder": {"item": []},
    })
    jobs = MarketJobs(client=client, cache=cache, ws=ws, cfg=None)
    await jobs.poll_mid_freq()

    stats_updates = [m for m in ws.sent if m.get("type") == "STATS_UPDATE"]
    assert stats_updates, "应广播 STATS_UPDATE"
    assert "seal_rate" in stats_updates[-1]["stats"]


async def test_poll_mid_freq_broadcasts_rank_change():
    cache = RedisCache(fakeredis.FakeRedis())
    ws = FakeWS()
    client = StrategyFakeClient({
        "limit-down-pool": {"pagination": {"total": 0}},
        "limit-up-statistics": {
            "seal_rate": 0.5, "open_stock_count": 1, "limit_up_stock_count": 2,
            "page_boards": [],
        },
        "skyrocket-list": {"item": [
            {"thscode": "000001.SZ", "rank_change": 7},
            {"thscode": "000002.SZ", "rank_change": 1},
        ]},
        "limit-up-ladder": {"item": []},
    })
    jobs = MarketJobs(client=client, cache=cache, ws=ws, cfg=None)
    await jobs.poll_mid_freq()

    flashes = [m for m in ws.sent if m.get("type") == "FLASH_EVENT"]
    assert flashes, "应广播 RANK_CHANGE 事件"
    events = flashes[-1]["events"]
    assert len(events) == 1
    assert events[0]["event"] == "RANK_CHANGE"
    assert events[0]["code"] == "000001.SZ"
    assert events[0]["rank_change"] == 7


class DragonTigerFakeClient:
    """按 board_type 参数分发 dragon-tiger-list 响应。"""

    def __init__(self):
        self.calls = []

    async def get(self, path, **kw):
        self.calls.append((path, kw))
        board_type = (kw.get("params") or {}).get("board_type")
        if board_type == "all":
            return {
                "trade_date": "2026-11-20",
                "count": 2,
                "stock_count": 2,
                "stock_items": [
                    {"thscode": "002623.SZ", "name": "亚玛顿", "net_value": 88643119.62},
                    {"thscode": "600715.SH", "name": "文投控股", "net_value": 467777831},
                ],
                "hot_money_items": [],
            }
        if board_type == "hot_money":
            return {"stock_items": [], "hot_money_items": [
                {"name": "深南东路", "buying": 467777831, "rows": [
                    {"thscode": "600715.SH", "name": "文投控股", "net_value": 467777831},
                ]},
            ]}
        return None


async def test_poll_mid_freq_caches_news_flash():
    cache = RedisCache(fakeredis.FakeRedis())
    ws = FakeWS()
    client = FakeClient([_item("000001.SZ", 1e8)])
    jobs = MarketJobs(client=client, cache=cache, ws=ws, cfg=None)
    await jobs.poll_mid_freq()

    flash = cache.get_json("news_flash")
    assert flash, "快讯缓存应为非空"
    assert flash[0]["title"]
    assert flash[0]["url"]
    assert flash[0]["create_time_ms"]
    assert flash[1]["title"] == "某公司发布业绩预告"


async def test_poll_dragon_tiger_caches_data():
    cache = RedisCache(fakeredis.FakeRedis())
    jobs = MarketJobs(client=DragonTigerFakeClient(), cache=cache, ws=FakeWS(), cfg=None)
    await jobs.poll_dragon_tiger()

    data = cache.get_json("dragon_tiger")
    assert data, "龙虎榜缓存应为非空"
    assert data["trade_date"] == "2026-11-20"
    assert data["stock_count"] == 2
    assert len(data["stock_items"]) == 2
    assert data["stock_items"][0]["thscode"] == "002623.SZ"
    assert data["hot_money_items"][0]["name"] == "深南东路"


class ArchiveFakeClient:
    """按 path + date_ms 分发，供 archive_eod 测试。"""
    def __init__(self):
        self.calls = []

    async def get(self, path, **kw):
        params = kw.get("params") or {}
        self.calls.append((path, params))
        if "limit-up-ladder" in path:
            return {"window": {"date_list": ["2026-11-11", "2026-11-10"]}}
        if "limit-up-pool" in path:
            if params.get("date_ms") == _day_ms("2026-11-11"):
                return {"pagination": {"total": 2}, "item": [
                    {"thscode": "600001.SH", "name": "主线票", "limit_up_time": "09:30",
                     "limit_up_reason": "AI", "continue_day_cnt": 2, "seal_money": 1e8},
                    {"thscode": "600002.SH", "name": "杂毛票", "limit_up_time": "09:31",
                     "limit_up_reason": "白酒", "continue_day_cnt": 1, "seal_money": 1e8},
                ]}
            if params.get("date_ms") == _day_ms("2026-11-10"):
                return {"pagination": {"total": 1}, "item": [
                    {"thscode": "600003.SH", "name": "昨板", "limit_up_time": "09:32",
                     "limit_up_reason": "AI", "continue_day_cnt": 1, "seal_money": 1e8},
                ]}
            return {"pagination": {"total": 0}, "item": []}
        if "limit-up-statistics" in path:
            return {"seal_rate": 0.72, "limit_up_stock_count": 2, "open_stock_count": 1}
        if "historical-batch" in path:
            start = params["start"]
            codes = params["thscodes"].split(",")
            return {"item": [
                {"thscode": c, "item": [
                    {"date_ms": start, "open_price": 10.0, "high_price": 10.1,
                     "low_price": 9.9, "close_price": 10.0},
                    {"date_ms": start + 86_400_000, "open_price": 10.2, "high_price": 10.5,
                     "low_price": 10.1, "close_price": 10.4},
                ]} for c in codes
            ]}
        return None


async def test_archive_eod_persists_pool_stats_bars():
    cache = RedisCache(fakeredis.FakeRedis())
    archive = DuckDBArchive(":memory:")
    jobs = MarketJobs(client=ArchiveFakeClient(), cache=cache, ws=FakeWS(),
                      cfg=None, archive=archive)
    await jobs.archive_eod(force=True)

    assert archive.pool_codes("2026-11-11") == ["600001.SH", "600002.SH"]
    assert archive.seal_map()["2026-11-11"] == 0.72
    bars = archive.bars_map(["2026-11-10", "2026-11-11"])
    for c in ("600001.SH", "600002.SH", "600003.SH"):
        assert ("2026-11-11", c) in bars   # 掉出池的 600003 也要有 D+1 日线
        assert ("2026-11-10", c) in bars


async def test_archive_eod_is_idempotent():
    cache = RedisCache(fakeredis.FakeRedis())
    archive = DuckDBArchive(":memory:")
    client = ArchiveFakeClient()
    jobs = MarketJobs(client=client, cache=cache, ws=FakeWS(), cfg=None, archive=archive)
    await jobs.archive_eod(force=True)
    calls = len(client.calls)
    await jobs.archive_eod(force=True)
    # 第二次仅重拉一次 ladder 以获知 d1，has_date 命中后短路，不再请求池/统计/日线
    assert len(client.calls) == calls + 1
    assert client.calls[-1][0] == "/api/a-share/special-data/limit-up-ladder"


class PoolFailingClient(ArchiveFakeClient):
    async def get(self, path, **kw):
        params = kw.get("params") or {}
        if "limit-up-pool" in path and params.get("date_ms") == _day_ms("2026-11-11"):
            return None  # 拉 D1 池失败
        return await super().get(path, **kw)


async def test_archive_eod_aborts_on_pool_fetch_failure():
    cache = RedisCache(fakeredis.FakeRedis())
    archive = DuckDBArchive(":memory:")
    jobs = MarketJobs(client=PoolFailingClient(), cache=cache, ws=FakeWS(),
                      cfg=None, archive=archive)
    await jobs.archive_eod(force=True)
    assert not archive.has_date("2026-11-11")
    assert archive.pool_codes("2026-11-11") == []


def test_half_hour_bucket():
    assert _half_hour_bucket(datetime(2026, 11, 19, 9, 59)) == "09:30"
    assert _half_hour_bucket(datetime(2026, 11, 19, 10, 0)) == "10:00"
    assert _half_hour_bucket(datetime(2026, 11, 19, 10, 29)) == "10:00"
    assert _half_hour_bucket(datetime(2026, 11, 19, 10, 30)) == "10:30"


class PrevDateClient:
    async def get(self, path, **kw):
        if "historical-batch" in path:
            today = now_cn()
            prev = (today - timedelta(days=1)).strftime("%Y-%m-%d")
            prev2 = (today - timedelta(days=2)).strftime("%Y-%m-%d")
            return {"item": [{"thscode": "000001.SH", "item": [
                {"date_ms": _day_ms(prev2), "turnover": 1e12},
                {"date_ms": _day_ms(prev), "turnover": 1.1e12},
            ]}]}
        return None


async def test_resolve_prev_trading_date():
    cache = RedisCache(fakeredis.FakeRedis())
    jobs = MarketJobs(client=PrevDateClient(), cache=cache, ws=FakeWS(), cfg=None)
    today = now_cn()
    prev = (today - timedelta(days=1)).strftime("%Y-%m-%d")
    assert await jobs._resolve_prev_trading_date() == prev


class AuctionSealClient:
    async def get(self, path, **kw):
        params = kw.get("params") or {}
        if "auction/snapshot" in path:
            codes = params["thscodes"].split(",")
            return {"item": [
                {"thscode": c, "name": "x", "auction_price": 10.0,
                 "auction_unmatched": 1000, "auction_pct": 10.0}
                for c in codes
            ]}
        return None


async def test_archive_auction_seal_computes_seal_amount():
    cache = RedisCache(fakeredis.FakeRedis())
    archive = DuckDBArchive(":memory:")
    cache.set_json("auction_candidates", [
        {"thscode": "600001.SH", "name": "x", "continue_day_cnt": 2, "limit_up_reason": "AI"},
        {"thscode": "600002.SH", "name": "y", "continue_day_cnt": 1, "limit_up_reason": "白酒"},
    ])
    jobs = MarketJobs(client=AuctionSealClient(), cache=cache, ws=FakeWS(), cfg=None, archive=archive)
    await jobs.archive_auction_seal(force=True)
    today = now_cn().strftime("%Y-%m-%d")
    m = archive.auction_seal_map(today)
    assert m["600001.SH"]["seal_amount"] == 1_000_000  # 1000手 × 100股 × 10.0
    assert m["600001.SH"]["limit_up_reason"] == "AI"
    assert m["600002.SH"]["continue_day_cnt"] == 1


class CompareAuctionClient:
    """竞价快照（今日封单）+ 指数日线（前日日期）。"""
    async def get(self, path, **kw):
        params = kw.get("params") or {}
        if "auction/snapshot" in path:
            codes = params["thscodes"].split(",")
            return {"item": [
                {"thscode": c, "name": "x", "auction_price": 10.0,
                 "auction_unmatched": 1500, "auction_pct": 10.0, "auction_amount": 15000}
                for c in codes
            ]}
        if "historical-batch" in path:
            today = now_cn()
            prev = (today - timedelta(days=1)).strftime("%Y-%m-%d")
            prev2 = (today - timedelta(days=2)).strftime("%Y-%m-%d")
            return {"item": [{"thscode": "000001.SH", "item": [
                {"date_ms": _day_ms(prev2), "turnover": 1e12},
                {"date_ms": _day_ms(prev), "turnover": 1.1e12},
            ]}]}
        return None


async def test_poll_auction_compares_2plus_board_seal():
    cache = RedisCache(fakeredis.FakeRedis())
    archive = DuckDBArchive(":memory:")
    prev = (now_cn() - timedelta(days=1)).strftime("%Y-%m-%d")
    archive.upsert_auction_seal([
        {"date": prev, "thscode": "600001.SH", "name": "x",
         "seal_amount": 1e8, "auction_pct": 10.0, "continue_day_cnt": 1, "limit_up_reason": "AI"},
    ])
    cache.set_json("auction_candidates", [
        {"thscode": "600001.SH", "name": "x", "continue_day_cnt": 2, "limit_up_reason": "AI"},
        {"thscode": "600002.SH", "name": "y", "continue_day_cnt": 1, "limit_up_reason": "白酒"},
    ])
    jobs = MarketJobs(client=CompareAuctionClient(), cache=cache, ws=FakeWS(), cfg=None, archive=archive)
    await jobs.poll_auction()
    compare = cache.get_json("auction_seal_compare")
    by_code = {c["thscode"]: c for c in compare}
    assert "600001.SH" in by_code       # 2板+
    assert "600002.SH" not in by_code   # 1板不显示
    assert by_code["600001.SH"]["today_seal"] == 1_500_000   # 1500手 × 100股 × 10
    assert by_code["600001.SH"]["yesterday_seal"] == 1e8
    assert by_code["600001.SH"]["diff"] == 1_500_000 - 1e8
    assert by_code["600001.SH"]["limit_up_reason"] == "AI"
    assert by_code["600001.SH"]["auction_pct"] == 10.0
    assert by_code["600001.SH"]["auction_amount"] == 15000
