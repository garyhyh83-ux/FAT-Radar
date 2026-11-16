import pytest
from app.core.rate_limiter import ThsRateLimiter

@pytest.mark.asyncio
async def test_acquire_allows_within_limit():
    limiter = ThsRateLimiter(rate=100)  # 100 req/s，测试应瞬时通过
    async with limiter.acquire():
        pass

@pytest.mark.asyncio
async def test_acquire_blocks_beyond_limit():
    # rate=2/s：连取 3 次，第 3 次需要等待
    import time
    limiter = ThsRateLimiter(rate=2)
    start = time.monotonic()
    for _ in range(3):
        async with limiter.acquire():
            pass
    elapsed = time.monotonic() - start
    assert elapsed >= 0.5
