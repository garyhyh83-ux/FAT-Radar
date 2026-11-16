import fakeredis
from app.storage.redis_cache import RedisCache


def test_set_get_json_roundtrip():
    r = fakeredis.FakeRedis()
    cache = RedisCache(r)
    cache.set_json("k", {"a": 1})
    assert cache.get_json("k") == {"a": 1}


def test_get_missing_returns_none():
    cache = RedisCache(fakeredis.FakeRedis())
    assert cache.get_json("nope") is None


def test_snapshot_roundtrip():
    cache = RedisCache(fakeredis.FakeRedis())
    cache.set_snapshot("limit_up", {"000001.SZ": {"seal_money": 1e8}})
    assert cache.get_snapshot("limit_up") == {"000001.SZ": {"seal_money": 1e8}}
