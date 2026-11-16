import respx
import httpx
import pytest
from app.clients.ths_client import ThsClient, ThsApiError

@pytest.mark.asyncio
async def test_get_unwraps_envelope():
    with respx.mock:
        respx.get("https://fuyao.aicubes.cn/api/test").mock(
            return_value=httpx.Response(200, json={"code": 0, "message": "success", "data": {"ok": 1}})
        )
        client = ThsClient(api_key="k")
        data = await client.get("/api/test")
        assert data == {"ok": 1}

@pytest.mark.asyncio
async def test_get_raises_on_rate_limit():
    with respx.mock:
        respx.get("https://fuyao.aicubes.cn/api/test").mock(
            return_value=httpx.Response(200, json={"code": 4001, "message": "rate limited"})
        )
        client = ThsClient(api_key="k")
        with pytest.raises(ThsApiError) as ei:
            await client.get("/api/test")
        assert ei.value.code == 4001

@pytest.mark.asyncio
async def test_auth_header_present():
    with respx.mock:
        route = respx.get("https://fuyao.aicubes.cn/api/test").mock(
            return_value=httpx.Response(200, json={"code": 0, "data": None})
        )
        client = ThsClient(api_key="secret")
        await client.get("/api/test", params={"a": "1"})
        assert route.called
        assert route.calls[0].request.headers["X-api-key"] == "secret"
        assert route.calls[0].request.url.params["a"] == "1"

@pytest.mark.asyncio
async def test_get_retries_on_http_429_then_recovers():
    with respx.mock:
        respx.get("https://fuyao.aicubes.cn/api/test").mock(
            side_effect=[
                httpx.Response(429),
                httpx.Response(200, json={"code": 0, "data": {"ok": 1}}),
            ]
        )
        client = ThsClient(api_key="k")
        data = await client.get("/api/test")
        assert data == {"ok": 1}


@pytest.mark.asyncio
async def test_get_raises_on_non_json_response():
    with respx.mock:
        respx.get("https://fuyao.aicubes.cn/api/test").mock(
            return_value=httpx.Response(200, text="<html>gateway error</html>")
        )
        client = ThsClient(api_key="k")
        with pytest.raises(ThsApiError) as ei:
            await client.get("/api/test")
        assert ei.value.code == -1
