# DuckDB 盘后归档 + 次日收益本地回测 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 每日盘后把涨停池/封板率/日线归档到 DuckDB，新增 `/api/radar/backtest-v2/local` 从归档本地重算「主线前排 vs 杂毛首板」次日收益胜率。

**Architecture:** 扩展 `DuckDBArchive`（3 张表 + 幂等 upsert/查询）；`MarketJobs.archive_eod` 每日 15:10 归档；`backtest_v2.py` 抽取共用分组 `_group_pool` 与收益累加 `_record_return`，新增 `compute_backtest_v2_local` 读库重算；`main.py` 接线 `app.state.archive` 与 cron。

**Tech Stack:** FastAPI + DuckDB + APScheduler；测试用 pytest + `duckdb.connect(":memory:")` + `fakeredis`。

**验证命令（本仓库约定）：**
- 后端测试：`cd backend && python -m pytest -q`（当前 69 passed，含 1 个 deprecation warning，可忽略）
- 前端构建：`cd frontend && npm run build`（本次前端不改，仍须保持绿）

---

### Task 1: 扩展 `DuckDBArchive`（三表 + upsert/查询）

**Files:**
- Modify: `backend/app/storage/duckdb_archive.py`
- Test: `backend/tests/test_duckdb_archive.py`

- [ ] **Step 1: 写失败测试**

在 `backend/tests/test_duckdb_archive.py` 末尾追加：

```python
def _bar(date, code, open_p, close_p):
    return {"date": date, "thscode": code, "open_price": open_p,
            "high_price": open_p, "low_price": close_p, "close_price": close_p}


def test_daily_bars_upsert_and_bars_map():
    db = DuckDBArchive(":memory:")
    db.upsert_daily_bars([
        _bar("2026-11-10", "600001.SH", 9.8, 10.0),
        _bar("2026-11-11", "600001.SH", 10.3, 10.5),
    ])
    bars = db.bars_map(["2026-11-10", "2026-11-11"])
    assert bars[("2026-11-10", "600001.SH")]["close"] == 10.0
    assert bars[("2026-11-11", "600001.SH")]["open"] == 10.3

    # 幂等：同 (date, thscode) 覆盖而非追加
    db.upsert_daily_bars([_bar("2026-11-10", "600001.SH", 1.0, 2.0)])
    assert db.query("SELECT COUNT(*) FROM daily_bars")[0][0] == 2
    assert db.bars_map(["2026-11-10"])[("2026-11-10", "600001.SH")]["close"] == 2.0


def test_daily_stats_upsert_seal_map_and_has_date():
    db = DuckDBArchive(":memory:")
    assert not db.has_date("2026-11-11")
    db.upsert_daily_stats({"date": "2026-11-11", "seal_rate": 0.72,
                           "limit_up_count": 46, "open_count": 25})
    assert db.has_date("2026-11-11")
    assert db.seal_map()["2026-11-11"] == 0.72
    assert db.stat_dates(10) == ["2026-11-11"]


def test_replace_limit_up_is_idempotent():
    db = DuckDBArchive(":memory:")
    rows = [{"date": "2026-11-10", "thscode": "600001.SH", "name": "x",
             "limit_up_time": "09:40", "reason": "AI", "continue_day_cnt": 1,
             "seal_money": 1e8}]
    db.replace_limit_up("2026-11-10", rows)
    db.replace_limit_up("2026-11-10", rows)  # 再跑一遍不产生重复
    assert db.query("SELECT COUNT(*) FROM limit_up_pool")[0][0] == 1
    assert db.pool_codes("2026-11-10") == ["600001.SH"]
    assert db.pool_rows("2026-11-10")[0]["reason"] == "AI"
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd backend && python -m pytest tests/test_duckdb_archive.py -q`
Expected: FAIL（`DuckDBArchive` 无 `upsert_daily_bars` 等属性）

- [ ] **Step 3: 实现**

用下面的完整内容覆盖 `backend/app/storage/duckdb_archive.py`：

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
        self._conn.execute(
            """
            CREATE TABLE IF NOT EXISTS daily_bars (
                date VARCHAR, thscode VARCHAR,
                open_price DOUBLE, high_price DOUBLE, low_price DOUBLE, close_price DOUBLE,
                PRIMARY KEY (date, thscode)
            )
            """
        )
        self._conn.execute(
            """
            CREATE TABLE IF NOT EXISTS daily_stats (
                date VARCHAR PRIMARY KEY,
                seal_rate DOUBLE, limit_up_count INTEGER, open_count INTEGER
            )
            """
        )

    def append_limit_up(self, rows: list[dict]) -> None:
        self._conn.executemany(
            "INSERT INTO limit_up_pool VALUES (?, ?, ?, ?, ?, ?, ?)",
            [(r["date"], r["thscode"], r["name"], r["limit_up_time"],
              r["reason"], r["continue_day_cnt"], r["seal_money"]) for r in rows],
        )

    def replace_limit_up(self, date: str, rows: list[dict]) -> None:
        """按交易日幂等重建涨停池：先删当日再插。"""
        self._conn.execute("DELETE FROM limit_up_pool WHERE date = ?", [date])
        if rows:
            self.append_limit_up(rows)

    def upsert_daily_bars(self, rows: list[dict]) -> None:
        self._conn.executemany(
            """
            INSERT OR REPLACE INTO daily_bars
            (date, thscode, open_price, high_price, low_price, close_price)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            [(r["date"], r["thscode"], r["open_price"], r["high_price"],
              r["low_price"], r["close_price"]) for r in rows],
        )

    def upsert_daily_stats(self, row: dict) -> None:
        self._conn.execute(
            """
            INSERT OR REPLACE INTO daily_stats
            (date, seal_rate, limit_up_count, open_count)
            VALUES (?, ?, ?, ?)
            """,
            [row["date"], row.get("seal_rate"),
             row.get("limit_up_count"), row.get("open_count")],
        )

    def has_date(self, date: str) -> bool:
        out = self._conn.execute(
            "SELECT COUNT(*) FROM daily_stats WHERE date = ?", [date]
        ).fetchone()
        return bool(out and out[0])

    def stat_dates(self, limit: int) -> list[str]:
        rows = self._conn.execute(
            "SELECT date FROM daily_stats ORDER BY date DESC LIMIT ?", [limit]
        ).fetchall()
        return [r[0] for r in rows]

    def pool_rows(self, date: str) -> list[dict]:
        rows = self._conn.execute(
            "SELECT thscode, name, reason, continue_day_cnt FROM limit_up_pool WHERE date = ?",
            [date],
        ).fetchall()
        return [{"thscode": r[0], "name": r[1], "reason": r[2],
                 "continue_day_cnt": r[3]} for r in rows]

    def pool_codes(self, date: str) -> list[str]:
        rows = self._conn.execute(
            "SELECT thscode FROM limit_up_pool WHERE date = ?", [date]
        ).fetchall()
        return [r[0] for r in rows]

    def bars_map(self, dates: list[str]) -> dict[tuple[str, str], dict]:
        if not dates:
            return {}
        marks = ",".join(["?"] * len(dates))
        rows = self._conn.execute(
            f"SELECT date, thscode, open_price, close_price FROM daily_bars WHERE date IN ({marks})",
            dates,
        ).fetchall()
        return {(r[0], r[1]): {"open": r[2], "close": r[3]} for r in rows}

    def seal_map(self) -> dict[str, float]:
        rows = self._conn.execute("SELECT date, seal_rate FROM daily_stats").fetchall()
        return {r[0]: r[1] for r in rows if r[1] is not None}

    def query(self, sql: str):
        return self._conn.execute(sql).fetchall()

    def close(self) -> None:
        self._conn.close()

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()
```

- [ ] **Step 4: 跑测试确认通过**

Run: `cd backend && python -m pytest tests/test_duckdb_archive.py -q`
Expected: PASS（含原有 `test_append_and_query_limit_up`）

- [ ] **Step 5: 提交**

```bash
cd "d:/产品开发/FAT-Radar"
git add backend/app/storage/duckdb_archive.py backend/tests/test_duckdb_archive.py
git commit -m "feat: DuckDB 归档三表 + 幂等 upsert/查询

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 2: 抽取共用分组 `_group_pool` 与收益累加 `_record_return`

纯重构，不改行为；用现有 `test_backtest_v2.py` 做回归。

**Files:**
- Modify: `backend/app/services/backtest_v2.py`
- Modify: `backend/app/services/sector_aggregator.py`（类型提示收窄）
- Test: `backend/tests/test_backtest_v2.py`（回归，不新增）

- [ ] **Step 1: 重构 `backtest_v2.py`**

在 `backend/app/services/backtest_v2.py` 顶部 `from __future__ import annotations` 之后加：

```python
from dataclasses import dataclass
```

在 `MAX_CAP`/`MIN_NOISE_CAP` 常量附近，新增 `PoolRow` 与两个共用函数（`_new_acc` 之后、`_day_ms` 之前）：

```python
@dataclass
class PoolRow:
    """轻量涨停池条目，仅含分组所需字段；本地回测从归档还原。"""
    thscode: str
    limit_up_reason: str | None
    continue_day_cnt: int


def _group_pool(items, float_cap: dict) -> tuple[list[str], list[str]]:
    """按主线 Top3 + 连板数 + 市值分组，返回 (主线前排, 杂毛首板) 代码列表。

    items 仅需 .thscode / .continue_day_cnt / .limit_up_reason 属性。
    """
    sectors = aggregate_sectors(items)
    top3 = {s["name"] for s in sectors[:3]}
    main_codes: list[str] = []
    noise_codes: list[str] = []
    for it in items:
        cap = float_cap.get(it.thscode)
        if cap is None:
            continue
        in_mainline = bool(set(split_reason(it.limit_up_reason)) & top3)
        if it.continue_day_cnt >= 3 and cap < MAX_CAP and in_mainline:
            main_codes.append(it.thscode)
        elif it.continue_day_cnt == 1 and cap > MIN_NOISE_CAP and not in_mainline:
            noise_codes.append(it.thscode)
    return main_codes, noise_codes


def _record_return(accs: list[dict], close_d, open_d1, close_d1) -> None:
    """把一条样本的次日竞价/收盘收益累加进各分组累计器。"""
    if close_d is None or open_d1 is None or close_d1 is None or close_d == 0:
        return
    open_ret = (open_d1 - close_d) / close_d
    close_ret = (close_d1 - close_d) / close_d
    for acc in accs:
        acc["sample_count"] += 1
        acc["sum_open"] += open_ret
        acc["sum_close"] += close_ret
        if open_ret < 0:
            acc["gap_down"] += 1
        if close_ret < 0:
            acc["down"] += 1
```

把 `_collect_returns` 里的累加循环替换为 `_record_return`（删掉手写累加）。原函数体中间这段：

```python
            if close_d is None or open_d1 is None or close_d1 is None:
                continue
            if close_d == 0:
                continue
            open_ret = (open_d1 - close_d) / close_d
            close_ret = (close_d1 - close_d) / close_d
            for acc in accs:
                acc["sample_count"] += 1
                acc["sum_open"] += open_ret
                acc["sum_close"] += close_ret
                if open_ret < 0:
                    acc["gap_down"] += 1
                if close_ret < 0:
                    acc["down"] += 1
```

改为：

```python
            _record_return(list(accs), close_d, open_d1, close_d1)
```

（`list(accs)` 是因为 `accs` 是 `*accs` 元组。）

把 `compute_backtest_v2` 里的内联分组（原第 167-183 行）替换为调用 `_group_pool`：

```python
        items = [LimitUpPoolItem(**it) for it in raw_items
                 if isinstance(it, dict) and it.get("thscode")]
        main_codes, noise_codes = _group_pool(items, float_cap)
```

（删除原 `sectors = aggregate_sectors(items)`、`top3 = ...`、`main_codes = []`、`noise_codes = []` 及 for 循环。）

- [ ] **Step 2: 收窄 `aggregate_sectors` 类型提示**

在 `backend/app/services/sector_aggregator.py`：
- 删除顶部 `from app.models.schemas import LimitUpPoolItem`
- 把签名 `def aggregate_sectors(pool: list[LimitUpPoolItem]) -> list[dict]:` 改为 `def aggregate_sectors(pool) -> list[dict]:`，docstring 补一句「入参仅需 `.limit_up_reason` 属性」。

- [ ] **Step 3: 跑回归测试**

Run: `cd backend && python -m pytest tests/test_backtest_v2.py -q`
Expected: PASS（4 个用例全绿，证明重构未改行为）

- [ ] **Step 4: 提交**

```bash
cd "d:/产品开发/FAT-Radar"
git add backend/app/services/backtest_v2.py backend/app/services/sector_aggregator.py
git commit -m "refactor: 抽取 _group_pool/_record_return 供本地回测复用

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 3: 本地回测 `compute_backtest_v2_local`

**Files:**
- Modify: `backend/app/services/backtest_v2.py`
- Test: `backend/tests/test_backtest_v2.py`

- [ ] **Step 1: 写失败测试**

在 `backend/tests/test_backtest_v2.py` 顶部加导入：

```python
from app.storage.duckdb_archive import DuckDBArchive
from app.services.backtest_v2 import compute_backtest_v2_local
```

文件末尾追加：

```python
def _build_local_archive():
    db = DuckDBArchive(":memory:")
    db.replace_limit_up("2026-11-10", [
        {"date": "2026-11-10", "thscode": MAIN_CODE, "name": "主线票",
         "limit_up_time": "09:30", "reason": "AI", "continue_day_cnt": 3, "seal_money": 1e8},
        {"date": "2026-11-10", "thscode": "600003.SH", "name": "填充1",
         "limit_up_time": "09:31", "reason": "AI", "continue_day_cnt": 2, "seal_money": 1e8},
        {"date": "2026-11-10", "thscode": "600004.SH", "name": "填充2",
         "limit_up_time": "09:32", "reason": "机器人", "continue_day_cnt": 1, "seal_money": 1e8},
        {"date": "2026-11-10", "thscode": "600005.SH", "name": "填充3",
         "limit_up_time": "09:33", "reason": "算力", "continue_day_cnt": 1, "seal_money": 1e8},
        {"date": "2026-11-10", "thscode": NOISE_CODE, "name": "杂毛票",
         "limit_up_time": "09:34", "reason": "白酒", "continue_day_cnt": 1, "seal_money": 1e8},
    ])
    db.upsert_daily_bars([
        {"date": "2026-11-10", "thscode": MAIN_CODE, "open_price": 9.8, "high_price": 10.0, "low_price": 9.7, "close_price": 10.0},
        {"date": "2026-11-11", "thscode": MAIN_CODE, "open_price": 10.3, "high_price": 10.6, "low_price": 10.2, "close_price": 10.5},
        {"date": "2026-11-10", "thscode": NOISE_CODE, "open_price": 19.0, "high_price": 20.0, "low_price": 18.9, "close_price": 20.0},
        {"date": "2026-11-11", "thscode": NOISE_CODE, "open_price": 19.6, "high_price": 19.8, "low_price": 18.9, "close_price": 19.0},
    ])
    # 两个交易日都要入 daily_stats，才能形成 (D, D1) 对
    db.upsert_daily_stats({"date": "2026-11-10", "seal_rate": 0.5, "limit_up_count": 5, "open_count": 1})
    db.upsert_daily_stats({"date": "2026-11-11", "seal_rate": 0.8, "limit_up_count": 5, "open_count": 1})
    return db


def test_compute_backtest_v2_local_groups():
    result = compute_backtest_v2_local(_build_local_archive(), FLOAT_CAP, days=30)

    mainline = result["mainline"]
    assert mainline["sample_count"] == 1
    assert abs(mainline["avg_open_return"] - 0.03) < 1e-9
    assert abs(mainline["avg_close_return"] - 0.05) < 1e-9
    assert mainline["gap_down_ratio"] == 0.0
    assert mainline["down_ratio"] == 0.0

    noise = result["noise"]
    assert noise["sample_count"] == 1
    assert abs(noise["avg_open_return"] - (-0.02)) < 1e-9
    assert abs(noise["avg_close_return"] - (-0.05)) < 1e-9
    assert noise["gap_down_ratio"] == 1.0
    assert noise["down_ratio"] == 1.0


def test_compute_backtest_v2_local_by_seal():
    result = compute_backtest_v2_local(_build_local_archive(), FLOAT_CAP, days=30)
    by_seal = result["by_seal"]
    strong = next(s for s in by_seal if s["label"] == "强市")
    assert strong["days"] == 1
    assert strong["mainline"]["sample_count"] == 1
    assert abs(strong["mainline"]["avg_close_return"] - 0.05) < 1e-9
    assert strong["noise"]["down_ratio"] == 1.0
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd backend && python -m pytest tests/test_backtest_v2.py -q`
Expected: FAIL（`compute_backtest_v2_local` 未定义）

- [ ] **Step 3: 实现**

在 `backend/app/services/backtest_v2.py` 末尾追加：

```python
def _accumulate(bars: dict, d: str, d1: str, codes: list[str], accs: list[dict]) -> None:
    for code in codes:
        b_d = bars.get((d, code))
        b_d1 = bars.get((d1, code))
        if not b_d or not b_d1:
            continue
        _record_return(accs, b_d["close"], b_d1["open"], b_d1["close"])


def compute_backtest_v2_local(archive, float_cap: dict, days: int) -> dict:
    """从 DuckDB 归档本地重算「主线前排 vs 杂毛首板」次日收益。

    交易日历取自 daily_stats（归档每天都有），样本价格取自 daily_bars，
    无需任何实时 API 调用。
    """
    dates = sorted(archive.stat_dates(days))
    seal_map = archive.seal_map()

    mainline = _new_acc()
    noise = _new_acc()
    strong_mainline = _new_acc()
    strong_noise = _new_acc()
    weak_mainline = _new_acc()
    weak_noise = _new_acc()
    strong_days: set[str] = set()
    weak_days: set[str] = set()

    for idx in range(len(dates) - 1):
        d = dates[idx]
        d1 = dates[idx + 1]
        pool = [PoolRow(thscode=r["thscode"], limit_up_reason=r["reason"],
                        continue_day_cnt=r["continue_day_cnt"])
                for r in archive.pool_rows(d)]
        if not pool:
            continue
        main_codes, noise_codes = _group_pool(pool, float_cap)

        seal = seal_map.get(d1)
        if seal is not None and seal >= SEAL_STRONG:
            seg = "strong"
            strong_days.add(d1)
        elif seal is not None and seal >= 0:
            seg = "weak"
            weak_days.add(d1)
        else:
            seg = None

        bars = archive.bars_map([d, d1])
        main_accs = [mainline]
        noise_accs = [noise]
        if seg == "strong":
            main_accs.append(strong_mainline)
            noise_accs.append(strong_noise)
        elif seg == "weak":
            main_accs.append(weak_mainline)
            noise_accs.append(weak_noise)

        _accumulate(bars, d, d1, main_codes, main_accs)
        _accumulate(bars, d, d1, noise_codes, noise_accs)

    return {
        "days": days,
        "mainline": _agg(mainline),
        "noise": _agg(noise),
        "by_seal": [
            {"label": "强市", "seal_ge": SEAL_STRONG, "days": len(strong_days),
             "mainline": _agg(strong_mainline), "noise": _agg(strong_noise)},
            {"label": "弱市", "seal_lt": SEAL_STRONG, "days": len(weak_days),
             "mainline": _agg(weak_mainline), "noise": _agg(weak_noise)},
        ],
    }
```

- [ ] **Step 4: 跑测试确认通过**

Run: `cd backend && python -m pytest tests/test_backtest_v2.py -q`
Expected: PASS（新增 2 个 + 原有 4 个 = 6 个全绿）

- [ ] **Step 5: 提交**

```bash
cd "d:/产品开发/FAT-Radar"
git add backend/app/services/backtest_v2.py backend/tests/test_backtest_v2.py
git commit -m "feat: 从 DuckDB 归档本地重算次日收益回测

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 4: 盘后归档任务 `archive_eod`

**Files:**
- Modify: `backend/app/schedulers/market_jobs.py`
- Test: `backend/tests/test_market_jobs.py`

- [ ] **Step 1: 写失败测试**

在 `backend/tests/test_market_jobs.py` 顶部加导入：

```python
from app.storage.duckdb_archive import DuckDBArchive
from app.schedulers.market_jobs import _day_ms
```

文件末尾追加：

```python
class ArchiveFakeClient:
    """按 path + date_ms 分发，供 archive_eod 测试。"""
    def __init__(self):
        self.calls = []

    async def get(self, path, **kw):
        params = kw.get("params") or {}
        self.calls.append((path, params))
        if "limit-up-ladder" in path:
            return {"window": {"date_list": ["2026-11-11", "2026-11-10"]}}
        if "limit-up-pool" in path:
            if params.get("date_ms") == _day_ms("2026-11-11"):
                return {"pagination": {"total": 2}, "item": [
                    {"thscode": "600001.SH", "name": "主线票", "limit_up_time": "09:30",
                     "limit_up_reason": "AI", "continue_day_cnt": 2, "seal_money": 1e8},
                    {"thscode": "600002.SH", "name": "杂毛票", "limit_up_time": "09:31",
                     "limit_up_reason": "白酒", "continue_day_cnt": 1, "seal_money": 1e8},
                ]}
            if params.get("date_ms") == _day_ms("2026-11-10"):
                return {"pagination": {"total": 1}, "item": [
                    {"thscode": "600003.SH", "name": "昨板", "limit_up_time": "09:32",
                     "limit_up_reason": "AI", "continue_day_cnt": 1, "seal_money": 1e8},
                ]}
            return {"pagination": {"total": 0}, "item": []}
        if "limit-up-statistics" in path:
            return {"seal_rate": 0.72, "limit_up_stock_count": 2, "open_stock_count": 1}
        if "historical-batch" in path:
            start = params["start"]
            codes = params["thscodes"].split(",")
            return {"item": [
                {"thscode": c, "item": [
                    {"date_ms": start, "open_price": 10.0, "high_price": 10.1,
                     "low_price": 9.9, "close_price": 10.0},
                    {"date_ms": start + 86_400_000, "open_price": 10.2, "high_price": 10.5,
                     "low_price": 10.1, "close_price": 10.4},
                ]} for c in codes
            ]}
        return None


async def test_archive_eod_persists_pool_stats_bars():
    cache = RedisCache(fakeredis.FakeRedis())
    archive = DuckDBArchive(":memory:")
    jobs = MarketJobs(client=ArchiveFakeClient(), cache=cache, ws=FakeWS(),
                      cfg=None, archive=archive)
    await jobs.archive_eod()

    assert archive.pool_codes("2026-11-11") == ["600001.SH", "600002.SH"]
    assert archive.seal_map()["2026-11-11"] == 0.72
    bars = archive.bars_map(["2026-11-10", "2026-11-11"])
    for c in ("600001.SH", "600002.SH", "600003.SH"):
        assert ("2026-11-11", c) in bars   # 掉出池的 600003 也要有 D+1 日线
        assert ("2026-11-10", c) in bars


async def test_archive_eod_is_idempotent():
    cache = RedisCache(fakeredis.FakeRedis())
    archive = DuckDBArchive(":memory:")
    client = ArchiveFakeClient()
    jobs = MarketJobs(client=client, cache=cache, ws=FakeWS(), cfg=None, archive=archive)
    await jobs.archive_eod()
    calls = len(client.calls)
    await jobs.archive_eod()
    assert len(client.calls) == calls  # 第二次直接短路，不再请求
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd backend && python -m pytest tests/test_market_jobs.py -q -k archive_eod`
Expected: FAIL（`MarketJobs` 无 `archive` 参数 / `archive_eod` 不存在）

- [ ] **Step 3: 实现**

`backend/app/schedulers/market_jobs.py` 顶部导入区：

把 `from datetime import timedelta` 改为 `from datetime import datetime, timedelta`；
把 `from app.core.config import Settings, detect_phase, now_cn` 改为 `from app.core.config import CN_TZ, Settings, detect_phase, now_cn`。

`__init__` 增加 `archive` 参数：

```python
    def __init__(self, client, cache: RedisCache, ws, cfg: Settings | None, archive=None):
        self._client = client
        self._cache = cache
        self._ws = ws
        self._cfg = cfg or Settings()
        self._archive = archive
```

在类内新增三个方法（放在 `daily_dict_load` 之后、`tick_high` 之前）：

```python
    async def _fetch_pool_all(self, date_ms: int) -> list[dict]:
        """分页拉全指定交易日涨停池（不过滤 ST，与 backtest_v2 一致）。"""
        all_items: list[dict] = []
        page = 1
        while True:
            data = await self._fetch("/api/a-share/special-data/limit-up-pool",
                                     params={"date_ms": date_ms, "page": page, "size": 200})
            if not isinstance(data, dict):
                break
            items = data.get("item", []) or []
            all_items.extend(items)
            total = (data.get("pagination") or {}).get("total", 0)
            if page * 200 >= total:
                break
            page += 1
        return all_items

    async def _archive_bars(self, codes: list[str], d_ms: int, d1_ms: int) -> None:
        end_ms = d1_ms + 86_400_000
        rows: list[dict] = []
        for i in range(0, len(codes), 10):
            batch = codes[i:i + 10]
            data = await self._fetch("/api/a-share/prices/historical-batch",
                                     params={"thscodes": ",".join(batch), "interval": "1d",
                                             "start": d_ms, "end": end_ms, "adjust": "none"})
            if not isinstance(data, dict):
                continue
            for stock in (data.get("item", []) or []):
                if not isinstance(stock, dict):
                    continue
                code = stock.get("thscode")
                for b in (stock.get("item", []) or []):
                    if not isinstance(b, dict):
                        continue
                    date = _ms_to_date(b.get("date_ms"))
                    if date is None:
                        continue
                    rows.append({
                        "date": date, "thscode": code,
                        "open_price": b.get("open_price"),
                        "high_price": b.get("high_price"),
                        "low_price": b.get("low_price"),
                        "close_price": b.get("close_price"),
                    })
        if rows:
            self._archive.upsert_daily_bars(rows)

    async def archive_eod(self) -> None:
        """盘后归档：当日涨停池 + 封板率 + (当日池 ∪ 前一日池) 日线。幂等可重入。"""
        if self._archive is None:
            return
        ladder = await self._fetch("/api/a-share/special-data/limit-up-ladder")
        date_list = [d for d in ((ladder or {}).get("window") or {}).get("date_list", []) if d]
        if len(date_list) < 2:
            return
        d1, d = date_list[0], date_list[1]
        if self._archive.has_date(d1):
            return

        d1_ms, d_ms = _day_ms(d1), _day_ms(d)

        d1_pool = await self._fetch_pool_all(d1_ms)
        self._archive.replace_limit_up(d1, _pool_rows(d1, d1_pool))

        stats = await self._fetch("/api/a-share/special-data/limit-up-statistics",
                                  params={"date": d1})
        if isinstance(stats, dict):
            self._archive.upsert_daily_stats({
                "date": d1,
                "seal_rate": stats.get("seal_rate"),
                "limit_up_count": stats.get("limit_up_stock_count"),
                "open_count": stats.get("open_stock_count"),
            })

        # 前一日池：归档优先；缺失则补归档（首次运行/漏归档自愈）
        d_codes = self._archive.pool_codes(d)
        if not d_codes:
            d_pool = await self._fetch_pool_all(d_ms)
            self._archive.replace_limit_up(d, _pool_rows(d, d_pool))
            d_codes = [it.get("thscode") for it in d_pool if it.get("thscode")]
        d1_codes = [it.get("thscode") for it in d1_pool if it.get("thscode")]

        union = list(dict.fromkeys(d_codes + d1_codes))
        await self._archive_bars(union, d_ms, d1_ms)
```

在文件末尾（`_as_model` 之后）加模块级辅助函数：

```python
def _pool_rows(date: str, items: list[dict]) -> list[dict]:
    return [{
        "date": date,
        "thscode": it.get("thscode"),
        "name": it.get("name"),
        "limit_up_time": it.get("limit_up_time"),
        "reason": it.get("limit_up_reason"),
        "continue_day_cnt": it.get("continue_day_cnt"),
        "seal_money": it.get("seal_money"),
    } for it in items if it.get("thscode")]


def _day_ms(d: str) -> int:
    return int(datetime.strptime(d, "%Y-%m-%d").replace(tzinfo=CN_TZ).timestamp() * 1000)


def _ms_to_date(ms) -> str | None:
    if not isinstance(ms, (int, float)):
        return None
    return datetime.fromtimestamp(ms / 1000, tz=CN_TZ).strftime("%Y-%m-%d")
```

- [ ] **Step 4: 跑测试确认通过**

Run: `cd backend && python -m pytest tests/test_market_jobs.py -q`
Expected: PASS（新增 2 个 + 原有全绿）

- [ ] **Step 5: 提交**

```bash
cd "d:/产品开发/FAT-Radar"
git add backend/app/schedulers/market_jobs.py backend/tests/test_market_jobs.py
git commit -m "feat: 盘后归档任务 archive_eod（涨停池/封板率/日线）

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 5: 接线 `main.py` + 路由 `/api/radar/backtest-v2/local`

**Files:**
- Modify: `backend/app/main.py`
- Modify: `backend/app/api/routes_backtest.py`
- Test: `backend/tests/test_backtest_v2.py`

- [ ] **Step 1: 写失败测试**

在 `backend/tests/test_backtest_v2.py` 末尾追加：

```python
from fastapi.testclient import TestClient


def test_backtest_v2_local_route():
    cache = RedisCache(fakeredis.FakeRedis())
    cache.set_json("float_cap", FLOAT_CAP)
    archive = _build_local_archive()
    app = create_app(cache=cache, archive=archive)
    client = TestClient(app)

    resp = client.get("/api/radar/backtest-v2/local?days=30")
    assert resp.status_code == 200
    body = resp.json()
    assert body["mainline"]["sample_count"] == 1
    assert body["noise"]["sample_count"] == 1


def test_backtest_v2_local_route_503_without_archive():
    cache = RedisCache(fakeredis.FakeRedis())
    app = create_app(cache=cache)  # 未传 archive
    resp = TestClient(app).get("/api/radar/backtest-v2/local?days=30")
    assert resp.status_code == 503
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd backend && python -m pytest tests/test_backtest_v2.py -q -k local`
Expected: FAIL（404 或 503 逻辑缺失）

- [ ] **Step 3: 实现路由**

`backend/app/api/routes_backtest.py`：

- 把 `from fastapi import APIRouter, Request` 改为 `from fastapi import APIRouter, HTTPException, Request`
- 加导入 `from app.services.backtest_v2 import compute_backtest_v2_local`
- 在 `backtest_v2` 路由之后追加：

```python
@router.get("/api/radar/backtest-v2/local")
async def backtest_v2_local(request: Request, days: int = 30):
    days = max(1, min(days, 30))
    archive = request.app.state.archive
    if archive is None:
        raise HTTPException(status_code=503, detail="归档未启用")
    float_cap = request.app.state.cache.get_json("float_cap") or {}
    return compute_backtest_v2_local(archive, float_cap, days)
```

- [ ] **Step 4: 实现 `main.py` 接线**

`backend/app/main.py`：

- 加导入 `from app.storage.duckdb_archive import DuckDBArchive`
- `create_app` 签名改为：

```python
def create_app(cache: RedisCache | None = None, archive: DuckDBArchive | None = None,
               start_scheduler: bool = False) -> FastAPI:
```

- 在 lifespan 的 `if start_scheduler:` 块里，`MarketJobs(...)` 构造加 `archive=app.state.archive`；在 `scheduler.add_job(jobs.build_full_float_cap, "cron", hour=9, minute=25)` 之后加：

```python
                scheduler.add_job(jobs.archive_eod, "cron", hour=15, minute=10, day_of_week="mon-fri")
```

- lifespan 的 `finally` 块，在 `app.state.cache.close()` 之后加：

```python
            if app.state.archive is not None:
                app.state.archive.close()
```

- 在 `create_app` 主体（`app.state.ths = ...` 之后、`app.include_router(...)` 之前）加：

```python
    if archive is None and start_scheduler:
        archive = DuckDBArchive(settings.duckdb_path)
    app.state.archive = archive
```

- [ ] **Step 5: 跑测试确认通过**

Run: `cd backend && python -m pytest -q`
Expected: 全绿（原 69 + 新增约 9 = 78 passed 上下）

- [ ] **Step 6: 提交**

```bash
cd "d:/产品开发/FAT-Radar"
git add backend/app/main.py backend/app/api/routes_backtest.py backend/tests/test_backtest_v2.py
git commit -m "feat: 挂载 /api/radar/backtest-v2/local 与盘后归档 cron

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 6: 全量回归 + 前端构建

- [ ] **Step 1: 后端全量测试**

Run: `cd backend && python -m pytest -q`
Expected: 全部 passed，无 FAILED（warnings 可忽略）

- [ ] **Step 2: 前端构建（确认未破坏）**

Run: `cd frontend && npm run build`
Expected: `✓ built`，无 tsc 错误

- [ ] **Step 3: 提交（如有文档更新）**

本轮无前端改动则不提交；若 `docs` 有改动：

```bash
cd "d:/产品开发/FAT-Radar"
git add -A docs/
git commit -m "docs: 更新盘后归档实现说明

Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

## 自审记录

- **Spec 覆盖**：§2 数据模型→Task 1；§5 共用分组→Task 2；§4 本地回测→Task 3；§3 归档任务→Task 4；§6 路由接线→Task 5；§9 测试→各任务 Step；§7 前端（可选）→本轮跳过，如需再单独立项。
- **类型一致性**：`PoolRow`/`_group_pool`/`_record_return`/`_accumulate`/`compute_backtest_v2_local` 在 Task 2/3 定义、Task 5 路由使用，命名一致；`DuckDBArchive` 方法 `stat_dates/pool_rows/pool_codes/bars_map/seal_map/has_date/replace_limit_up/upsert_daily_bars/upsert_daily_stats` 在 Task 1 定义、Task 3/4 使用，签名一致；`MarketJobs(..., archive=...)` 与 `_day_ms` 在 Task 4 定义、Task 5 与测试使用，一致。
- **无占位符**：全部步骤含完整代码。
