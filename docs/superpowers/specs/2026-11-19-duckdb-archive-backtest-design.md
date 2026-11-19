# THS 短线雷达 · DuckDB 盘后归档 + 次日收益本地回测设计

- 日期：2026-11-19
- 状态：设计稿（待实现）
- 目标：把「次日收益胜率回测」（backtest_v2）从实时调 API 改为**读 DuckDB 归档数据**，省 API 请求、历史可累积。
- 关联文档：[backtest-v2 设计](./2026-11-16-ths-backtest-v2-design.md)、[MVP 设计](./2026-11-16-ths-short-term-radar-mvp-design.md)、[prd.md](../../../prd.md)

---

## 1. 现状与缺口

现有 `compute_backtest_v2(client, float_cap, days)`（[backtest_v2.py](../../../backend/app/services/backtest_v2.py)）每算一个 `(D, D+1)` 交易日对，需要三样实时数据：

1. **D 日涨停池** `limit-up-pool?date_ms=D` —— 分组样本 + 主线判定；
2. **D+1 日封板率** `limit-up-statistics?date=D1` —— 强/弱市分段（`by_seal`）；
3. **每只样本的 D 收盘、D+1 开/收盘** `prices/historical-batch` —— 次日收益。

全程实时调 API（30 天约 180 次请求），结果只缓存 Redis（TTL 24h），**不落库**。

缺口：`duckdb_archive.py` 已有一个 `limit_up_pool` 表 + `append_limit_up`，但**未接入调度器**，也没有价格/封板率归档，无法支持本地回测。

---

## 2. 数据模型（DuckDB 三张表）

复用并扩展 [duckdb_archive.py](../../../backend/app/storage/duckdb_archive.py) 的 `DuckDBArchive`。

```sql
-- 已存在，保持不变（归档时按 date 幂等重建）
CREATE TABLE IF NOT EXISTS limit_up_pool (
    date VARCHAR, thscode VARCHAR, name VARCHAR, limit_up_time VARCHAR,
    reason VARCHAR, continue_day_cnt INTEGER, seal_money DOUBLE
);

-- 新增：每日日线（次日收益所需的价格源）
CREATE TABLE IF NOT EXISTS daily_bars (
    date VARCHAR, thscode VARCHAR,
    open_price DOUBLE, high_price DOUBLE, low_price DOUBLE, close_price DOUBLE,
    PRIMARY KEY (date, thscode)
);

-- 新增：每日情绪统计（by_seal 分段所需的封板率）
CREATE TABLE IF NOT EXISTS daily_stats (
    date VARCHAR PRIMARY KEY,
    seal_rate DOUBLE, limit_up_count INTEGER, open_count INTEGER
);
```

写入方式：`limit_up_pool` 用「先 `DELETE WHERE date=?` 再 `INSERT`」保证幂等；`daily_bars`/`daily_stats` 用 `INSERT OR REPLACE`。

> 分组所需字段（`thscode`/`continue_day_cnt`/`limit_up_reason`）已全部包含在 `limit_up_pool` 中，**无需扩展该表**。

---

## 3. 归档任务 `archive_eod`（每日盘后一次）

触发：APScheduler cron，`15:10`，周一至周五（`day_of_week="mon-fri"`），可配置。节假日无新交易日时靠幂等检查自动跳过。

流程（`D1` = 最近已收盘交易日，`D` = 其前一交易日，取自 `limit-up-ladder.window.date_list`）：

1. **幂等短路**：若 `daily_stats` 已含 `D1`，直接 return。
2. **归档涨停池**：分页拉全 `limit-up-pool?date_ms=D1` → 写 `limit_up_pool`。
3. **归档情绪**：`limit-up-statistics?date=D1` → 写 `daily_stats`（`seal_rate` 等）。
4. **取前一日池代码**：`SELECT thscode FROM limit_up_pool WHERE date=D`；若为空（首次运行/漏归档）则回退 API `limit-up-pool?date_ms=D`。
5. **归档日线**：`union_codes = D池 ∪ D1池`，分批（≤10）调 `historical-batch?interval=1d&start=D_ms&end=D1_ms+1天&adjust=none`，把 **D 的 close** 与 **D1 的 open/close** 一并写 `daily_bars`（`INSERT OR REPLACE`）。

> 关键点：必须把「**掉出涨停池的股票**」在 D+1 的价格也归档，否则无法测「杂毛首板次日核按钮」——这正是 step 5 取「D池 ∪ D1池」的原因。K 线字段是 `open/high/low/close`（无 `prev_close`），故 D 收盘价要单独落库。

位置：作为 `MarketJobs` 的新方法 `archive_eod()`，复用 `_fetch_pool` / 分页逻辑。

---

## 4. 本地回测 `compute_backtest_v2_local`

新函数放 [backtest_v2.py](../../../backend/app/services/backtest_v2.py)（或独立 `backtest_v2_local.py`），输入 `(archive, float_cap, days)`：

1. `SELECT DISTINCT date FROM limit_up_pool ORDER BY date DESC LIMIT days` → `trading = sorted(dates)`。
2. `seal_map` 从 `daily_stats` 读。
3. 对每个相邻 `(D, D1)`：
   - 从 `limit_up_pool WHERE date=D` 还原轻量条目（`thscode`/`continue_day_cnt`/`reason`）；
   - **共用分组**（抽取 `_group_pool`，见 §5）得 `main_codes`/`noise_codes`；
   - 从 `daily_bars WHERE date IN (D, D1)` 取 `close_d`/`open_d1`/`close_d1`，缺失则跳过该样本；
   - 累加次日竞价/收盘收益、低开率、收阴率；
   - `by_seal` 分段用 `seal_map[D1]`。
4. 输出结构与现有 `compute_backtest_v2` **完全一致**：

```json
{
  "days": 30,
  "mainline": { "sample_count": 45, "avg_open_return": 0.031, "avg_close_return": 0.025, "gap_down_ratio": 0.18, "down_ratio": 0.22 },
  "noise":    { "sample_count": 88, "avg_open_return": -0.012, "avg_close_return": -0.028, "gap_down_ratio": 0.55, "down_ratio": 0.63 },
  "by_seal": [
    { "label": "强市", "seal_ge": 0.7, "days": 8,  "mainline": {...}, "noise": {...} },
    { "label": "弱市", "seal_lt": 0.7, "days": 20, "mainline": {...}, "noise": {...} }
  ]
}
```

---

## 5. 分组逻辑共用（防漂移）

把现有 `compute_backtest_v2` 里的分组循环抽成共用函数：

```python
def _group_pool(items, float_cap):
    # items: 仅需 thscode / continue_day_cnt / limit_up_reason 属性的轻量对象
    sectors = aggregate_sectors(items)          # 仅用 .limit_up_reason
    top3 = {s["name"] for s in sectors[:3]}
    main_codes, noise_codes = [], []
    for it in items:
        cap = float_cap.get(it.thscode)
        if cap is None:
            continue
        in_mainline = bool(set(split_reason(it.limit_up_reason)) & top3)
        if it.continue_day_cnt >= 3 and cap < 50亿 and in_mainline:
            main_codes.append(it.thscode)
        elif it.continue_day_cnt == 1 and cap > 100亿 and not in_mainline:
            noise_codes.append(it.thscode)
    return main_codes, noise_codes
```

API 版与本地版共用，`aggregate_sectors` 类型收窄为只读 Protocol（仅 `.limit_up_reason`），保证两版分组规则永不漂移。

---

## 6. 路由与接线

- 新端点：`GET /api/radar/backtest-v2/local?days=30`（`routes_backtest.py`），读 `request.app.state.archive`。
  - `archive` 为 `None`（如测试/未开归档）→ 返回 `503 {"detail": "归档未启用"}`。
  - 本地计算快，不设 Redis 缓存；`days` 夹到 `1..30`（与 `backtest-v2` 一致）。
- `main.py`：
  - `create_app(cache=None, archive=None, start_scheduler=False)` 增加可选 `archive` 参数；
  - `start_scheduler=True` 时若无 `archive` 则 `DuckDBArchive(settings.duckdb_path)`，挂到 `app.state.archive`，`lifespan` finally 里 `close()`；
  - 传给 `MarketJobs(..., archive=...)`；
  - 新增 cron：`scheduler.add_job(jobs.archive_eod, "cron", hour=15, minute=10, day_of_week="mon-fri")`。
- 保留现有 `GET /api/radar/backtest-v2`（实时 API 版）作为**回填/兜底**与首日历史来源。

---

## 7. 前端（可选、最小改动）

[BacktestV2Cards.tsx](../../../frontend/src/components/BacktestV2Cards.tsx) 增加「数据源」切换：**实时 API（默认）** ↔ **本地归档**。本地归档历史不足（`sample_count == 0`）时显示「归档历史积累中」。此项为可选，若本次不做则仅落后端端点。

---

## 8. 错误处理与降级

- `archive_eod` 任一步失败：捕获异常、`print` 日志、整体跳过本次（下次交易日重跑，幂等保证可重入）。单日归档失败不阻塞盘中轮询。
- `compute_backtest_v2_local`：DuckDB 缺某日数据（未归档）→ 该 `(D,D1)` 对跳过；全空则返回 `sample_count=0` 的骨架结果。
- DuckDB 打开失败：`archive_eod` 直接跳过并告警；不影响 Redis/盘中链路。

---

## 9. 测试策略

- `duckdb_archive.py`：新增 `daily_bars`/`daily_stats` 建表与 upsert 幂等测试（沿用 `:memory:`）。
- `archive_eod`：用 FakeClient 返回 ladder / 涨停池 / 统计 / 历史 K 线，断言三张表落库正确、`union_codes` 覆盖掉出池标的、二次运行幂等。
- `compute_backtest_v2_local`：构造内存 DuckDB 塞入两天池 + 日线 + 封板率，断言 `mainline`/`noise`/`by_seal` 与手工计算一致，且与 `compute_backtest_v2`（同 FakeClient）结果相等。
- 路由：`create_app(archive=:memory:)` 测 `/api/radar/backtest-v2/local` 200；`archive=None` 测 503。
- 回归：现有 69 测试全绿。

---

## 10. 限制与假设（诚实标注）

1. **历史从部署日起积累**：DuckDB 只有部署后的数据，部署前的历史仍需实时 API 版 `backtest-v2` 回填（或一次性脚本回填）。
2. **市值仍是当前值**：分组沿用 Redis `float_cap`（9:25 建的全市场当前市值）代理历史市值，偏差同现有 backtest_v2。
3. **不复权价格**：`adjust=none`，除权除息日次日收益有误差（同现有实现）。
4. **归档时效**：15:10 落库，盘中不回填当日；回测不覆盖当日未收盘数据。

---

## 11. 实现顺序

1. `duckdb_archive.py` 扩展两表 + upsert 方法 + 测试。
2. `backtest_v2.py` 抽取 `_group_pool` + 新增 `compute_backtest_v2_local` + 测试。
3. `market_jobs.py` 新增 `archive_eod` + 测试。
4. `main.py` 接线 `app.state.archive` + cron + `routes_backtest.py` 新端点 + 测试。
5. （可选）前端数据源切换。
6. 全量回归 + 构建。
