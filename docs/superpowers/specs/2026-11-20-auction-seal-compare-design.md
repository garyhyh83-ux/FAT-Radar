# THS 短线雷达 · 竞价封单对比 + 首板一字封单设计

- 日期：2026-11-20
- 状态：设计稿（待实现）
- 目标：移除「09:25 竞价抢筹」，改为中间栏竞价 Tab 的**上下两个板块**：① 2 板+连板竞价封单对比；② 首板一字封单。
- 关联文档：[prd.md](../../../prd.md)、[模式.md](../../../模式.md)

---

## 1. 数据口径（已与用户确认）

| 概念 | 口径 |
|---|---|
| 竞价封单金额 | `auction_unmatched`（竞价未匹配量）× `auction_price`（竞价价），单位元 |
| 2 板+连板 | 昨日涨停池 `continue_day_cnt >= 2`（今日竞价时的身位） |
| 首板 | 今日涨停池 `continue_day_cnt == 1` |
| 一字板 | `limit_up_time <= "09:30"`（开盘即涨停）且 `open_times == 0` |
| 昨日涨停原因 | 昨日涨停池的 `limit_up_reason`（9:00 加载候选时一并取） |

---

## 2. DuckDB 表（新增）

```sql
CREATE TABLE IF NOT EXISTS auction_seal (
    date VARCHAR, thscode VARCHAR, name VARCHAR,
    seal_amount DOUBLE, auction_pct DOUBLE,
    continue_day_cnt INTEGER, limit_up_reason VARCHAR,
    PRIMARY KEY (date, thscode)
);
```

- 每日 9:25 竞价终态保存一次，`INSERT OR REPLACE` 幂等。
- 保存范围：**昨日涨停池全部候选**（不止 2 板+，保证今天 2 板+的票昨天 1 板时也已被存）。
- `continue_day_cnt`/`limit_up_reason` 存的是**昨日**的值（候选来源即昨日涨停池）。

---

## 3. 后端

### 3.1 `daily_dict_load` 增强
候选 `auction_candidates` 每项补 `limit_up_reason`（昨日涨停原因）。

### 3.2 `archive_auction_seal`（cron 9:25，周一至周五）
1. 取候选池 `auction_candidates`。
2. `auction/snapshot?stage=final` 分批拉候选竞价快照。
3. 算 `seal_amount = auction_unmatched × auction_price`。
4. 写入 DuckDB `auction_seal`（`date=今日`，幂等）。

### 3.3 竞价封单对比（`poll_auction` 增强，竞价阶段 9:15–9:25）
对候选池中 `continue_day_cnt >= 2` 的票：
- 今日封单 = 实时竞价封单金额。
- 昨日封单 = DuckDB `auction_seal`（前一交易日）同 `thscode` 的 `seal_amount`。
- 差异 = 今日 − 昨日。
- 昨日涨停原因 = 候选的 `limit_up_reason`。
- 写 Redis `auction_seal_compare`（按今日封单降序）。

### 3.4 首板一字封单（盘中）
从涨停池 `limit_up_pool` 过滤 `continue_day_cnt == 1` 且 `limit_up_time <= "09:30"` 且 `open_times == 0`，取 `thscode/name/limit_up_reason/seal_money/limit_up_time`，写 Redis `first_board_one_line`（按封单额降序）。

### 3.5 快照
`routes_market.py` snapshot 增加 `auction_seal_compare`、`first_board_one_line` 两个键。

---

## 4. 前端

- 删除 `AuctionTable.tsx`，新增竞价对比组件（上下两块）。
- `PoolTabs.tsx`：`09:25 竞价抢筹` 改为 `竞价封单`，指向新组件。

**上表**（2 板+连板竞价封单对比）：

| 名称 | 连板 | 今日封单 | 昨日封单 | 差异 | 昨日涨停原因 |

- 差异列重点高亮：正→红（`+`），负→绿（`-`）；数值用 `formatAmount` 金额格式化。

**下表**（今日首板一字封单）：

| 名称 | 题材 | 封单额 | 封板时间 |

---

## 5. 测试策略

- `DuckDBArchive`：`auction_seal` 建表 + upsert 幂等。
- `archive_auction_seal`：FakeClient 返回竞价快照，断言 seal_amount 计算正确 + 落库。
- 竞价对比：FakeClient + 预置 DuckDB 昨日封单，断言今日/昨日/差异/昨日原因正确。
- 首板一字过滤：构造涨停池，断言一字板筛选正确。
- 回归：现有测试全绿 + 前端 build。

---

## 6. 限制与假设

1. 竞价封单口径 `unmatched × price`：`auction_unmatched` 单位未明（股/手），乘以 `auction_price` 后作为金额近似；**同比对比不受单位影响**。
2. 昨日封单从部署次日起才有（首日无昨日归档 → 差异列显示 `-`）。
3. 一字板用 `limit_up_time <= "09:30"` 近似，未用「一字」专门字段（API 无）。
