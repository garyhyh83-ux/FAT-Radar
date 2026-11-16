# THS 短线雷达 · Phase 2 增强实施计划

> **For agentic workers:** 用 subagent-driven-development 逐任务执行。

**Goal:** 在 MVP 之上补四块：策略回测、盘中预警强化、题材 Treemap + 龙虎榜双向柱状图、实盘验证。

**Architecture:** 回测 = 后端按历史交易日逐日拉 `limit-up-statistics` + `limit-up-ladder` 聚合为情绪时间序列；RANK_CHANGE = 中频轮询 diff 飙升榜排名；龙虎榜 = 中频缓存 `dragon-tiger-list`；前端加 ECharts（treemap/折线/双向柱）+ Web Notification/声音预警。

**Tech Stack:** 复用现有栈 + 前端新增 `echarts`。

---

## 任务分解

### Task 1：回测后端（`services/backtest.py` + 路由 + 测试）

- 新建 `backend/app/services/backtest.py`：`compute_backtest(client, days)` →
  1. `GET /api/a-share/calendar/trading-days` 取近 N 个交易日列表（`days` 默认 30，取最近 `days` 个交易日）。
  2. 逐日 `GET /api/a-share/special-data/limit-up-statistics?date=D`，提取 `seal_rate/open_stock_count/limit_up_stock_count/page_boards[]` 的 `promotion_rate`。
  3. `GET /api/a-share/special-data/limit-up-ladder` 取近 30 天连板天梯，算每日最高连板 `max_board`。
  4. 产出 `series: [{date, seal_rate, limit_up_count, open_count, promo_1to2, promo_2to3, promo_3to4, promo_5plus, max_board}]`。
- 新增 `backend/app/api/routes_backtest.py`：`GET /api/radar/backtest?days=30`，结果缓存 Redis（TTL 1 小时，键 `backtest:{days}`）。`main.py` 挂载该 router。
- 测试：FakeClient 按 path 返回 calendar/statistics/ladder 样例，断言 series 长度与字段。

### Task 2：RANK_CHANGE 飙升榜跃升事件（`market_jobs.py` + 测试）

- `poll_mid_freq` 里对 `skyrocket-list` 做排名 diff：上一帧 `skyrocket` 排名 vs 当前，`rank_change > 0`（排名上升）且跃升幅度 ≥ 阈值（默认 5 名）时广播 `RANK_CHANGE` 事件（载荷含 `rank_change`）。
- 测试：两帧 skyrocket 数据，断言产出 RANK_CHANGE 事件。

### Task 3：龙虎榜缓存（`market_jobs.py` + 快照 + 测试）

- 新增 `poll_dragon_tiger()`：`GET /api/a-share/special-data/dragon-tiger-list?board_type=org` 与 `board_type=hot_money`，存 Redis `dragon_tiger`（合并 `stock_items` 的 `thscode/name/net_value/hot_rank`）。
- `poll_mid_freq` 末尾调用；`routes_market.py` 的 snapshot 增加 `dragon_tiger` 键。
- 测试：FakeClient 返回 dragon-tiger-list，断言缓存/快照含数据。

### Task 4：回测前端视图（ECharts 折线）

- `package.json` 加 `echarts`，`npm install`。
- 新建 `components/BacktestPanel.tsx`（或挂进右栏/新 Tab）：拉 `/api/radar/backtest`，用 ECharts 画两条折线——封板率/涨停家数，一条晋级率（1→2/2→3）。放在左栏题材面板下方或独立 Tab。

### Task 5：盘中预警（声音 + 桌面通知）

- `store/useRadarStore` 或新 `services/alert.ts`：监听 WS `FLASH_EVENT`，对 `NEW_LIMIT_UP/RE_SEAL/SEAL_DROP_50PCT/RANK_CHANGE` 触发：Web Notification（请求权限）+ Web Audio 短促 beep。
- 顶栏加开关（本地 state 或 store），默认关闭声音、开启通知。

### Task 6：题材 Treemap + 龙虎榜双向柱（ECharts）

- `SectorPanel.tsx` 改为 ECharts treemap：面积=涨停家数，颜色=板块涨跌幅（红涨绿跌）。
- 新建 `components/LeftPanel/DragonTigerChart.tsx`（或右栏）：ECharts 双向水平柱状图，右侧红=机构净买、左侧绿=净卖，用 `snapshot.dragon_tiger`。

### Task 7：实盘验证（下一个交易日执行，非本阶段代码）

- 交易日盘中跑一轮，验证限流/字段新鲜度/预警时效；本阶段仅准备清单（已有 `docs/盘前检查清单.md`，实盘后补记录）。

---

## 关键契约

- `GET /api/radar/backtest?days=30` 返回 `{days, series:[{date, seal_rate, limit_up_count, open_count, promo_1to2, promo_2to3, promo_3to4, promo_5plus, max_board}]}`。
- snapshot 新增 `dragon_tiger: [{thscode, name, net_value, hot_rank, board_type}]`。
- WS 新增 `RANK_CHANGE` 事件：`{code, event:"RANK_CHANGE", rank_change: 7}`。
