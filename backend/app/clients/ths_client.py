from __future__ import annotations
import httpx
from tenacity import retry, stop_after_attempt, wait_exponential, retry_if_exception
from app.core.rate_limiter import ThsRateLimiter


class ThsApiError(Exception):
    def __init__(self, code: int, message: str):
        super().__init__(f"THS API error code={code}: {message}")
        self.code = code


def _is_rate_limited(exc: BaseException) -> bool:
    return isinstance(exc, ThsApiError) and exc.code == 4001


class ThsClient:
    def __init__(self, api_key: str, base_url: str = "https://fuyao.aicubes.cn", limiter: ThsRateLimiter | None = None):
        self._key = api_key
        self._base = base_url.rstrip("/")
        self._limiter = limiter or ThsRateLimiter(rate=12)
        self._client = httpx.AsyncClient(timeout=15)

    def set_config(self, api_key: str | None = None, base_url: str | None = None) -> None:
        """运行时更新配置（系统设置保存后热更新）。"""
        if api_key is not None:
            self._key = api_key
        if base_url:
            self._base = base_url.rstrip("/")

    async def close(self) -> None:
        await self._client.aclose()

    @retry(
        retry=retry_if_exception(_is_rate_limited),
        stop=stop_after_attempt(5),
        wait=wait_exponential(multiplier=1, min=1, max=30),
        reraise=True,
    )
    async def get(self, path: str, **kwargs) -> dict | list | None:
        async with self._limiter.acquire():
            resp = await self._client.get(
                f"{self._base}{path}", headers={"X-api-key": self._key}, **kwargs
            )
        if resp.status_code >= 400:
            if resp.status_code == 429:
                raise ThsApiError(4001, "HTTP 429 rate limited")
            resp.raise_for_status()
        try:
            payload = resp.json()
        except Exception:
            raise ThsApiError(-1, f"invalid JSON response status={resp.status_code}")
        code = payload.get("code")
        if code != 0:
            raise ThsApiError(code, payload.get("message", ""))
        return payload.get("data")

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        await self.close()
