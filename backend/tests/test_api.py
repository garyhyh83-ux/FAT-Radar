import fakeredis
from fastapi.testclient import TestClient
from app.main import create_app
from app.storage.redis_cache import RedisCache


def _client_with_redis():
    cache = RedisCache(fakeredis.FakeRedis())
    cache.set_json("stats", {"seal_rate": 0.65, "limit_up_stock_count": 46})
    cache.set_json("main_sectors", [{"name": "机器人", "limit_up_count": 12}])
    app = create_app(cache=cache)
    return TestClient(app)


def test_snapshot_endpoint():
    client = _client_with_redis()
    resp = client.get("/api/radar/snapshot")
    assert resp.status_code == 200
    body = resp.json()
    assert body["stats"]["seal_rate"] == 0.65
    assert body["main_sectors"][0]["name"] == "机器人"
    assert "first_board_signals" in body


def test_health():
    client = _client_with_redis()
    body = client.get("/api/health").json()
    assert body["ok"] is True
