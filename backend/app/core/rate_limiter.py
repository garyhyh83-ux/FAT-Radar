from __future__ import annotations
from contextlib import asynccontextmanager
from aiolimiter import AsyncLimiter


class ThsRateLimiter:
    """同花顺 API 全局限流（令牌桶）。"""

    def __init__(self, rate: float):
        self._limiter = AsyncLimiter(max_rate=rate, time_period=1.0)

    @asynccontextmanager
    async def acquire(self):
        await self._limiter.acquire()
        yield
