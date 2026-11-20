# 竞价封单对比 + 首板一字封单 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 移除「竞价抢筹」，改为竞价 Tab 上下两个板块：2 板+连板竞价封单对比（今日 vs 昨日）+ 首板一字封单。

**Architecture:** 竞价封单金额 = `auction_unmatched × auction_price`；每日 9:25 归档到 DuckDB `auction_seal` 表；`poll_auction` 对 2 板+候选做今日 vs 昨日对比写 Redis；`_compute_strategy` 过滤首板一字板写 Redis；前端删 `AuctionTable` 换上下两块。

**Tech Stack:** FastAPI + DuckDB + APScheduler + Redis；前端 React + TanStack Table。

**验证命令：**
- 后端：`cd backend && python -m pytest -q`（当前 81 passed）
- 前端：`cd frontend && npm run build`

---

### Task 1: DuckDBArchive 增加 `auction_seal` 表

**Files:**
- Modify: `backend/app/storage/duckdb_archive.py`
- Test: `backend/tests/test_duckdb_archive.py`

- [ ] **Step 1: 写失败测试** — 在 `backend/tests/test_duckdb_archive.py` 末尾追加：

```python
def test_auction_seal_upsert_and_map():
    db = DuckDBArchive(":memory:")
    db.upsert_auction_seal([
        {"date": "2026-11-20", "thscode": "600001.SH", "name": "主线票",
         "seal_amount": 1.5e8, "auction_pct": 10.0, "continue_day_cnt": 2, "limit_up_reason": "AI"},
    ])
    db.upsert_auction_seal([  # 覆盖同 (date, thscode)
        {"date": "2026-11-20", "thscode": "600001.SH", "name": "主线票",
         "seal_amount": 2e8, "auction_pct": 9.5, "continue_day_cnt": 2, "limit_up_reason": "AI"},
    ])
    m = db.auction_seal_map("2026-11-20")
    assert m["600001.SH"]["seal_amount"] == 2e8
    assert m["600001.SH"]["limit_up_reason"] == "AI"
    assert db.query("SELECT COUNT(*) FROM auction_seal")[0][0] == 1
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd backend && python -m pytest tests/test_duckdb_archive.py -q`
Expected: FAIL（`DuckDBArchive` 无 `upsert_auction_seal`）

- [ ] **Step 3: 实现**

在 `backend/app/storage/duckdb_archive.py` 的 `_init` 里，`daily_stats` 建表之后加：

```python
        self._conn.execute(
            """
            CREATE TABLE IF NOT EXISTS auction_seal (
                date VARCHAR, thscode VARCHAR, name VARCHAR,
                seal_amount DOUBLE, auction_pct DOUBLE,
                continue_day_cnt INTEGER, limit_up_reason VARCHAR,
                PRIMARY KEY (date, thscode)
            )
            """
        )
```

在类内 `seal_map` 方法之后加两个方法：

```python
    def upsert_auction_seal(self, rows: list[dict]) -> None:
        self._conn.executemany(
            """
            INSERT OR REPLACE INTO auction_seal
            (date, thscode, name, seal_amount, auction_pct, continue_day_cnt, limit_up_reason)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            [(r["date"], r["thscode"], r["name"], r["seal_amount"], r["auction_pct"],
              r["continue_day_cnt"], r["limit_up_reason"]) for r in rows],
        )

    def auction_seal_map(self, date: str) -> dict[str, dict]:
        rows = self._conn.execute(
            "SELECT thscode, name, seal_amount, auction_pct, continue_day_cnt, limit_up_reason "
            "FROM auction_seal WHERE date = ?",
            [date],
        ).fetchall()
        return {r[0]: {"name": r[1], "seal_amount": r[2], "auction_pct": r[3],
                       "continue_day_cnt": r[4], "limit_up_reason": r[5]} for r in rows}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `cd backend && python -m pytest tests/test_duckdb_archive.py -q`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
cd "d:/产品开发/FAT-Radar"
git add backend/app/storage/duckdb_archive.py backend/tests/test_duckdb_archive.py
git commit -m "feat: DuckDB 新增 auction_seal 表（竞价封单归档）

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 2: 每日竞价封单归档

**Files:**
- Modify: `backend/app/schedulers/market_jobs.py`
- Modify: `backend/app/main.py`
- Test: `backend/tests/test_market_jobs.py`

- [ ] **Step 1: 写失败测试** — 在 `backend/tests/test_market_jobs.py` 末尾追加：

```python
class AuctionSealClient:
    async def get(self, path, **kw):
        params = kw.get("params") or {}
        if "auction/snapshot" in path:
            codes = params["thscodes"].split(",")
            return {"item": [
                {"thscode": c, "name": "x", "auction_price": 10.0,
                 "auction_unmatched": 1000, "auction_pct": 10.0}
                for c in codes
            ]}
        return None


async def test_archive_auction_seal_computes_seal_amount():
    cache = RedisCache(fakeredis.FakeRedis())
    archive = DuckDBArchive(":memory:")
    cache.set_json("auction_candidates", [
        {"thscode": "600001.SH", "name": "x", "continue_day_cnt": 2, "limit_up_reason": "AI"},
        {"thscode": "600002.SH", "name": "y", "continue_day_cnt": 1, "limit_up_reason": "白酒"},
    ])
    jobs = MarketJobs(client=AuctionSealClient(), cache=cache, ws=FakeWS(), cfg=None, archive=archive)
    await jobs.archive_auction_seal()
    today = now_cn().strftime("%Y-%m-%d")
    m = archive.auction_seal_map(today)
    assert m["600001.SH"]["seal_amount"] == 10000  # 1000 × 10.0
    assert m["600001.SH"]["limit_up_reason"] == "AI"
    assert m["600002.SH"]["continue_day_cnt"] == 1
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd backend && python -m pytest tests/test_market_jobs.py -q -k archive_auction_seal`
Expected: FAIL（`MarketJobs` 无 `archive_auction_seal`）

- [ ] **Step 3: `daily_dict_load` 补 `limit_up_reason`**

在 `backend/app/schedulers/market_jobs.py` 的 `daily_dict_load` 里，把 `auction_candidates.append({...})` 那段改为：

```python
            auction_candidates.append({
                "thscode": code,
                "name": it.get("name", code),
                "continue_day_cnt": it.get("continue_day_cnt", 1),
                "limit_up_reason": it.get("limit_up_reason"),
            })
```

- [ ] **Step 4: 抽取 `_get_prev_trading_date` 并新增 `archive_auction_seal`**

在 `_resolve_prev_trading_date` 方法之后加：

```python
    async def _get_prev_trading_date(self) -> str | None:
        """前一交易日日期，每日解析一次并缓存。"""
        today = now_cn().strftime("%Y-%m-%d")
        prev = self._cache.get_json("market_prev_date")
        if self._cache.get_json("market_prev_date_key") != today:
            prev = await self._resolve_prev_trading_date()
            self._cache.set_json("market_prev_date", prev)
            self._cache.set_json("market_prev_date_key", today)
        return prev

    async def archive_auction_seal(self) -> None:
        """9:25 竞价终态：保存候选竞价封单金额到 DuckDB。"""
        if self._archive is None:
            return
        watchlist = self._cache.get_json("auction_candidates") or []
        meta = {w["thscode"]: w for w in watchlist if w.get("thscode")}
        codes = list(meta.keys())
        if not codes:
            return
        today = now_cn().strftime("%Y-%m-%d")
        rows = []
        for i in range(0, len(codes), 100):
            batch = codes[i:i + 100]
            data = await self._fetch("/api/a-share/auction/snapshot",
                                     params={"thscodes": ",".join(batch), "stage": "final"})
            if not isinstance(data, dict):
                continue
            for it in (data.get("item", []) or []):
                code = it.get("thscode")
                if not code:
                    continue
                unmatched = it.get("auction_unmatched") or 0
                price = it.get("auction_price") or 0
                rows.append({
                    "date": today,
                    "thscode": code,
                    "name": it.get("name", code),
                    "seal_amount": unmatched * price,
                    "auction_pct": it.get("auction_pct"),
                    "continue_day_cnt": (meta.get(code) or {}).get("continue_day_cnt", 1),
                    "limit_up_reason": (meta.get(code) or {}).get("limit_up_reason"),
                })
        if rows:
            self._archive.upsert_auction_seal(rows)
```

同时把 `poll_market_indexes` 里那段「前一交易日日期」内联逻辑（`prev_date = self._cache.get_json("market_prev_date")` + `if ... market_prev_date_key != today`）替换为一行：

```python
        prev_date = await self._get_prev_trading_date()
```

- [ ] **Step 5: 接线 cron** — `backend/app/main.py` 里，在 `scheduler.add_job(jobs.build_full_float_cap, "cron", hour=9, minute=25)` 之后加：

```python
                scheduler.add_job(jobs.archive_auction_seal, "cron", hour=9, minute=25, day_of_week="mon-fri")
```

- [ ] **Step 6: 跑测试确认通过**

Run: `cd backend && python -m pytest tests/test_market_jobs.py -q`
Expected: PASS（新增 1 个 + 原有全绿）

- [ ] **Step 7: 提交**

```bash
cd "d:/产品开发/FAT-Radar"
git add backend/app/schedulers/market_jobs.py backend/app/main.py backend/tests/test_market_jobs.py
git commit -m "feat: 每日 9:25 归档竞价封单到 DuckDB

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 3: 竞价封单对比 + 首板一字封单

**Files:**
- Modify: `backend/app/schedulers/market_jobs.py`
- Test: `backend/tests/test_market_jobs.py`

- [ ] **Step 1: 写失败测试** — 在 `backend/tests/test_market_jobs.py` 末尾追加：

```python
class CompareAuctionClient:
    """竞价快照（今日封单）+ 指数日线（前日日期）。"""
    async def get(self, path, **kw):
        params = kw.get("params") or {}
        if "auction/snapshot" in path:
            codes = params["thscodes"].split(",")
            return {"item": [
                {"thscode": c, "name": "x", "auction_price": 10.0,
                 "auction_unmatched": 1500, "auction_pct": 10.0}
                for c in codes
            ]}
        if "historical-batch" in path:
            today = now_cn()
            prev = (today - timedelta(days=1)).strftime("%Y-%m-%d")
            prev2 = (today - timedelta(days=2)).strftime("%Y-%m-%d")
            return {"item": [{"thscode": "000001.SH", "item": [
                {"date_ms": _day_ms(prev2), "turnover": 1e12},
                {"date_ms": _day_ms(prev), "turnover": 1.1e12},
            ]}]}
        return None


async def test_poll_auction_compares_2plus_board_seal():
    cache = RedisCache(fakeredis.FakeRedis())
    archive = DuckDBArchive(":memory:")
    prev = (now_cn() - timedelta(days=1)).strftime("%Y-%m-%d")
    archive.upsert_auction_seal([
        {"date": prev, "thscode": "600001.SH", "name": "x",
         "seal_amount": 1e8, "auction_pct": 10.0, "continue_day_cnt": 1, "limit_up_reason": "AI"},
    ])
    cache.set_json("auction_candidates", [
        {"thscode": "600001.SH", "name": "x", "continue_day_cnt": 2, "limit_up_reason": "AI"},
        {"thscode": "600002.SH", "name": "y", "continue_day_cnt": 1, "limit_up_reason": "白酒"},
    ])
    jobs = MarketJobs(client=CompareAuctionClient(), cache=cache, ws=FakeWS(), cfg=None, archive=archive)
    await jobs.poll_auction()
    compare = cache.get_json("auction_seal_compare")
    by_code = {c["thscode"]: c for c in compare}
    assert "600001.SH" in by_code       # 2板+
    assert "600002.SH" not in by_code   # 1板不显示
    assert by_code["600001.SH"]["today_seal"] == 15000   # 1500 × 10
    assert by_code["600001.SH"]["yesterday_seal"] == 1e8
    assert by_code["600001.SH"]["diff"] == 15000 - 1e8
    assert by_code["600001.SH"]["limit_up_reason"] == "AI"
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd backend && python -m pytest tests/test_market_jobs.py -q -k poll_auction_compares`
Expected: FAIL（`auction_seal_compare` 未产出）

- [ ] **Step 3: 重写 `poll_auction`**

用下面完整方法替换 `backend/app/schedulers/market_jobs.py` 里现有的 `poll_auction`（原方法里 `auction-stock-opportunities`、`board_label`、`auction` 快照一并移除，只保留 float_cap 更新 + 新增对比）：

```python
    async def poll_auction(self, stage: str = "live") -> None:
        watchlist = self._cache.get_json("auction_candidates") or []
        meta = {w["thscode"]: w for w in watchlist if w.get("thscode")}
        codes = list(meta.keys())
        if not codes:
            return

        cap = self._cache.get_json("float_cap") or {}
        today_seal: dict[str, float] = {}
        for i in range(0, len(codes), 100):
            batch = codes[i:i + 100]
            data = await self._fetch("/api/a-share/auction/snapshot",
                                     params={"thscodes": ",".join(batch), "stage": stage})
            if not isinstance(data, dict):
                continue
            for it in (data.get("item", []) or []):
                code = it.get("thscode")
                if not code:
                    continue
                mc = it.get("float_market_cap")
                if mc is not None:
                    cap[code] = mc
                unmatched = it.get("auction_unmatched") or 0
                price = it.get("auction_price") or 0
                today_seal[code] = unmatched * price
        self._cache.set_json("float_cap", cap)

        # 2 板+连板：今日封单 vs 昨日封单（DuckDB）
        prev_date = await self._get_prev_trading_date()
        prev_seal = self._archive.auction_seal_map(prev_date) if (self._archive and prev_date) else {}
        compare = []
        for code, w in meta.items():
            if (w.get("continue_day_cnt") or 1) < 2:
                continue
            today = today_seal.get(code)
            prev = (prev_seal.get(code) or {}).get("seal_amount")
            diff = (today - prev) if (today is not None and prev is not None) else None
            compare.append({
                "thscode": code,
                "name": w.get("name", code),
                "continue_day_cnt": w.get("continue_day_cnt", 1),
                "limit_up_reason": w.get("limit_up_reason"),
                "today_seal": today,
                "yesterday_seal": prev,
                "diff": diff,
            })
        compare.sort(key=lambda x: -(x["today_seal"] or 0))
        self._cache.set_json("auction_seal_compare", compare)
```

- [ ] **Step 4: `_compute_strategy` 补首板一字封单**

在 `backend/app/schedulers/market_jobs.py` 的 `_compute_strategy` 里，`self._cache.set_json("first_board_signals", signals)` 之后加：

```python
        # 首板一字封单（开盘即涨停且未开板）
        first_board_one_line = [
            {"thscode": it.thscode, "name": it.name,
             "reason": it.limit_up_reason,
             "seal_money": it.seal_money,
             "limit_up_time": it.limit_up_time}
            for it in items
            if it.continue_day_cnt == 1
            and (it.limit_up_time or "99:99") <= "09:30"
            and (it.open_times or 0) == 0
        ]
        first_board_one_line.sort(key=lambda x: -(x["seal_money"] or 0))
        self._cache.set_json("first_board_one_line", first_board_one_line)
```

- [ ] **Step 5: 跑测试确认通过**

Run: `cd backend && python -m pytest tests/test_market_jobs.py -q`
Expected: PASS（新增 1 个 + 原有全绿）

- [ ] **Step 6: 提交**

```bash
cd "d:/产品开发/FAT-Radar"
git add backend/app/schedulers/market_jobs.py backend/tests/test_market_jobs.py
git commit -m "feat: 竞价封单对比 + 首板一字封单

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 4: 路由快照 + 前端

**Files:**
- Modify: `backend/app/api/routes_market.py`
- Modify: `frontend/src/types/market.ts`
- Create: `frontend/src/components/CenterPool/AuctionCompare.tsx`
- Delete: `frontend/src/components/CenterPool/AuctionTable.tsx`
- Modify: `frontend/src/components/CenterPool/PoolTabs.tsx`

- [ ] **Step 1: 快照加字段** — `backend/app/api/routes_market.py` 的 snapshot 返回值里，在 `"auction": ...` 之后加：

```python
        "auction_seal_compare": cache.get_json("auction_seal_compare") or [],
        "first_board_one_line": cache.get_json("first_board_one_line") or [],
```

（`"auction"` 键保留亦可，前端已不再使用；如需干净可一并删除 `"auction"` 行。）

- [ ] **Step 2: 前端类型** — `frontend/src/types/market.ts`，在 `AuctionItem` 之后加：

```ts
export interface AuctionSealCompareItem {
  thscode: string; name: string;
  continue_day_cnt: number; limit_up_reason: string | null;
  today_seal: number | null; yesterday_seal: number | null; diff: number | null;
}

export interface FirstBoardOneLineItem {
  thscode: string; name: string; reason: string | null;
  seal_money: number; limit_up_time: string;
}
```

在 `RadarSnapshot` 接口里，`auction: AuctionItem[];` 之后加：

```ts
  auction_seal_compare: AuctionSealCompareItem[];
  first_board_one_line: FirstBoardOneLineItem[];
```

- [ ] **Step 3: 新建 `AuctionCompare.tsx`**

```tsx
import { createColumnHelper } from '@tanstack/react-table'
import { useRadarStore } from '../../store/useRadarStore'
import PoolTable from './PoolTable'
import { formatAmount } from '../../utils/formatters'
import type { AuctionSealCompareItem, FirstBoardOneLineItem } from '../../types/market'

const cmp = createColumnHelper<AuctionSealCompareItem>()
const one = createColumnHelper<FirstBoardOneLineItem>()

function sealCell(v: number | null) {
  return v != null ? formatAmount(v) : '-'
}

const compareColumns = [
  cmp.accessor('name', { header: '名称' }),
  cmp.accessor('continue_day_cnt', { header: '连板', cell: (c) => `${c.getValue()}板` }),
  cmp.accessor('today_seal', { header: '今日封单', cell: (c) => sealCell(c.getValue()) }),
  cmp.accessor('yesterday_seal', { header: '昨日封单', cell: (c) => sealCell(c.getValue()) }),
  cmp.accessor('diff', {
    header: '差异',
    cell: (c) => {
      const d = c.getValue()
      if (d == null) return <span className="text-gray">-</span>
      return (
        <span className={`tabular font-bold ${d >= 0 ? 'text-red' : 'text-green'}`}>
          {d >= 0 ? '+' : '-'}{formatAmount(Math.abs(d))}
        </span>
      )
    },
  }),
  cmp.accessor('limit_up_reason', { header: '昨日涨停原因', cell: (c) => c.getValue() ?? '-' }),
]

const oneLineColumns = [
  one.accessor('name', { header: '名称' }),
  one.accessor('reason', { header: '题材', cell: (c) => c.getValue() ?? '-' }),
  one.accessor('seal_money', { header: '封单额', cell: (c) => formatAmount(c.getValue()) }),
  one.accessor('limit_up_time', { header: '封板时间' }),
]

export default function AuctionCompare() {
  const compare = useRadarStore((s) => s.snapshot?.auction_seal_compare) ?? []
  const oneLine = useRadarStore((s) => s.snapshot?.first_board_one_line) ?? []
  return (
    <div className="flex flex-col gap-3">
      <div>
        <h2 className="text-sm font-bold mb-2 text-amber">2板+连板竞价封单对比</h2>
        <PoolTable columns={compareColumns} data={compare} />
      </div>
      <div>
        <h2 className="text-sm font-bold mb-2 text-green">今日首板一字封单</h2>
        <PoolTable columns={oneLineColumns} data={oneLine} />
      </div>
    </div>
  )
}
```

- [ ] **Step 4: 更新 `PoolTabs.tsx` 并删 `AuctionTable.tsx`**

`frontend/src/components/CenterPool/PoolTabs.tsx`：
- 删除 `import AuctionTable from './AuctionTable'`
- 新增 `import AuctionCompare from './AuctionCompare'`
- tabs 里 `{ key: 'auction', label: '09:25 竞价抢筹', C: AuctionTable }` 改为 `{ key: 'auction', label: '竞价封单', C: AuctionCompare }`

删除文件：`frontend/src/components/CenterPool/AuctionTable.tsx`（`git rm`）。

- [ ] **Step 5: 构建验证**

Run: `cd frontend && npm run build`
Expected: `✓ built`，无 tsc 错误（`AuctionTable` 删除后无引用残留）

- [ ] **Step 6: 提交**

```bash
cd "d:/产品开发/FAT-Radar"
git add backend/app/api/routes_market.py frontend/src/types/market.ts frontend/src/components/CenterPool/AuctionCompare.tsx frontend/src/components/CenterPool/PoolTabs.tsx
git rm frontend/src/components/CenterPool/AuctionTable.tsx
git commit -m "feat: 竞价封单对比 + 首板一字封单前端

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 5: 全量回归

- [ ] **Step 1: 后端全量测试**

Run: `cd backend && python -m pytest -q`
Expected: 全部 passed，无 FAILED

- [ ] **Step 2: 前端构建**

Run: `cd frontend && npm run build`
Expected: `✓ built`

---

## 自审记录

- **Spec 覆盖**：§2 表→Task 1；§3.1/3.2 归档→Task 2；§3.3/3.4 对比与一字→Task 3；§3.5 快照+§4 前端→Task 4；§5 测试→各 Task。
- **类型一致性**：`upsert_auction_seal`/`auction_seal_map`（Task 1）被 Task 2/3 使用，签名一致；`_get_prev_trading_date`（Task 2）被 Task 3 使用；`auction_seal_compare`/`first_board_one_line`（Task 3 写）被 Task 4 快照/前端读，键名一致；前端类型 `AuctionSealCompareItem`/`FirstBoardOneLineItem`（Task 4）与后端字段对齐（`today_seal`/`yesterday_seal`/`diff`/`limit_up_reason`/`seal_money`/`limit_up_time`）。
- **无占位符**：全部步骤含完整代码。
