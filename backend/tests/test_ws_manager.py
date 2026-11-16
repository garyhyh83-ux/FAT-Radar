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
