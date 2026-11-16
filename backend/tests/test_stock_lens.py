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
