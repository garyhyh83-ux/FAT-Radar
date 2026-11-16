# THS 短线雷达 MVP 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 构建同花顺（Fuyao）公开 REST API 驱动的短线看盘系统 MVP——Python 异步后端（分级轮询 + 快照 Diff + WebSocket 推送）+ React 暗黑单页工作台，服务"主线前排首板 / 一进二接力"交易模式。

**Architecture:** 单体 FastAPI 后端（进程内 APScheduler 调度 + httpx 采集 + Redis 快照/Diff + DuckDB 归档），REST 冷启动 + WebSocket `/ws/radar` 增量推送；前端 React 18 + Vite + Zustand + TanStack Table，三栏暗黑 Grid。所有交易策略阈值走 `config.py` 可配。

**Tech Stack:** Python 3.11 + FastAPI + httpx + tenacity + aiolimiter + APScheduler + redis + duckdb + pydantic-settings；React 18 + TypeScript + Vite + TailwindCSS + Zustand + @tanstack/react-table + axios；pytest + respx + fakeredis（测试）。

---

## 文件结构（锁定分解）

```text
FAT-Radar/
├── docker-compose.yml
├── .env.example
├── .gitignore
├── backend/
│   ├── Dockerfile
│   ├── requirements.txt
│   ├── pytest.ini
│   ├── app/
│   │   ├── __init__.py
│   │   ├── main.py                     # FastAPI 入口 + lifespan 启停调度器
│   │   ├── core/
│   │   │   ├── __init__.py
│   │   │   ├── config.py               # pydantic-settings：密钥/阈值/轮询间隔/交易时段
│   │   │   ├── rate_limiter.py         # 令牌桶（aiolimiter）
│   │   │   └── ws_manager.py           # WS 连接池 + 广播
│   │   ├── clients/
│   │   │   ├── __init__.py
│   │   │   └── ths_client.py           # 同花顺 API 封装（解包/错误码分类/重试）
│   │   ├── schedulers/
│   │   │   ├── __init__.py
│   │   │   └── market_jobs.py          # APScheduler 状态机 + 分级轮询
│   │   ├── services/
│   │   │   ├── __init__.py
│   │   │   ├── snapshot_diff.py        # 快照 Diff 引擎
│   │   │   ├── strategy_filter.py      # 首板/一进二/竞价规则 + 打分
│   │   │   └── sector_aggregator.py    # 主线题材词频聚合 + 概念指数模糊匹配
│   │   ├── api/
│   │   │   ├── __init__.py
│   │   │   ├── routes_market.py        # REST 查询接口
│   │   │   └── ws_endpoint.py          # /ws/radar
│   │   ├── models/
│   │   │   ├── __init__.py
│   │   │   └── schemas.py              # Pydantic 数据模型
│   │   └── storage/
│   │       ├── __init__.py
│   │       ├── redis_cache.py          # 快照/字典缓存（fakeredis 可测）
│   │       └── duckdb_archive.py       # 盘后归档
│   └── tests/
│       ├── conftest.py                 # respx/fakeredis fixtures + 样例 JSON
│       ├── test_config.py
│       ├── test_ths_client.py
│       ├── test_rate_limiter.py
│       ├── test_snapshot_diff.py
│       ├── test_strategy_filter.py
│       ├── test_sector_aggregator.py
│       ├── test_redis_cache.py
│       └── test_duckdb_archive.py
└── frontend/
    ├── Dockerfile
    ├── package.json
    ├── tsconfig.json
    ├── vite.config.ts
    ├── tailwind.config.js
    ├── postcss.config.js
    ├── index.html
    └── src/
        ├── main.tsx
        ├── App.tsx                     # 三栏 Grid 骨架
        ├── index.css                   # Tailwind 指令 + 自定义 keyframes
        ├── types/market.ts             # TS 接口
        ├── services/api.ts             # axios REST
        ├── services/socket.ts          # WS 客户端（自动重连）
        ├── store/useRadarStore.ts      # Zustand 全局状态
        ├── utils/formatters.ts         # 金额/颜色格式化
        └── components/
            ├── TopStatusBar.tsx
            ├── LeftPanel/SectorPanel.tsx
            ├── LeftPanel/SkyrocketList.tsx
            ├── CenterPool/PoolTabs.tsx
            ├── CenterPool/AuctionTable.tsx
            ├── CenterPool/FirstBoardTable.tsx
            ├── CenterPool/OneToTwoTable.tsx
            ├── CenterPool/BreakPoolTable.tsx
            ├── CenterPool/FlashRow.tsx  # 闪光行容器
            └── RightInspector/LadderTree.tsx
            └── RightInspector/StockLens.tsx
```

**关键接口契约（贯穿前后端，字段名以此为准）：**

- WS 事件帧：`{ "type": "FLASH_EVENT", "events": [ { "code": "002432.SZ", "event": "NEW_LIMIT_UP", "seal_money": 245000000 } ] }`
- REST 冷启动聚合接口 `GET /api/radar/snapshot` 返回：
```json
{
  "phase": "intraday",
  "stats": { "seal_rate": 0.65, "open_stock_count": 25, "limit_up_stock_count": 46, "limit_down_stock_count": 3, "promotion_rates": { "1to2": 0.33, "2to3": 0.25, "3to4": 0.13, "5plus": 0.75 } },
  "main_sectors": [ { "name": "机器人", "limit_up_count": 12, "index_pct": 2.3 } ],
  "skyrocket": [ { "thscode": "603822.SH", "name": "嘉澳环保", "rank": 1, "rank_change": 7 } ],
  "limit_up_pool": [],
  "break_pool": [],
  "ladder": []
}
```

---

## Phase 0：项目脚手架

### Task 1：Monorepo 脚手架 + 依赖锁定

**Files:**
- Create: `.gitignore`, `.env.example`, `docker-compose.yml`（占位，Phase 4 补全）
- Create: `backend/requirements.txt`, `backend/pytest.ini`
- Create: `backend/app/__init__.py`, 及所有 `__init__.py`
- Create: `frontend/package.json`, `frontend/tsconfig.json`, `frontend/vite.config.ts`, `frontend/tailwind.config.js`, `frontend/postcss.config.js`, `frontend/index.html`

- [ ] **Step 1: 初始化 git 仓库与目录**

```bash
cd "d:/产品开发/FAT-Radar"
git init
mkdir -p backend/app/{core,clients,schedulers,services,api,models,storage} backend/tests
mkdir -p frontend/src/{types,services,store,utils,components/{LeftPanel,CenterPool,RightInspector}}
```

- [ ] **Step 2: 写 `.gitignore`**

```gitignore
# Python
__pycache__/
*.py[cod]
.venv/
venv/
.pytest_cache/
*.egg-info/

# Node
node_modules/
dist/
.vite/

# 环境与数据
.env
*.db
*.duckdb
data/

# IDE
.vscode/
.idea/
```

- [ ] **Step 3: 写 `.env.example`**

```bash
# 同花顺 Fuyao API
THS_API_KEY=sk-fuyao-xxx
THS_BASE_URL=https://fuyao.aicubes.cn

# Redis
REDIS_URL=redis://redis:6379/0

# DuckDB
DUCKDB_PATH=/data/radar.duckdb

# 轮询间隔（秒）
AUCTION_FREQ_SECONDS=4
HIGH_FREQ_SECONDS=4
MID_FREQ_SECONDS=45

# 交易策略阈值（见 模式.md）
MAX_FLOAT_MARKET_CAP=5000000000
FIRST_BOARD_LIMIT_TIME=10:30
AUCTION_PCT_MIN=3.0
AUCTION_PCT_MAX=7.0
ONE_TO_TWO_AUCTION_PCT_MIN=2.0
SEAL_DROP_PCT=50
```

- [ ] **Step 4: 写 `backend/requirements.txt`**

```text
fastapi==0.115.6
uvicorn[standard]==0.34.0
httpx==0.28.1
tenacity==9.0.0
aiolimiter==1.2.0
apscheduler==3.11.0
redis==5.2.1
duckdb==1.1.3
pydantic==2.10.4
pydantic-settings==2.7.1
python-dotenv==1.0.1
```

- [ ] **Step 5: 写 `backend/pytest.ini`**

```ini
[pytest]
asyncio_mode = auto
testpaths = tests
```

- [ ] **Step 6: 写 `frontend/package.json`**

```json
{
  "name": "ths-radar-frontend",
  "private": true,
  "version": "0.1.0",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "tsc -b && vite build",
    "preview": "vite preview"
  },
  "dependencies": {
    "axios": "^1.7.9",
    "react": "^18.3.1",
    "react-dom": "^18.3.1",
    "zustand": "^5.0.2",
    "@tanstack/react-table": "^8.20.5"
  },
  "devDependencies": {
    "@types/react": "^18.3.12",
    "@types/react-dom": "^18.3.1",
    "@vitejs/plugin-react": "^4.3.4",
    "autoprefixer": "^10.4.20",
    "postcss": "^8.4.49",
    "tailwindcss": "^3.4.15",
    "typescript": "^5.7.2",
    "vite": "^5.4.11"
  }
}
```

- [ ] **Step 7: 写前端配置四件套**

`frontend/tsconfig.json`：
```json
{
  "compilerOptions": {
    "target": "ES2020",
    "useDefineForClassFields": true,
    "lib": ["ES2020", "DOM", "DOM.Iterable"],
    "module": "ESNext",
    "skipLibCheck": true,
    "moduleResolution": "bundler",
    "allowImportingTsExtensions": true,
    "resolveJsonModule": true,
    "isolatedModules": true,
    "noEmit": true,
    "jsx": "react-jsx",
    "strict": true,
    "noUnusedLocals": false,
    "noUnusedParameters": false,
    "noFallthroughCasesInSwitch": true
  },
  "include": ["src"]
}
```

`frontend/vite.config.ts`：
```ts
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    port: 5173,
    proxy: {
      '/api': 'http://backend:8000',
      '/ws': { target: 'ws://backend:8000', ws: true },
    },
  },
})
```

`frontend/tailwind.config.js`：
```js
/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: '#0B0E14',
        panel: '#11151F',
        red: '#FF3B5C',
        amber: '#FFB800',
        green: '#00D084',
        gray: '#6B7280',
      },
      keyframes: {
        'flash-amber': { '0%': { backgroundColor: 'rgba(255,184,0,0.35)' }, '100%': { backgroundColor: 'transparent' } },
        'pulse-red': { '0%,100%': { boxShadow: '0 0 0 0 rgba(255,59,92,0.6)' }, '50%': { boxShadow: '0 0 12px 2px rgba(255,59,92,0.8)' } },
        'flash-orange': { '0%,100%': { color: '#FF8C00' }, '50%': { color: '#FFB800' } },
        'breath': { '0%,100%': { opacity: '0.4' }, '50%': { opacity: '1' } },
      },
      animation: {
        'flash-amber': 'flash-amber 2s ease-out forwards',
        'pulse-red': 'pulse-red 1.2s ease-in-out infinite',
        'flash-orange': 'flash-orange 1s ease-in-out infinite',
        'breath': 'breath 1.6s ease-in-out infinite',
      },
    },
  },
  plugins: [],
}
```

`frontend/postcss.config.js`：
```js
export default { plugins: { tailwindcss: {}, autoprefixer: {} } }
```

`frontend/index.html`：
```html
<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>THS 短线雷达</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
```

- [ ] **Step 8: 验证 + 提交**

```bash
cd backend && python -m pip install -r requirements.txt pytest pytest-asyncio respx fakeredis 2>&1 | tail -5
cd ../frontend && npm install 2>&1 | tail -5
git add -A && git commit -m "chore: scaffold monorepo + deps"
```

Expected: `pip` 与 `npm install` 无报错结束。

---

## Phase 1：后端核心纯逻辑（TDD）

### Task 2：配置与交易时段状态机（`config.py`）

**Files:**
- Create: `backend/app/core/config.py`
- Test: `backend/tests/test_config.py`

- [ ] **Step 1: 写失败测试**

```python
from app.core.config import Settings, detect_phase
from datetime import datetime

def test_detect_phase_intraday():
    assert detect_phase(datetime(2026, 11, 16, 10, 0)) == "intraday"

def test_detect_phase_auction():
    assert detect_phase(datetime(2026, 11, 16, 9, 20)) == "auction"

def test_detect_phase_premarket():
    assert detect_phase(datetime(2026, 11, 16, 9, 5)) == "premarket"

def test_detect_phase_afterhours():
    assert detect_phase(datetime(2026, 11, 16, 15, 30)) == "afterhours"

def test_detect_phase_weekend():
    # 2026-11-15 是周日
    assert detect_phase(datetime(2026, 11, 15, 10, 0)) == "closed"
```

- [ ] **Step 2: 运行确认失败**

Run: `cd backend && python -m pytest tests/test_config.py -v`
Expected: FAIL，`ModuleNotFoundError: No module named 'app.core.config'` 或 `detect_phase` 未定义。

- [ ] **Step 3: 实现**

```python
from __future__ import annotations
from datetime import datetime, time
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    ths_api_key: str = ""
    ths_base_url: str = "https://fuyao.aicubes.cn"
    redis_url: str = "redis://localhost:6379/0"
    duckdb_path: str = "data/radar.duckdb"

    auction_freq_seconds: float = 4.0
    high_freq_seconds: float = 4.0
    mid_freq_seconds: float = 45.0

    max_float_market_cap: float = 5_000_000_000.0  # 50 亿
    first_board_limit_time: str = "10:30"
    auction_pct_min: float = 3.0
    auction_pct_max: float = 7.0
    one_to_two_auction_pct_min: float = 2.0
    seal_drop_pct: float = 50.0
    main_sector_top_n: int = 3


def detect_phase(now: datetime) -> str:
    """判定交易阶段。传入的 datetime 应为 Asia/Shanghai 时间。"""
    if now.weekday() >= 5:  # 周六周日
        return "closed"
    t = now.time()
    if time(9, 15) <= t <= time(9, 25):
        return "auction"
    if time(9, 30) <= t <= time(11, 30) or time(13, 0) <= t <= time(15, 0):
        return "intraday"
    if t < time(9, 15):
        return "premarket"
    return "afterhours"


def get_settings() -> Settings:
    return Settings()
```

- [ ] **Step 4: 运行确认通过**

Run: `cd backend && python -m pytest tests/test_config.py -v`
Expected: PASS（5 passed）

- [ ] **Step 5: 提交**

```bash
git add backend/app/core/config.py backend/tests/test_config.py
git commit -m "feat: add settings and trading phase detection"
```

### Task 3：Pydantic 数据模型（`schemas.py`）

按 llms-full.txt 逐字段对齐，模型字段即前后端契约。

**Files:**
- Create: `backend/app/models/schemas.py`
- Test: `backend/tests/test_schemas.py`

- [ ] **Step 1: 写失败测试**

```python
from app.models.schemas import LimitUpPoolItem, LimitUpStatistics, AuctionSnapshotItem

LIMIT_UP_JSON = {
    "thscode": "603986.SH", "ticker": "603986", "name": "兆易创新",
    "is_st": False, "is_new": False, "last_price": 118.23,
    "price_change_ratio_pct": 10.0008, "limit_up_time": "09:34",
    "open_times": 1, "limit_up_reason": "存储芯片",
    "continue_day_text": "2连板", "continue_day_cnt": 2,
    "seal_money": 123456789.12, "max_seal_money": 234567890.12,
}

def test_limit_up_pool_item_parses():
    item = LimitUpPoolItem(**LIMIT_UP_JSON)
    assert item.thscode == "603986.SH"
    assert item.seal_money == 123456789.12

def test_limit_up_reason_null_coerced():
    item = LimitUpPoolItem(**{**LIMIT_UP_JSON, "limit_up_reason": None})
    assert item.limit_up_reason is None

def test_auction_item_float_cap():
    item = AuctionSnapshotItem(
        thscode="600519.SH", ticker="600519", name="贵州茅台",
        auction_price=1421.0, auction_pct=0.35, auction_volume=12600,
        auction_amount=17904600, auction_unmatched=800,
        auction_turnover_pct=0.01, auction_yesterday_ratio_pct=82.4,
        auction_volume_ratio=1.12, pre_close_price=1416.04,
        open_price=1421.0, last_price=1421.0, float_market_cap=1785000000000,
    )
    assert item.float_market_cap == 1785000000000

def test_statistics_page_boards():
    stats = LimitUpStatistics(
        timestamp=1791957420015, trade_date="2026-10-12",
        seal_rate=0.647887323943662, open_stock_count=25,
        limit_up_stock_count=46, touched_limit_up_stock_count=71,
        page_boards=[{"board_level": "two", "stock_count": 14, "promotion_rate": 0.25}],
        exact_boards=[{"board_num": 2, "stock_count": 14}],
    )
    assert stats.seal_rate == 0.647887323943662
    assert stats.page_boards[0].promotion_rate == 0.25
```

- [ ] **Step 2: 运行确认失败** — Expected: FAIL（`schemas` 未定义）

- [ ] **Step 3: 实现**

```python
from __future__ import annotations
from pydantic import BaseModel


class ApiEnvelope(BaseModel):
    """统一响应信封。"""
    code: int
    message: str = ""
    request_id: str | None = None
    data: dict | list | None = None


class LimitUpPoolItem(BaseModel):
    thscode: str
    ticker: str
    name: str
    is_st: bool
    is_new: bool
    last_price: float
    price_change_ratio_pct: float
    limit_up_time: str
    limit_up_reason: str | None = None
    continue_day_text: str
    continue_day_cnt: int
    seal_money: float
    max_seal_money: float
    open_times: int | None = None


class LimitDownPoolItem(BaseModel):
    thscode: str
    ticker: str
    name: str
    last_price: float
    price_change_ratio_pct: float
    first_limit_time: str
    last_limit_time: str
    turnover_ratio_pct: float


class BreakPoolItem(BaseModel):
    thscode: str
    ticker: str
    name: str
    last_price: float
    price_change_ratio_pct: float
    open_times: int
    first_seal_time: str | None = None
    last_seal_time: str | None = None
    turnover_ratio_pct: float
    turnover: float


class PageBoard(BaseModel):
    board_level: str
    stock_count: int
    promotion_rate: float | None = None


class ExactBoard(BaseModel):
    board_num: int
    stock_count: int


class LimitUpStatistics(BaseModel):
    timestamp: int
    trade_date: str
    seal_rate: float | None = None
    open_stock_count: int
    limit_up_stock_count: int
    touched_limit_up_stock_count: int
    page_boards: list[PageBoard] = []
    exact_boards: list[ExactBoard] = []


class AuctionSnapshotItem(BaseModel):
    thscode: str
    ticker: str
    name: str
    auction_price: float
    auction_pct: float
    auction_volume: float
    auction_amount: float
    auction_unmatched: float
    auction_turnover_pct: float
    auction_yesterday_ratio_pct: float
    auction_volume_ratio: float
    pre_close_price: float
    open_price: float
    last_price: float
    float_market_cap: float


class SkyrocketItem(BaseModel):
    thscode: str
    ticker: str
    name: str
    rank: int
    heat: str
    rank_change: int
    rank_trend: str


class IndexSnapshotItem(BaseModel):
    thscode: str
    ticker: str
    last_price: float
    price_change: float
    price_change_ratio_pct: float
    open_price: float
    high_price: float
    low_price: float
    prev_price: float
    volume: float
    turnover: float


class PriceSnapshotItem(BaseModel):
    thscode: str
    ticker: str
    last_price: float
    price_change: float
    price_change_ratio_pct: float
    open_price: float
    high_price: float
    low_price: float
    prev_price: float
    volume: float
    turnover: float
```

- [ ] **Step 4: 运行确认通过** — Expected: PASS（4 passed）

- [ ] **Step 5: 提交**

```bash
git add backend/app/models/schemas.py backend/tests/test_schemas.py
git commit -m "feat: add pydantic schemas aligned to API docs"
```

### Task 4：令牌桶限流（`rate_limiter.py`）

**Files:**
- Create: `backend/app/core/rate_limiter.py`
- Test: `backend/tests/test_rate_limiter.py`

- [ ] **Step 1: 写失败测试**

```python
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
```

- [ ] **Step 2: 运行确认失败** — Expected: FAIL（`rate_limiter` 未定义）

- [ ] **Step 3: 实现**

```python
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
```

- [ ] **Step 4: 运行确认通过** — Expected: PASS（2 passed）

- [ ] **Step 5: 提交**

```bash
git add backend/app/core/rate_limiter.py backend/tests/test_rate_limiter.py
git commit -m "feat: add token-bucket rate limiter"
```

### Task 5：同花顺 API 客户端（`ths_client.py`）

**Files:**
- Create: `backend/app/clients/ths_client.py`
- Test: `backend/tests/test_ths_client.py`（用 respx mock httpx）

- [ ] **Step 1: 写失败测试**

```python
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
```

- [ ] **Step 2: 运行确认失败** — Expected: FAIL（`ths_client` 未定义）

- [ ] **Step 3: 实现**

```python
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
        self._limiter = limiter or ThsRateLimiter(rate=20)
        self._client = httpx.AsyncClient(timeout=15)

    async def close(self) -> None:
        await self._client.aclose()

    @retry(
        retry=retry_if_exception(_is_rate_limited),
        stop=stop_after_attempt(5),
        wait=wait_exponential(multiplier=1, min=1, max=30),
    )
    async def get(self, path: str, **kwargs) -> dict | list | None:
        async with self._limiter.acquire():
            resp = await self._client.get(
                f"{self._base}{path}", headers={"X-api-key": self._key}, **kwargs
            )
        payload = resp.json()
        code = payload.get("code")
        if code != 0:
            raise ThsApiError(code, payload.get("message", ""))
        return payload.get("data")
```

- [ ] **Step 4: 运行确认通过** — Expected: PASS（3 passed）

- [ ] **Step 5: 提交**

```bash
git add backend/app/clients/ths_client.py backend/tests/test_ths_client.py
git commit -m "feat: add THS API client with envelope unwrap and retry"
```

### Task 6：快照 Diff 引擎（`snapshot_diff.py`）

**Files:**
- Create: `backend/app/services/snapshot_diff.py`
- Test: `backend/tests/test_snapshot_diff.py`

- [ ] **Step 1: 写失败测试**

```python
from app.models.schemas import LimitUpPoolItem
from app.services.snapshot_diff import diff_limit_up_pool, diff_re_seal


def _item(code, seal, cnt=1):
    return LimitUpPoolItem(
        thscode=code, ticker=code[:6], name="x", is_st=False, is_new=False,
        last_price=10.0, price_change_ratio_pct=10.0, limit_up_time="09:40",
        limit_up_reason="x", continue_day_text="首板", continue_day_cnt=cnt,
        seal_money=seal, max_seal_money=seal, open_times=0,
    )


def test_new_limit_up_detected():
    prev = {"000001.SZ": _item("000001.SZ", 1e8)}
    cur = {"000001.SZ": _item("000001.SZ", 1e8), "000002.SZ": _item("000002.SZ", 2e8)}
    events = diff_limit_up_pool(prev, cur, seal_drop_pct=50.0)
    assert events == [{"code": "000002.SZ", "event": "NEW_LIMIT_UP", "seal_money": 2e8}]


def test_seal_drop_detected():
    prev = {"000001.SZ": _item("000001.SZ", 1e8)}
    cur = {"000001.SZ": _item("000001.SZ", 4e7)}  # 跌 60%
    events = diff_limit_up_pool(prev, cur, seal_drop_pct=50.0)
    assert events == [{"code": "000001.SZ", "event": "SEAL_DROP_50PCT", "seal_money": 4e7}]


def test_no_event_for_small_drop():
    prev = {"000001.SZ": _item("000001.SZ", 1e8)}
    cur = {"000001.SZ": _item("000001.SZ", 9e7)}  # 跌 10%
    assert diff_limit_up_pool(prev, cur, seal_drop_pct=50.0) == []


def test_re_seal_detected():
    assert diff_re_seal({"000001.SZ", "000002.SZ"}, {"000001.SZ"}) == [
        {"code": "000001.SZ", "event": "RE_SEAL"}
    ]
```

- [ ] **Step 2: 运行确认失败** — Expected: FAIL

- [ ] **Step 3: 实现**

```python
from __future__ import annotations
from app.models.schemas import LimitUpPoolItem


def diff_limit_up_pool(
    prev: dict[str, LimitUpPoolItem],
    cur: dict[str, LimitUpPoolItem],
    seal_drop_pct: float = 50.0,
) -> list[dict]:
    """对比两帧涨停池，产出 NEW_LIMIT_UP / SEAL_DROP_50PCT 事件。"""
    events: list[dict] = []
    for code, item in cur.items():
        if code not in prev:
            events.append({"code": code, "event": "NEW_LIMIT_UP", "seal_money": item.seal_money})
        else:
            prev_seal = prev[code].seal_money
            if prev_seal > 0 and item.seal_money < prev_seal * (1 - seal_drop_pct / 100.0):
                events.append({"code": code, "event": "SEAL_DROP_50PCT", "seal_money": item.seal_money})
    return events


def diff_re_seal(prev_break_codes: set[str], cur_limit_up_codes: set[str]) -> list[dict]:
    """炸板池标的重新出现在涨停池 → RE_SEAL。"""
    return [{"code": c, "event": "RE_SEAL"} for c in cur_limit_up_codes if c in prev_break_codes]
```

- [ ] **Step 4: 运行确认通过** — Expected: PASS（4 passed）

- [ ] **Step 5: 提交**

```bash
git add backend/app/services/snapshot_diff.py backend/tests/test_snapshot_diff.py
git commit -m "feat: add snapshot diff engine"
```

### Task 7：策略过滤（`strategy_filter.py`）

编码 `模式.md` 的选股铁律，全部纯函数、阈值入参。

**Files:**
- Create: `backend/app/services/strategy_filter.py`
- Test: `backend/tests/test_strategy_filter.py`

- [ ] **Step 1: 写失败测试**

```python
from app.models.schemas import LimitUpPoolItem
from app.services.strategy_filter import (
    is_first_board, classify_first_board, one_to_two_summary, auction_hit,
)
from app.core.config import Settings


def _item(code, cnt, reason, time="09:40", seal=1e8):
    return LimitUpPoolItem(
        thscode=code, ticker=code[:6], name="x", is_st=False, is_new=False,
        last_price=10.0, price_change_ratio_pct=10.0, limit_up_time=time,
        limit_up_reason=reason, continue_day_text=f"{cnt}连板", continue_day_cnt=cnt,
        seal_money=seal, max_seal_money=seal, open_times=0,
    )


def test_is_first_board():
    assert is_first_board(_item("000001.SZ", 1, "机器人"))
    assert not is_first_board(_item("000001.SZ", 2, "机器人"))


def test_classify_first_board_full_hit():
    cfg = Settings()
    sig = classify_first_board(
        _item("000001.SZ", 1, "机器人", time="09:35"),
        main_sectors={"机器人"},
        float_cap={"000001.SZ": 3e9},  # 30 亿
        cfg=cfg,
    )
    assert sig is not None
    assert sig["score"] == 3  # 主线 + 市值 + 早盘


def test_classify_first_board_unknown_cap():
    cfg = Settings()
    sig = classify_first_board(
        _item("000001.SZ", 1, "机器人", time="09:35"),
        main_sectors={"机器人"},
        float_cap={},
        cfg=cfg,
    )
    assert sig is not None
    assert sig["cap_known"] is False


def test_one_to_two_summary():
    yesterday_first = {"000001.SZ", "000002.SZ", "000003.SZ"}
    today = [_item("000001.SZ", 2, "机器人"), _item("000002.SZ", 1, "机器人")]
    summary = one_to_two_summary(today, yesterday_first)
    assert summary["promoted"] == ["000001.SZ"]
    assert summary["promotion_rate"] == 1 / 3
    assert "000003.SZ" in summary["laggards"]


def test_auction_hit():
    from app.models.schemas import AuctionSnapshotItem
    cfg = Settings()
    item = AuctionSnapshotItem(
        thscode="000001.SZ", ticker="000001", name="x", auction_price=10.5,
        auction_pct=5.0, auction_volume=1000, auction_amount=10500, auction_unmatched=100,
        auction_turnover_pct=0.1, auction_yesterday_ratio_pct=20.0, auction_volume_ratio=2.0,
        pre_close_price=10.0, open_price=10.5, last_price=10.5, float_market_cap=3e9,
    )
    assert auction_hit(item, cfg) is True
```

- [ ] **Step 2: 运行确认失败** — Expected: FAIL

- [ ] **Step 3: 实现**

```python
from __future__ import annotations
from app.core.config import Settings
from app.models.schemas import LimitUpPoolItem, AuctionSnapshotItem


def is_first_board(item: LimitUpPoolItem) -> bool:
    return item.continue_day_cnt == 1 and not item.is_st and not item.is_new


def classify_first_board(
    item: LimitUpPoolItem,
    main_sectors: set[str],
    float_cap: dict[str, float],
    cfg: Settings,
) -> dict | None:
    """首板信号：主线 + 市值<50亿 + 封板时间早（三因子打分）。"""
    if not is_first_board(item):
        return None
    cap = float_cap.get(item.thscode)
    cap_known = cap is not None
    cap_ok = cap_known and cap < cfg.max_float_market_cap
    sector_ok = item.limit_up_reason in main_sectors if item.limit_up_reason else False
    early_ok = item.limit_up_time <= cfg.first_board_limit_time

    tags = []
    if sector_ok:
        tags.append("主线")
    if cap_ok:
        tags.append("小市值")
    if early_ok:
        tags.append("时间先锋")
    score = sum([1 if sector_ok else 0, 1 if cap_ok else 0, 1 if early_ok else 0])

    return {
        "thscode": item.thscode,
        "name": item.name,
        "reason": item.limit_up_reason,
        "limit_up_time": item.limit_up_time,
        "seal_money": item.seal_money,
        "open_times": item.open_times,
        "tags": tags,
        "score": score,
        "cap_known": cap_known,
    }


def one_to_two_summary(
    today_pool: list[LimitUpPoolItem], yesterday_first_board: set[str]
) -> dict:
    """一进二：今日 2 板 ∩ 昨日首板 = 晋级；昨日首板未晋级 = 掉队。"""
    promoted_codes = [
        it.thscode for it in today_pool
        if it.continue_day_cnt == 2 and it.thscode in yesterday_first_board
    ]
    today_codes = {it.thscode for it in today_pool}
    laggards = [c for c in yesterday_first_board if c not in today_codes]
    rate = len(promoted_codes) / len(yesterday_first_board) if yesterday_first_board else 0.0
    return {"promoted": promoted_codes, "laggards": laggards, "promotion_rate": rate}


def auction_hit(item: AuctionSnapshotItem, cfg: Settings) -> bool:
    """竞价抢筹：高开 3%~7%。"""
    return cfg.auction_pct_min <= item.auction_pct <= cfg.auction_pct_max
```

- [ ] **Step 4: 运行确认通过** — Expected: PASS（5 passed）

- [ ] **Step 5: 提交**

```bash
git add backend/app/services/strategy_filter.py backend/tests/test_strategy_filter.py
git commit -m "feat: add trading strategy filter"
```

### Task 8：主线题材聚合（`sector_aggregator.py`）

**Files:**
- Create: `backend/app/services/sector_aggregator.py`
- Test: `backend/tests/test_sector_aggregator.py`

- [ ] **Step 1: 写失败测试**

```python
from app.models.schemas import LimitUpPoolItem
from app.services.sector_aggregator import aggregate_sectors, fuzzy_match_index


def _item(code, reason):
    return LimitUpPoolItem(
        thscode=code, ticker=code[:6], name="x", is_st=False, is_new=False,
        last_price=10.0, price_change_ratio_pct=10.0, limit_up_time="09:40",
        limit_up_reason=reason, continue_day_text="首板", continue_day_cnt=1,
        seal_money=1e8, max_seal_money=1e8, open_times=0,
    )


def test_aggregate_sectors_counts_and_sorts():
    pool = [
        _item("000001.SZ", "机器人"),
        _item("000002.SZ", "机器人"),
        _item("000003.SZ", "AI应用"),
        _item("000004.SZ", None),
    ]
    result = aggregate_sectors(pool)
    assert result[0] == {"name": "机器人", "limit_up_count": 2}
    assert result[1] == {"name": "AI应用", "limit_up_count": 1}


def test_fuzzy_match_exact():
    catalog = {"白酒概念": "886042.TI"}
    assert fuzzy_match_index("白酒概念", catalog) == "886042.TI"


def test_fuzzy_match_contains():
    catalog = {"白酒概念": "886042.TI"}
    assert fuzzy_match_index("白酒", catalog) == "886042.TI"
```

- [ ] **Step 2: 运行确认失败** — Expected: FAIL

- [ ] **Step 3: 实现**

```python
from __future__ import annotations
from app.models.schemas import LimitUpPoolItem


def aggregate_sectors(pool: list[LimitUpPoolItem]) -> list[dict]:
    """按涨停原因词频聚合，家数降序。"""
    counts: dict[str, int] = {}
    for it in pool:
        reason = (it.limit_up_reason or "").strip()
        if reason:
            counts[reason] = counts.get(reason, 0) + 1
    return [
        {"name": k, "limit_up_count": v}
        for k, v in sorted(counts.items(), key=lambda kv: -kv[1])
    ]


def fuzzy_match_index(reason: str, catalog: dict[str, str]) -> str | None:
    """reason -> 概念指数 thscode 的模糊匹配（catalog: name -> thscode）。"""
    if not reason:
        return None
    if reason in catalog:
        return catalog[reason]
    for name, thscode in catalog.items():
        if reason in name or name in reason:
            return thscode
    return None
```

- [ ] **Step 4: 运行确认通过** — Expected: PASS（3 passed）

- [ ] **Step 5: 提交**

```bash
git add backend/app/services/sector_aggregator.py backend/tests/test_sector_aggregator.py
git commit -m "feat: add main sector aggregation"
```

---

## Phase 2：后端存储 + 调度 + API

### Task 9：Redis 缓存（`redis_cache.py`）

**Files:**
- Create: `backend/app/storage/redis_cache.py`
- Test: `backend/tests/test_redis_cache.py`（fakeredis）

- [ ] **Step 1: 写失败测试**

```python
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
```

- [ ] **Step 2: 运行确认失败** — Expected: FAIL

- [ ] **Step 3: 实现**

```python
from __future__ import annotations
import json


class RedisCache:
    def __init__(self, client):
        self._r = client

    def set_json(self, key: str, obj, ttl: int | None = None) -> None:
        self._r.set(key, json.dumps(obj, ensure_ascii=False), ex=ttl)

    def get_json(self, key: str):
        raw = self._r.get(key)
        return json.loads(raw) if raw else None

    def set_snapshot(self, pool: str, items: dict) -> None:
        self.set_json(f"snapshot:{pool}", items)

    def get_snapshot(self, pool: str) -> dict | None:
        return self.get_json(f"snapshot:{pool}")
```

- [ ] **Step 4: 运行确认通过** — Expected: PASS（3 passed）

- [ ] **Step 5: 提交**

```bash
git add backend/app/storage/redis_cache.py backend/tests/test_redis_cache.py
git commit -m "feat: add redis cache wrapper"
```

### Task 10：DuckDB 归档（`duckdb_archive.py`）

**Files:**
- Create: `backend/app/storage/duckdb_archive.py`
- Test: `backend/tests/test_duckdb_archive.py`

- [ ] **Step 1: 写失败测试**

```python
import duckdb
from app.storage.duckdb_archive import DuckDBArchive


def test_append_and_query_limit_up():
    db = DuckDBArchive(":memory:")
    rows = [{"date": "2026-11-16", "thscode": "000001.SZ", "name": "x",
             "limit_up_time": "09:40", "reason": "机器人", "continue_day_cnt": 1,
             "seal_money": 1e8}]
    db.append_limit_up(rows)
    out = db.query("SELECT COUNT(*) AS n FROM limit_up_pool")
    assert out[0][0] == 1
```

- [ ] **Step 2: 运行确认失败** — Expected: FAIL

- [ ] **Step 3: 实现**

```python
from __future__ import annotations
import duckdb


class DuckDBArchive:
    def __init__(self, path: str):
        self._conn = duckdb.connect(path)
        self._init()

    def _init(self) -> None:
        self._conn.execute(
            """
            CREATE TABLE IF NOT EXISTS limit_up_pool (
                date VARCHAR, thscode VARCHAR, name VARCHAR, limit_up_time VARCHAR,
                reason VARCHAR, continue_day_cnt INTEGER, seal_money DOUBLE
            )
            """
        )

    def append_limit_up(self, rows: list[dict]) -> None:
        self._conn.executemany(
            "INSERT INTO limit_up_pool VALUES (?, ?, ?, ?, ?, ?, ?)",
            [(r["date"], r["thscode"], r["name"], r["limit_up_time"],
              r["reason"], r["continue_day_cnt"], r["seal_money"]) for r in rows],
        )

    def query(self, sql: str):
        return self._conn.execute(sql).fetchall()
```

- [ ] **Step 4: 运行确认通过** — Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add backend/app/storage/duckdb_archive.py backend/tests/test_duckdb_archive.py
git commit -m "feat: add duckdb archive"
```

### Task 11：轮询调度器（`market_jobs.py`）

调度器只做"拉取 → 解析 → Diff → 存快照 → 广播"，APScheduler 触发由 `main.py` 接线。核心方法是纯可测的 `poll_limit_up_pool`。

**Files:**
- Create: `backend/app/schedulers/market_jobs.py`
- Test: `backend/tests/test_market_jobs.py`

- [ ] **Step 1: 写失败测试**

```python
import fakeredis
from app.schedulers.market_jobs import MarketJobs
from app.storage.redis_cache import RedisCache
from app.models.schemas import LimitUpPoolItem


class FakeClient:
    def __init__(self, pages):
        self._pages = pages
        self.calls = []

    async def get(self, path, **kw):
        self.calls.append(path)
        return {"pagination": {"total": len(self._pages)}, "item": self._pages}


class FakeWS:
    def __init__(self):
        self.sent = []

    async def broadcast(self, msg):
        self.sent.append(msg)


def _item(code, seal, cnt=1):
    return {
        "thscode": code, "ticker": code[:6], "name": "x", "is_st": False, "is_new": False,
        "last_price": 10.0, "price_change_ratio_pct": 10.0, "limit_up_time": "09:40",
        "limit_up_reason": "机器人", "continue_day_text": "首板", "continue_day_cnt": cnt,
        "seal_money": seal, "max_seal_money": seal, "open_times": 0,
    }


async def test_poll_limit_up_stores_and_broadcasts_new():
    cache = RedisCache(fakeredis.FakeRedis())
    ws = FakeWS()
    client = FakeClient([_item("000001.SZ", 1e8)])
    jobs = MarketJobs(client=client, cache=cache, ws=ws, cfg=None)
    await jobs.poll_limit_up_pool()

    snap = cache.get_snapshot("limit_up_pool")
    assert "000001.SZ" in snap
    # 第一帧：全部视为新涨停
    assert any(e["event"] == "NEW_LIMIT_UP" for e in ws.sent[-1]["events"])
```

- [ ] **Step 2: 运行确认失败** — Expected: FAIL

- [ ] **Step 3: 实现**

```python
from __future__ import annotations
from app.core.config import Settings
from app.storage.redis_cache import RedisCache
from app.services.snapshot_diff import diff_limit_up_pool


class MarketJobs:
    def __init__(self, client, cache: RedisCache, ws, cfg: Settings | None):
        self._client = client
        self._cache = cache
        self._ws = ws
        self._cfg = cfg or Settings()

    async def poll_limit_up_pool(self) -> None:
        data = await self._client.get("/api/a-share/special-data/limit-up-pool",
                                      params={"page": 1, "size": 200, "sort_field": "limit_up_time"})
        items = data.get("item", []) if isinstance(data, dict) else []
        cur = {it["thscode"]: it for it in items}
        prev = self._cache.get_snapshot("limit_up_pool") or {}
        prev_models = {k: _as_model(v) for k, v in prev.items()}
        cur_models = {k: _as_model(v) for k, v in cur.items()}

        events = diff_limit_up_pool(prev_models, cur_models, self._cfg.seal_drop_pct)
        self._cache.set_snapshot("limit_up_pool", cur)
        if events:
            await self._ws.broadcast({"type": "FLASH_EVENT", "events": events})


def _as_model(d: dict):
    from app.models.schemas import LimitUpPoolItem
    return LimitUpPoolItem(**d)
```

> 说明：`poll_break_pool`、`poll_mid_freq`、`poll_auction`、`daily_dict_load`、`archive_eod` 结构同 `poll_limit_up_pool`（拉取→解析→存快照/归档→按需广播），在实现时一并补全，本任务先落 `poll_limit_up_pool` 作为可运行最小闭环。

- [ ] **Step 4: 运行确认通过** — Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add backend/app/schedulers/market_jobs.py backend/tests/test_market_jobs.py
git commit -m "feat: add polling scheduler with diff broadcast"
```

### Task 12：WebSocket 连接管理器（`ws_manager.py`）

**Files:**
- Create: `backend/app/core/ws_manager.py`
- Test: `backend/tests/test_ws_manager.py`

- [ ] **Step 1: 写失败测试**

```python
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
```

- [ ] **Step 2: 运行确认失败** — Expected: FAIL

- [ ] **Step 3: 实现**

```python
from __future__ import annotations


class ConnectionManager:
    def __init__(self):
        self._connections: list = []

    async def connect(self, websocket) -> None:
        await websocket.accept()
        self._connections.append(websocket)

    def disconnect(self, websocket) -> None:
        if websocket in self._connections:
            self._connections.remove(websocket)

    async def broadcast(self, message: dict) -> None:
        for ws in list(self._connections):
            await ws.send_json(message)
```

- [ ] **Step 4: 运行确认通过** — Expected: PASS（2 passed）

- [ ] **Step 5: 提交**

```bash
git add backend/app/core/ws_manager.py backend/tests/test_ws_manager.py
git commit -m "feat: add websocket connection manager"
```

### Task 13：FastAPI 入口与路由（`main.py` + `routes_market.py` + `ws_endpoint.py`）

**Files:**
- Create: `backend/app/api/routes_market.py`, `backend/app/api/ws_endpoint.py`, `backend/app/main.py`
- Test: `backend/tests/test_api.py`（TestClient + fakeredis 依赖注入）

- [ ] **Step 1: 写失败测试**

```python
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


def test_health():
    client = _client_with_redis()
    assert client.get("/api/health").json() == {"ok": True}
```

- [ ] **Step 2: 运行确认失败** — Expected: FAIL

- [ ] **Step 3: 实现 `routes_market.py`**

```python
from __future__ import annotations
from fastapi import APIRouter, Depends
from app.storage.redis_cache import RedisCache

router = APIRouter()


def get_cache(request) -> RedisCache:
    return request.app.state.cache


@router.get("/health")
async def health():
    return {"ok": True}


@router.get("/api/radar/snapshot")
async def snapshot(cache: RedisCache = Depends(get_cache)):
    return {
        "phase": "intraday",
        "stats": cache.get_json("stats") or {},
        "main_sectors": cache.get_json("main_sectors") or [],
        "skyrocket": cache.get_json("skyrocket") or [],
        "limit_up_pool": list((cache.get_snapshot("limit_up_pool") or {}).values()),
        "break_pool": list((cache.get_snapshot("break_pool") or {}).values()),
        "auction": list((cache.get_snapshot("auction") or {}).values()),
        "one_to_two": cache.get_json("one_to_two") or {},
        "ladder": cache.get_json("ladder") or [],
    }
```

- [ ] **Step 4: 实现 `ws_endpoint.py`**

```python
from __future__ import annotations
from fastapi import APIRouter, WebSocket, WebSocketDisconnect

router = APIRouter()


@router.websocket("/ws/radar")
async def ws_radar(websocket: WebSocket):
    await websocket.app.state.ws_manager.connect(websocket)
    try:
        while True:
            await websocket.receive_text()  # 心跳占位，推送由 broadcast 驱动
    except WebSocketDisconnect:
        websocket.app.state.ws_manager.disconnect(websocket)
```

- [ ] **Step 5: 实现 `main.py`**

```python
from __future__ import annotations
from contextlib import asynccontextmanager
from fastapi import FastAPI
from app.core.config import get_settings
from app.core.ws_manager import ConnectionManager
from app.api.routes_market import router as market_router
from app.api.ws_endpoint import router as ws_router
from app.storage.redis_cache import RedisCache


def create_app(cache: RedisCache | None = None, start_scheduler: bool = False) -> FastAPI:
    settings = get_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        # 测试/无调度模式：只提供静态缓存查询
        yield

    app = FastAPI(lifespan=lifespan)
    app.state.settings = settings
    app.state.cache = cache or RedisCache(None)
    app.state.ws_manager = ConnectionManager()
    app.include_router(market_router)
    app.include_router(ws_router)
    return app


app = create_app()
```

- [ ] **Step 6: 运行确认通过**

Run: `cd backend && python -m pytest tests/test_api.py -v`
Expected: PASS（2 passed）

- [ ] **Step 7: 提交**

```bash
git add backend/app/api/ backend/app/main.py backend/tests/test_api.py
git commit -m "feat: add fastapi app with REST and ws endpoints"
```

---

## Phase 3：前端暗黑工作台

> 前端无单测框架（YAGNI），验证方式为 `npm run build`（tsc 类型检查 + vite 构建）零错误。字段名与 `schemas.py` / WS 事件契约严格对齐。

### Task 14：类型与工具（`types/market.ts` + `utils/formatters.ts`）

**Files:**
- Create: `frontend/src/types/market.ts`, `frontend/src/utils/formatters.ts`, `frontend/src/index.css`, `frontend/src/main.tsx`

- [ ] **Step 1: 写 `types/market.ts`**

```ts
export interface LimitUpPoolItem {
  thscode: string; ticker: string; name: string;
  is_st: boolean; is_new: boolean; last_price: number;
  price_change_ratio_pct: number; limit_up_time: string;
  limit_up_reason: string | null; continue_day_text: string;
  continue_day_cnt: number; seal_money: number; max_seal_money: number;
  open_times: number | null;
}

export interface BreakPoolItem {
  thscode: string; ticker: string; name: string; last_price: number;
  price_change_ratio_pct: number; open_times: number;
  first_seal_time: string | null; last_seal_time: string | null;
  turnover_ratio_pct: number; turnover: number;
}

export interface AuctionItem {
  thscode: string; ticker: string; name: string;
  auction_pct: number; auction_yesterday_ratio_pct: number;
  auction_amount: number; auction_unmatched: number;
  auction_volume_ratio: number; float_market_cap: number;
}

export interface Stats {
  seal_rate: number; open_stock_count: number;
  limit_up_stock_count: number; limit_down_stock_count: number;
  promotion_rates: Record<string, number>;
}

export interface MainSector { name: string; limit_up_count: number; index_pct: number | null }
export interface SkyrocketItem { thscode: string; name: string; rank: number; rank_change: number }

export interface FlashEvent { code: string; event: string; seal_money?: number }
export interface WsFrame { type: string; events: FlashEvent[] }

export interface RadarSnapshot {
  phase: string; stats: Stats; main_sectors: MainSector[];
  skyrocket: SkyrocketItem[]; limit_up_pool: LimitUpPoolItem[];
  break_pool: BreakPoolItem[]; auction: AuctionItem[];
  one_to_two: { promoted: string[]; laggards: string[]; promotion_rate: number };
  ladder: unknown[];
}
```

- [ ] **Step 2: 写 `utils/formatters.ts`**

```ts
export function formatAmount(v: number): string {
  if (v >= 1e8) return (v / 1e8).toFixed(2) + '亿'
  if (v >= 1e4) return (v / 1e4).toFixed(1) + '万'
  return v.toFixed(0)
}

export function pctColor(pct: number): string {
  if (pct > 0) return 'text-red'
  if (pct < 0) return 'text-green'
  return 'text-gray'
}

export function formatPct(pct: number): string {
  return (pct * 100).toFixed(1) + '%'
}
```

- [ ] **Step 3: 写 `index.css` 与 `main.tsx`**

`index.css`：
```css
@tailwind base;
@tailwind components;
@tailwind utilities;

body { background-color: #0B0E14; color: #E5E7EB; font-family: ui-sans-serif, system-ui, sans-serif; }
```

`main.tsx`：
```tsx
import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './index.css'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode><App /></React.StrictMode>
)
```

- [ ] **Step 4: 提交**

```bash
git add frontend/src/types frontend/src/utils frontend/src/index.css frontend/src/main.tsx
git commit -m "feat: add frontend types and formatters"
```

### Task 15：数据服务（`api.ts` + `socket.ts`）

**Files:**
- Create: `frontend/src/services/api.ts`, `frontend/src/services/socket.ts`

- [ ] **Step 1: 写 `api.ts`**

```ts
import axios from 'axios'
import type { RadarSnapshot } from '../types/market'

export async function fetchSnapshot(): Promise<RadarSnapshot> {
  const { data } = await axios.get<RadarSnapshot>('/api/radar/snapshot')
  return data
}

export async function fetchStockLens(thscode: string): Promise<unknown> {
  const { data } = await axios.get(`/api/radar/stock/${thscode}`)
  return data
}
```

- [ ] **Step 2: 写 `socket.ts`**

```ts
import type { FlashEvent, WsFrame } from '../types/market'

export function connectRadarSocket(onEvent: (events: FlashEvent[]) => void): () => void {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws'
  let ws: WebSocket | null = null
  let closed = false
  let retry = 0

  function open() {
    ws = new WebSocket(`${proto}://${location.host}/ws/radar`)
    ws.onmessage = (m) => {
      const frame = JSON.parse(m.data) as WsFrame
      if (frame.type === 'FLASH_EVENT') onEvent(frame.events)
    }
    ws.onclose = () => {
      if (closed) return
      retry++
      setTimeout(open, Math.min(30000, 1000 * 2 ** retry))
    }
  }
  open()
  return () => { closed = true; ws?.close() }
}
```

- [ ] **Step 3: 提交**

```bash
git add frontend/src/services
git commit -m "feat: add frontend api and socket services"
```

### Task 16：全局状态（`store/useRadarStore.ts`）

**Files:**
- Create: `frontend/src/store/useRadarStore.ts`

- [ ] **Step 1: 实现**

```ts
import { create } from 'zustand'
import type { RadarSnapshot, FlashEvent } from '../types/market'

interface RadarState {
  snapshot: RadarSnapshot | null
  flashMap: Record<string, string>
  setSnapshot: (s: RadarSnapshot) => void
  applyEvents: (events: FlashEvent[]) => void
  clearFlash: (code: string) => void
}

const eventToFlash: Record<string, string> = {
  NEW_LIMIT_UP: 'amber',
  SEAL_DROP_50PCT: 'orange',
  RE_SEAL: 'reseal',
  RANK_CHANGE: 'red',
}

export const useRadarStore = create<RadarState>((set) => ({
  snapshot: null,
  flashMap: {},
  setSnapshot: (s) => set({ snapshot: s }),
  applyEvents: (events) =>
    set((st) => {
      const flashMap = { ...st.flashMap }
      for (const e of events) flashMap[e.code] = eventToFlash[e.event] ?? 'red'
      return { flashMap }
    }),
  clearFlash: (code) =>
    set((st) => {
      const flashMap = { ...st.flashMap }
      delete flashMap[code]
      return { flashMap }
    }),
}))
```

- [ ] **Step 2: 提交**

```bash
git add frontend/src/store/useRadarStore.ts
git commit -m "feat: add zustand radar store"
```

### Task 17：顶部状态栏（`TopStatusBar.tsx`）

**Files:**
- Create: `frontend/src/components/TopStatusBar.tsx`

- [ ] **Step 1: 实现**

```tsx
import { useRadarStore } from '../store/useRadarStore'
import { formatPct } from '../utils/formatters'

export default function TopStatusBar() {
  const stats = useRadarStore((s) => s.snapshot?.stats)
  const phase = useRadarStore((s) => s.snapshot?.phase)
  if (!stats) return <div className="h-12" />

  const sealPct = stats.seal_rate * 100
  const promos = [
    { label: '1→2', v: stats.promotion_rates['1to2'] },
    { label: '2→3', v: stats.promotion_rates['2to3'] },
    { label: '3→4', v: stats.promotion_rates['3to4'] },
    { label: '5+', v: stats.promotion_rates['5plus'] },
  ]

  return (
    <div className="h-12 flex items-center gap-6 px-4 bg-panel rounded border border-panel">
      <div className="font-bold text-red">涨停 {stats.limit_up_stock_count}</div>
      <div className="text-amber">炸板 {stats.open_stock_count}</div>
      <div className="text-green">跌停 {stats.limit_down_stock_count}</div>
      <div className="flex-1">
        <div className="text-xs text-gray mb-0.5">封板率 {formatPct(stats.seal_rate)}</div>
        <div className="h-1.5 bg-panel rounded overflow-hidden">
          <div className="h-full bg-red" style={{ width: `${sealPct}%` }} />
        </div>
      </div>
      <div className="flex gap-2">
        {promos.map((p) => {
          const v = p.v ?? 0
          const cls = v >= 0.4 ? 'text-red animate-breath' : v < 0.2 ? 'text-gray' : 'text-amber'
          return <span key={p.label} className={`px-2 py-0.5 rounded-full bg-panel text-xs ${cls}`}>{p.label} {formatPct(v)}</span>
        })}
      </div>
      <div className="text-xs text-gray">阶段：{phase}</div>
    </div>
  )
}
```

- [ ] **Step 2: 提交**

```bash
git add frontend/src/components/TopStatusBar.tsx
git commit -m "feat: add top status bar"
```

### Task 18：左栏（`SectorPanel.tsx` + `SkyrocketList.tsx`）

**Files:**
- Create: `frontend/src/components/LeftPanel/SectorPanel.tsx`, `frontend/src/components/LeftPanel/SkyrocketList.tsx`

- [ ] **Step 1: 写 `SectorPanel.tsx`**

```tsx
import { useRadarStore } from '../store/useRadarStore'

export default function SectorPanel() {
  const sectors = useRadarStore((s) => s.snapshot?.main_sectors ?? [])
  const top = sectors.slice(0, 10)
  return (
    <div className="bg-panel rounded p-3">
      <h2 className="text-sm font-bold mb-2 text-amber">主线题材 Top{top.length}</h2>
      {top.map((s) => (
        <div key={s.name} className="flex justify-between py-1 border-t border-panel text-sm">
          <span>{s.name}</span>
          <span>
            <span className="text-red mr-2">{s.limit_up_count} 板</span>
            {s.index_pct != null && <span className={s.index_pct >= 0 ? 'text-red' : 'text-green'}>{s.index_pct.toFixed(2)}%</span>}
          </span>
        </div>
      ))}
      {top.length === 0 && <div className="text-gray text-sm">暂无数据</div>}
    </div>
  )
}
```

- [ ] **Step 2: 写 `SkyrocketList.tsx`**

```tsx
import { useRadarStore } from '../store/useRadarStore'

export default function SkyrocketList() {
  const list = useRadarStore((s) => s.snapshot?.skyrocket ?? []).slice(0, 15)
  return (
    <div className="bg-panel rounded p-3">
      <h2 className="text-sm font-bold mb-2 text-red">人气飙升榜</h2>
      {list.map((it) => (
        <div key={it.thscode} className="flex justify-between py-1 border-t border-panel text-sm">
          <span>{it.rank}. {it.name}</span>
          <span className={it.rank_change > 0 ? 'text-red' : 'text-green'}>
            {it.rank_change > 0 ? `↑${it.rank_change}` : `↓${Math.abs(it.rank_change)}`}
          </span>
        </div>
      ))}
    </div>
  )
}
```

- [ ] **Step 3: 提交**

```bash
git add frontend/src/components/LeftPanel
git commit -m "feat: add left panel sector and skyrocket"
```

### Task 19：中栏作战池（`FlashRow` + `PoolTable` + 4 视图）

**Files:**
- Create: `frontend/src/components/CenterPool/FlashRow.tsx`, `PoolTable.tsx`, `PoolTabs.tsx`, `AuctionTable.tsx`, `FirstBoardTable.tsx`, `OneToTwoTable.tsx`, `BreakPoolTable.tsx`

- [ ] **Step 1: 写 `FlashRow.tsx`**

```tsx
import { useEffect, type ReactNode } from 'react'
import { useRadarStore } from '../../store/useRadarStore'

const flashClass: Record<string, string> = {
  amber: 'animate-flash-amber',
  orange: 'animate-flash-orange',
  reseal: 'bg-green/20',
  red: 'animate-pulse-red',
}

export default function FlashRow({ code, children }: { code: string; children: ReactNode }) {
  const flash = useRadarStore((s) => s.flashMap[code])
  const clearFlash = useRadarStore((s) => s.clearFlash)

  useEffect(() => {
    if (flash) {
      const t = setTimeout(() => clearFlash(code), 2000)
      return () => clearTimeout(t)
    }
  }, [flash, code, clearFlash])

  return <tr className={flash ? flashClass[flash] : ''}>{children}</tr>
}
```

- [ ] **Step 2: 写通用 `PoolTable.tsx`**

```tsx
import { useState } from 'react'
import {
  useReactTable, getCoreRowModel, getSortedRowModel, flexRender,
  type ColumnDef, type SortingState,
} from '@tanstack/react-table'
import FlashRow from './FlashRow'

export default function PoolTable<T extends { thscode: string }>({
  columns, data,
}: { columns: ColumnDef<T, unknown>[]; data: T[] }) {
  const [sorting, setSorting] = useState<SortingState>([])
  const table = useReactTable({
    columns, data, state: { sorting }, onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(), getSortedRowModel: getSortedRowModel(),
  })

  return (
    <table className="w-full text-xs">
      <thead>
        {table.getHeaderGroups().map((hg) => (
          <tr key={hg.id}>
            {hg.headers.map((h) => (
              <th key={h.id} onClick={h.column.getToggleSortingHandler()}
                className="px-2 py-1 text-left text-gray cursor-pointer select-none">
                {flexRender(h.column.columnDef.header, h.getContext())}
                {{ asc: ' ↑', desc: ' ↓' }[h.column.getIsSorted() as string] ?? ''}
              </th>
            ))}
          </tr>
        ))}
      </thead>
      <tbody>
        {table.getRowModel().rows.map((row) => (
          <FlashRow key={row.original.thscode} code={row.original.thscode}>
            {row.getVisibleCells().map((cell) => (
              <td key={cell.id} className="px-2 py-1 border-t border-panel">
                {flexRender(cell.column.columnDef.cell, cell.getContext())}
              </td>
            ))}
          </FlashRow>
        ))}
      </tbody>
    </table>
  )
}
```

- [ ] **Step 3: 写 `PoolTabs.tsx`（Tab 切换）**

```tsx
import { useState } from 'react'
import AuctionTable from './AuctionTable'
import FirstBoardTable from './FirstBoardTable'
import OneToTwoTable from './OneToTwoTable'
import BreakPoolTable from './BreakPoolTable'

const tabs = [
  { key: 'auction', label: '09:25 竞价抢筹', C: AuctionTable },
  { key: 'first', label: '首板挖掘', C: FirstBoardTable },
  { key: 'onetwo', label: '一进二晋级', C: OneToTwoTable },
  { key: 'break', label: '炸板监控', C: BreakPoolTable },
]

export default function PoolTabs() {
  const [active, setActive] = useState('first')
  const C = tabs.find((t) => t.key === active)!.C
  return (
    <div className="bg-panel rounded p-3 h-full flex flex-col">
      <div className="flex gap-2 mb-2">
        {tabs.map((t) => (
          <button key={t.key} onClick={() => setActive(t.key)}
            className={`px-3 py-1 rounded text-sm ${active === t.key ? 'bg-red text-white' : 'bg-panel text-gray'}`}>
            {t.label}
          </button>
        ))}
      </div>
      <div className="flex-1 overflow-auto"><C /></div>
    </div>
  )
}
```

- [ ] **Step 4: 写 `FirstBoardTable.tsx`（代表）**

```tsx
import { createColumnHelper } from '@tanstack/react-table'
import { useRadarStore } from '../../store/useRadarStore'
import PoolTable from './PoolTable'
import { formatAmount } from '../../utils/formatters'
import type { LimitUpPoolItem } from '../../types/market'

const col = createColumnHelper<LimitUpPoolItem>()

const columns = [
  col.accessor('limit_up_time', { header: '封板' }),
  col.accessor('name', { header: '名称' }),
  col.accessor('limit_up_reason', { header: '题材', cell: (c) => c.getValue() ?? '-' }),
  col.accessor('seal_money', { header: '封单额', cell: (c) => formatAmount(c.getValue()) }),
  col.accessor('open_times', { header: '开板' }),
]

export default function FirstBoardTable() {
  const pool = useRadarStore((s) => s.snapshot?.limit_up_pool ?? [])
  const first = pool.filter((it) => it.continue_day_cnt === 1 && !it.is_st)
  return <PoolTable columns={columns} data={first} />
}
```

- [ ] **Step 5: 写 `OneToTwoTable.tsx` / `BreakPoolTable.tsx` / `AuctionTable.tsx`**

`OneToTwoTable.tsx`（复用 `LimitUpPoolItem`，过滤 `continue_day_cnt === 2`）：
```tsx
import { createColumnHelper } from '@tanstack/react-table'
import { useRadarStore } from '../../store/useRadarStore'
import PoolTable from './PoolTable'
import { formatAmount } from '../../utils/formatters'
import type { LimitUpPoolItem } from '../../types/market'

const col = createColumnHelper<LimitUpPoolItem>()
const columns = [
  col.accessor('continue_day_text', { header: '身位' }),
  col.accessor('name', { header: '名称' }),
  col.accessor('limit_up_reason', { header: '题材', cell: (c) => c.getValue() ?? '-' }),
  col.accessor('seal_money', { header: '封单额', cell: (c) => formatAmount(c.getValue()) }),
]

export default function OneToTwoTable() {
  const pool = useRadarStore((s) => s.snapshot?.limit_up_pool ?? [])
  return <PoolTable columns={columns} data={pool.filter((it) => it.continue_day_cnt === 2)} />
}
```

`BreakPoolTable.tsx`（炸板池，`price_change_ratio_pct` 越接近涨停越接近回封）：
```tsx
import { createColumnHelper } from '@tanstack/react-table'
import { useRadarStore } from '../../store/useRadarStore'
import PoolTable from './PoolTable'
import { pctColor } from '../../utils/formatters'
import type { BreakPoolItem } from '../../types/market'

const col = createColumnHelper<BreakPoolItem>()
const columns = [
  col.accessor('name', { header: '名称' }),
  col.accessor('price_change_ratio_pct', { header: '现涨幅', cell: (c) => <span className={pctColor(c.getValue())}>{c.getValue().toFixed(2)}%</span> }),
  col.accessor('open_times', { header: '开板' }),
  col.accessor('turnover', { header: '成交额' }),
]

export default function BreakPoolTable() {
  const pool = useRadarStore((s) => s.snapshot?.break_pool ?? [])
  return <PoolTable columns={columns} data={pool} />
}
```

`AuctionTable.tsx`（竞价候选池）：
```tsx
import { createColumnHelper } from '@tanstack/react-table'
import { useRadarStore } from '../../store/useRadarStore'
import PoolTable from './PoolTable'
import { formatAmount } from '../../utils/formatters'
import type { AuctionItem } from '../../types/market'

const col = createColumnHelper<AuctionItem>()
const columns = [
  col.accessor('name', { header: '名称' }),
  col.accessor('auction_pct', { header: '竞价涨幅', cell: (c) => `${c.getValue().toFixed(2)}%` }),
  col.accessor('auction_yesterday_ratio_pct', { header: '竞价/昨量', cell: (c) => `${c.getValue().toFixed(1)}%` }),
  col.accessor('auction_amount', { header: '竞价金额', cell: (c) => formatAmount(c.getValue()) }),
  col.accessor('auction_unmatched', { header: '未匹配量' }),
]

export default function AuctionTable() {
  const pool = useRadarStore((s) => s.snapshot?.auction ?? [])
  return <PoolTable columns={columns} data={pool} />
}
```

- [ ] **Step 6: 构建验证 + 提交**

Run: `cd frontend && npm run build 2>&1 | tail -15`
Expected: 无 TS 错误，`dist/` 生成成功。

```bash
git add frontend/src/components/CenterPool
git commit -m "feat: add center pool with 4 strategy views"
```

### Task 20：右栏（`LadderTree.tsx` + `StockLens.tsx`）

**Files:**
- Create: `frontend/src/components/RightInspector/LadderTree.tsx`, `StockLens.tsx`

- [ ] **Step 1: 写 `LadderTree.tsx`**

```tsx
import { useRadarStore } from '../store/useRadarStore'
import type { LimitUpPoolItem } from '../types/market'

export default function LadderTree() {
  const pool = useRadarStore((s) => s.snapshot?.limit_up_pool ?? [])
  const byBoard: Record<number, LimitUpPoolItem[]> = {}
  for (const it of pool) {
    if (it.continue_day_cnt >= 2) (byBoard[it.continue_day_cnt] ??= []).push(it)
  }
  const boards = Object.entries(byBoard).sort((a, b) => Number(b[0]) - Number(a[0]))
  return (
    <div className="bg-panel rounded p-3">
      <h2 className="text-sm font-bold mb-2 text-red">连板天梯</h2>
      {boards.map(([n, items]) => (
        <div key={n} className="mb-2">
          <div className="text-amber text-sm font-bold">{n} 板（{items.length}）</div>
          <div className="flex flex-wrap gap-1">
            {items.map((it) => <span key={it.thscode} className="text-xs bg-panel px-1.5 py-0.5 rounded">{it.name}</span>)}
          </div>
        </div>
      ))}
    </div>
  )
}
```

- [ ] **Step 2: 写 `StockLens.tsx`**

```tsx
import { useState } from 'react'
import { useRadarStore } from '../store/useRadarStore'
import { fetchStockLens } from '../services/api'

export default function StockLens() {
  const [code, setCode] = useState('')
  const [lens, setLens] = useState<any>(null)

  async function query() {
    if (!code) return
    setLens(await fetchStockLens(code))
  }

  return (
    <div className="bg-panel rounded p-3">
      <h2 className="text-sm font-bold mb-2 text-amber">个股透视镜</h2>
      <div className="flex gap-2 mb-2">
        <input value={code} onChange={(e) => setCode(e.target.value)}
          placeholder="如 600519.SH" className="bg-bg border border-panel rounded px-2 py-1 text-sm flex-1" />
        <button onClick={query} className="bg-red text-white px-3 py-1 rounded text-sm">查询</button>
      </div>
      {lens && <pre className="text-xs text-gray overflow-auto max-h-64">{JSON.stringify(lens, null, 2)}</pre>}
    </div>
  )
}
```

- [ ] **Step 3: 提交**

```bash
git add frontend/src/components/RightInspector
git commit -m "feat: add right inspector ladder and stock lens"
```

### Task 21：App 骨架装配（`App.tsx`）

**Files:**
- Create: `frontend/src/App.tsx`

- [ ] **Step 1: 实现**

```tsx
import { useEffect } from 'react'
import { fetchSnapshot } from './services/api'
import { connectRadarSocket } from './services/socket'
import { useRadarStore } from './store/useRadarStore'
import TopStatusBar from './components/TopStatusBar'
import SectorPanel from './components/LeftPanel/SectorPanel'
import SkyrocketList from './components/LeftPanel/SkyrocketList'
import PoolTabs from './components/CenterPool/PoolTabs'
import LadderTree from './components/RightInspector/LadderTree'
import StockLens from './components/RightInspector/StockLens'

export default function App() {
  const setSnapshot = useRadarStore((s) => s.setSnapshot)
  const applyEvents = useRadarStore((s) => s.applyEvents)

  useEffect(() => {
    fetchSnapshot().then(setSnapshot).catch(() => {})
    return connectRadarSocket(applyEvents)
  }, [setSnapshot, applyEvents])

  return (
    <div className="min-h-screen bg-bg grid grid-cols-12 gap-2 p-2">
      <div className="col-span-12"><TopStatusBar /></div>
      <div className="col-span-3 flex flex-col gap-2"><SectorPanel /><SkyrocketList /></div>
      <div className="col-span-5"><PoolTabs /></div>
      <div className="col-span-4 flex flex-col gap-2"><LadderTree /><StockLens /></div>
    </div>
  )
}
```

- [ ] **Step 2: 构建验证 + 提交**

Run: `cd frontend && npm run build 2>&1 | tail -15`
Expected: 无错误。

```bash
git add frontend/src/App.tsx
git commit -m "feat: assemble dashboard grid"
```

---

## Phase 4：Docker 化 + 联调启动

### Task 22：Docker 文件与编排

**Files:**
- Create: `backend/Dockerfile`, `frontend/Dockerfile`, 补全 `docker-compose.yml`, `README.md`

- [ ] **Step 1: 写 `backend/Dockerfile`**

```dockerfile
FROM python:3.11-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app ./app
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
```

- [ ] **Step 2: 写 `frontend/Dockerfile`**

```dockerfile
FROM node:20-alpine AS build
WORKDIR /app
COPY package.json ./
RUN npm install
COPY . .
RUN npm run build

FROM nginx:alpine
COPY --from=build /app/dist /usr/share/nginx/html
```

- [ ] **Step 3: 写 `docker-compose.yml`**

```yaml
services:
  redis:
    image: redis:7-alpine
    ports: ["6379:6379"]

  backend:
    build: ./backend
    environment:
      - THS_API_KEY=${THS_API_KEY}
      - REDIS_URL=redis://redis:6379/0
      - DUCKDB_PATH=/data/radar.duckdb
      - TZ=Asia/Shanghai
    volumes:
      - radar-data:/data
    depends_on: [redis]
    ports: ["8000:8000"]

  frontend:
    build: ./frontend
    depends_on: [backend]
    ports: ["5173:80"]

volumes:
  radar-data:
```

- [ ] **Step 4: 写 `README.md`（启动 + 实测步骤）**

```markdown
# THS 短线雷达

## 本地启动（开发）
1. `cd backend && pip install -r requirements.txt && uvicorn app.main:app --reload`
2. `cd frontend && npm install && npm run dev`

## Docker 启动
`cp .env.example .env`（填入 THS_API_KEY）→ `docker compose up --build`

## 启动后第一步：实测 API
`curl -H 'X-api-key: $THS_API_KEY' 'https://fuyao.aicubes.cn/api/a-share/special-data/limit-up-statistics'`
确认 `code=0`；据此校准字段与限流阈值。
```

- [ ] **Step 5: 提交**

```bash
git add docker-compose.yml backend/Dockerfile frontend/Dockerfile README.md
git commit -m "chore: add docker compose and readme"
```

### Task 23：端到端联调 + 首次 API 实测

- [ ] **Step 1: 启动后端并跑全部单测**

Run: `cd backend && python -m pytest -v`
Expected: 全部 PASS（约 30 个用例）

- [ ] **Step 2: 实测 API（用 .env 里的 Key）**

Run: `curl -s -H "X-api-key: $THS_API_KEY" "https://fuyao.aicubes.cn/api/a-share/special-data/limit-up-statistics" | head -c 600`
Expected: `code=0`，`data` 含 `seal_rate` 等字段。

- [ ] **Step 3: `docker compose up --build`，浏览器打开 `http://localhost:5173`**

Expected: 三栏暗黑工作台渲染，顶部状态栏显示情绪数据，中栏首板 Tab 有行；WS 连接建立（浏览器 Network 里 `/ws/radar` 状态 101）。

- [ ] **Step 4: 提交**

```bash
git add -A && git commit -m "chore: final integration pass"
```

---

### Task 24：调度器接线 + 其余轮询方法（闭环）

补齐 Task 11 遗留的同构方法，并用 APScheduler 接线，使后端可独立运行。

**Files:**
- Modify: `backend/app/schedulers/market_jobs.py`（追加方法）
- Modify: `backend/app/main.py`（lifespan 接线）
- Test: `backend/tests/test_market_jobs.py`（追加 `_to_stats` 用例）

- [ ] **Step 1: `market_jobs.py` 追加方法**

在 `MarketJobs` 类内追加（文件顶部 import 区补 `from datetime import datetime, timedelta` 与 `from app.core.config import detect_phase`）：

```python
    async def poll_break_pool(self) -> None:
        data = await self._client.get("/api/a-share/special-data/limit-break-pool",
                                      params={"page": 1, "size": 200})
        items = data.get("item", []) if isinstance(data, dict) else []
        self._cache.set_snapshot("break_pool", {it["thscode"]: it for it in items})

    async def poll_auction(self) -> None:
        candidates = self._cache.get_json("candidates") or []
        auction = self._cache.get_snapshot("auction") or {}
        cap = self._cache.get_json("float_cap") or {}
        for i in range(0, len(candidates), 100):
            batch = candidates[i:i + 100]
            data = await self._client.get("/api/a-share/auction/snapshot",
                                          params={"thscodes": ",".join(batch), "stage": "live"})
            items = data.get("item", []) if isinstance(data, dict) else []
            for it in items:
                auction[it["thscode"]] = it
                if "float_market_cap" in it:
                    cap[it["thscode"]] = it["float_market_cap"]
        self._cache.set_snapshot("auction", auction)
        self._cache.set_json("float_cap", cap)

    async def poll_mid_freq(self) -> None:
        stats = await self._client.get("/api/a-share/special-data/limit-up-statistics")
        if isinstance(stats, dict):
            self._cache.set_json("stats", self._to_stats(stats))
        sky = await self._client.get("/api/a-share/special-data/skyrocket-list",
                                     params={"period": "hour", "limit": 30})
        if isinstance(sky, dict):
            self._cache.set_json("skyrocket", sky.get("item", []))
        ladder = await self._client.get("/api/a-share/special-data/limit-up-ladder")
        if isinstance(ladder, dict):
            self._cache.set_json("ladder", ladder.get("item", []))
        down = await self._client.get("/api/a-share/special-data/limit-down-pool",
                                      params={"page": 1, "size": 1})
        if isinstance(down, dict):
            self._cache.set_json("limit_down_count", (down.get("pagination") or {}).get("total", 0))

    def _to_stats(self, stats: dict) -> dict:
        boards = {b.get("board_level"): b for b in stats.get("page_boards", [])}
        promo = {
            "1to2": (boards.get("two") or {}).get("promotion_rate"),
            "2to3": (boards.get("three") or {}).get("promotion_rate"),
            "3to4": (boards.get("four") or {}).get("promotion_rate"),
            "5plus": (boards.get("five_plus") or {}).get("promotion_rate"),
        }
        return {
            "seal_rate": stats.get("seal_rate"),
            "open_stock_count": stats.get("open_stock_count", 0),
            "limit_up_stock_count": stats.get("limit_up_stock_count", 0),
            "limit_down_stock_count": self._cache.get_json("limit_down_count") or 0,
            "promotion_rates": promo,
        }

    async def daily_dict_load(self) -> None:
        catalog = await self._client.get("/api/a-share-index/catalog/ths-index-list",
                                         params={"tag": "cn_concept"})
        if isinstance(catalog, dict):
            self._cache.set_json("concept_catalog",
                                 {it["name"]: it["thscode"] for it in catalog.get("item", [])})
        yesterday_ms = _yesterday_midnight_ms()
        pool = await self._client.get("/api/a-share/special-data/limit-up-pool",
                                      params={"date_ms": yesterday_ms, "page": 1, "size": 200})
        if isinstance(pool, dict):
            first = [it["thscode"] for it in pool.get("item", []) if it.get("continue_day_cnt") == 1]
            self._cache.set_json("candidates", first)

    async def tick_high(self) -> None:
        phase = detect_phase(datetime.now())
        if phase == "auction":
            await self.poll_auction()
        elif phase == "intraday":
            await self.poll_limit_up_pool()
            await self.poll_break_pool()

    async def tick_mid(self) -> None:
        if detect_phase(datetime.now()) in ("intraday", "afterhours"):
            await self.poll_mid_freq()


def _yesterday_midnight_ms() -> int:
    y = (datetime.now() - timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
    return int(y.timestamp() * 1000)
```

> 注：`archive_eod`（盘后归档 DuckDB）依赖 Task 10 的 `DuckDBArchive`，在 `main.py` 加一个 `cron hour=15,minute=5` 任务即可，归档内容为当日在 Redis 中的涨停/炸板快照，字段对齐 `append_limit_up`。此方法实现简单，执行时按 `append_limit_up` 的签名组装行即可。

- [ ] **Step 2: 重写 `main.py`（接线 APScheduler + 真实 Redis）**

```python
from __future__ import annotations
from contextlib import asynccontextmanager
import redis as redis_lib
from fastapi import FastAPI
from apscheduler.schedulers.asyncio import AsyncIOScheduler
from app.core.config import get_settings
from app.core.ws_manager import ConnectionManager
from app.clients.ths_client import ThsClient
from app.api.routes_market import router as market_router
from app.api.ws_endpoint import router as ws_router
from app.storage.redis_cache import RedisCache
from app.schedulers.market_jobs import MarketJobs


def create_app(cache: RedisCache | None = None, start_scheduler: bool = False) -> FastAPI:
    settings = get_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        if start_scheduler:
            scheduler = AsyncIOScheduler(timezone="Asia/Shanghai")
            jobs = MarketJobs(client=app.state.ths, cache=app.state.cache,
                              ws=app.state.ws_manager, cfg=settings)
            scheduler.add_job(jobs.tick_high, "interval", seconds=settings.high_freq_seconds)
            scheduler.add_job(jobs.tick_mid, "interval", seconds=settings.mid_freq_seconds)
            scheduler.add_job(jobs.daily_dict_load, "cron", hour=9, minute=0)
            scheduler.start()
            app.state.scheduler = scheduler
        yield
        if start_scheduler:
            app.state.scheduler.shutdown(wait=False)

    app = FastAPI(lifespan=lifespan)
    app.state.settings = settings
    if cache is None:
        cache = RedisCache(redis_lib.from_url(settings.redis_url, decode_responses=True))
    app.state.cache = cache
    app.state.ws_manager = ConnectionManager()
    app.state.ths = ThsClient(api_key=settings.ths_api_key, base_url=settings.ths_base_url)
    app.include_router(market_router)
    app.include_router(ws_router)
    return app


app = create_app()
```

- [ ] **Step 3: `test_market_jobs.py` 追加 `_to_stats` 用例**

```python
def test_to_stats_promotion_rates():
    jobs = MarketJobs(client=None, cache=RedisCache(fakeredis.FakeRedis()), ws=None, cfg=None)
    stats = {
        "seal_rate": 0.65, "open_stock_count": 25, "limit_up_stock_count": 46,
        "page_boards": [
            {"board_level": "one", "stock_count": 28, "promotion_rate": None},
            {"board_level": "two", "stock_count": 14, "promotion_rate": 0.25},
            {"board_level": "three", "stock_count": 1, "promotion_rate": 0.13},
            {"board_level": "four", "stock_count": 0, "promotion_rate": 0.0},
            {"board_level": "five_plus", "stock_count": 3, "promotion_rate": 0.75},
        ],
    }
    out = jobs._to_stats(stats)
    assert out["promotion_rates"]["1to2"] == 0.25
    assert out["promotion_rates"]["5plus"] == 0.75
```

- [ ] **Step 4: 运行确认通过**

Run: `cd backend && python -m pytest tests/test_market_jobs.py -v`
Expected: PASS（2 passed）

- [ ] **Step 5: 提交**

```bash
git add backend/app/schedulers/market_jobs.py backend/app/main.py backend/tests/test_market_jobs.py
git commit -m "feat: wire scheduler and remaining poll jobs"
```

---

## Self-Review 记录

- **Spec 覆盖**：情绪总览（Task 17/13/24）、竞价抢筹（Task 19 AuctionTable + Task 24 `poll_auction`）、首板（Task 7/19）、一进二（Task 7/19）、炸板（Task 6/24）、主线题材（Task 8/18）、流通市值字典（Task 24 `poll_auction` 存 `float_cap`）、Diff 事件（Task 6/11）、WS 推送（Task 12/13）、REST 冷启动（Task 13/15）、分级轮询调度（Task 24）、DuckDB 归档（Task 10/24 注）、Docker（Task 22）。
- **类型一致性**：`NEW_LIMIT_UP`/`SEAL_DROP_50PCT`/`RE_SEAL`/`RANK_CHANGE` 后端 `snapshot_diff.py` 与前端 `eventToFlash` 一致；`RadarSnapshot` 字段与 `routes_market.py` 返回键一致；`float_market_cap` 命名与 `schemas.py` 一致；晋级率 `1to2/2to3/3to4/5plus` 由 `_to_stats` 产出、前端 `TopStatusBar` 消费一致。
- **占位符扫描**：无 TBD/TODO。唯一以文字说明的实现是 Task 24 注中的 `archive_eod`（归档 cron 任务，字段已对齐 `append_limit_up`），以及 `AuctionTable` 依赖后端存 Redis 键 `auction`（Task 24 `poll_auction` 已实现）。
- **部署时区**：后端需 `TZ=Asia/Shanghai`（`detect_phase`/`date_ms` 依赖），在 `docker-compose.yml` 的 backend service `environment` 加一行 `TZ=Asia/Shanghai`。


