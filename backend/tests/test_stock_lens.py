import fakeredis
from fastapi.testclient import TestClient
from app.main import create_app
from app.storage.redis_cache import RedisCache


class FakeThs:
    async def get(self, path, **kw):
        if "ths-index-list-by-stock" in path:
            return {"item": [{"thscode": "600519.SH",
                              "index_list": [
                                  {"thscode": "886042.TI", "name": "白酒概念", "type": "cn_concept"},
                                  {"thscode": "886100.TI", "name": "融资融券", "type": "tszs"},
                                  {"thscode": "882001.TI", "name": "贵州", "type": "region"},
                              ]}]}
        if "anomaly-analysis-stock" in path:
            return {"item": [{"thscode": "600519.SH", "stock_name": "贵州茅台",
                              "tag_name": "大涨", "analysis_content": "白酒异动",
                              "keyword_list": ["白酒"]}]}
        if "dragon-tiger-stock-institution" in path:
            return {"org_buy_value": 100000000}
        if "abnormal-monitor-list" in path:
            return {"item": [
                {"thscode": "600519.SH", "name": "贵州茅台",
                 "start_date_ms": 1794412800000, "end_date_ms": 1795536000000,
                 "monitor_type": 1, "monitor_label": "严重异动"},
            ], "pagination": {"page": 1, "size": 30, "total": 1, "has_next": False}}
        if "hot-stock-list" in path:
            return {"item": [
                {"thscode": "600519.SH", "ticker": "600519", "name": "贵州茅台",
                 "rank": 8, "heat": "3309382", "rank_change": -2, "rank_trend": "down"},
            ]}
        return {}


def test_stock_lens_returns_concepts_and_anomaly():
    cache = RedisCache(fakeredis.FakeRedis())
    app = create_app(cache=cache)
    app.state.ths = FakeThs()
    client = TestClient(app)
    resp = client.get("/api/radar/stock/600519.SH")
    assert resp.status_code == 200
    body = resp.json()
    assert body["thscode"] == "600519.SH"
    assert body["concepts"] == [{"thscode": "886042.TI", "name": "白酒概念", "type": "cn_concept"}]
    assert body["anomaly"]["tag_name"] == "大涨"
    assert body["dragon_tiger"]["org_buy_value"] == 100000000


def test_stock_lens_returns_monitor_and_hot_rank():
    cache = RedisCache(fakeredis.FakeRedis())
    app = create_app(cache=cache)
    app.state.ths = FakeThs()
    client = TestClient(app)
    resp = client.get("/api/radar/stock/600519.SH")
    assert resp.status_code == 200
    body = resp.json()
    # 重点监控：命中含监控区间字段（start_date/end_date 已格式化为日期字符串）
    assert body["monitor"] is not None
    assert body["monitor"]["monitor_label"] == "严重异动"
    assert body["monitor"]["start_date"] == "2026-11-12"
    assert body["monitor"]["end_date"] == "2026-11-25"
    # 热股榜排名
    assert body["hot_rank"]["rank"] == 8
    assert body["hot_rank"]["rank_change"] == -2


def test_stock_lens_monitor_and_hot_rank_miss_returns_none():
    cache = RedisCache(fakeredis.FakeRedis())
    app = create_app(cache=cache)
    app.state.ths = FakeThs()
    client = TestClient(app)
    resp = client.get("/api/radar/stock/000001.SZ")
    assert resp.status_code == 200
    body = resp.json()
    assert body["monitor"] is None
    assert body["hot_rank"] is None


def test_stock_lens_caches_second_call():
    cache = RedisCache(fakeredis.FakeRedis())
    app = create_app(cache=cache)
    app.state.ths = FakeThs()
    client = TestClient(app)
    client.get("/api/radar/stock/600519.SH")
    # 第二次命中缓存：把 ths 换成会抛异常的，若仍 200 说明走了缓存
    app.state.ths = None
    resp = client.get("/api/radar/stock/600519.SH")
    assert resp.status_code == 200
    assert resp.json()["thscode"] == "600519.SH"
