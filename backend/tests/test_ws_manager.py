import pytest
from app.core.ws_manager import ConnectionManager


class FakeWS:
    def __init__(self):
        self.accepted = False
        self.sent = []

    async def accept(self):
        self.accepted = True

    async def send_json(self, msg):
        self.sent.append(msg)


class BrokenWS:
    def __init__(self):
        self.accepted = False

    async def accept(self):
        self.accepted = True

    async def send_json(self, msg):
        raise RuntimeError("boom")


@pytest.mark.asyncio
async def test_broadcast_to_connected():
    mgr = ConnectionManager()
    a, b = FakeWS(), FakeWS()
    await mgr.connect(a)
    await mgr.connect(b)
    await mgr.broadcast({"type": "FLASH_EVENT", "events": []})
    assert a.accepted and b.accepted
    assert a.sent == [{"type": "FLASH_EVENT", "events": []}]
    assert len(b.sent) == 1


@pytest.mark.asyncio
async def test_disconnect_removes():
    mgr = ConnectionManager()
    ws = FakeWS()
    await mgr.connect(ws)
    mgr.disconnect(ws)
    await mgr.broadcast({"x": 1})
    assert ws.sent == []


@pytest.mark.asyncio
async def test_broadcast_isolates_broken_connection():
    mgr = ConnectionManager()
    good = FakeWS()
    bad = BrokenWS()
    await mgr.connect(good)
    await mgr.connect(bad)
    await mgr.broadcast({"m": 1})
    assert good.sent == [{"m": 1}]
    # 异常连接被移除，后续广播只送达健康连接
    assert len(mgr._connections) == 1
    await mgr.broadcast({"m": 2})
    assert good.sent == [{"m": 1}, {"m": 2}]
