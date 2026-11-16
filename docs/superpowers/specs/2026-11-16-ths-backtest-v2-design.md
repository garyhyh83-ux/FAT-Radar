# THS 短线雷达 · 次日收益完整回测设计（Backtest V2）

- 日期：2026-11-16
- 状态：设计稿（未实现）
- 目标：验证 `模式.md` 的核心断言——「主线前排连板（3板+、市值<50亿）次日有溢价」vs「杂毛首板（非主线、市值>100亿）次日核按钮」。

---

## 1. 要验证的两个假设

| 假设 | 定义 | 期望指标 |
|---|---|---|
| 主线前排溢价 | 主线题材内、3 连板及以上、自由流通市值 < 50 亿 | 次日平均竞价收益 > 0、平均收盘收益 > 0，且显著跑赢杂毛组 |
| 杂毛首板核按钮 | 非主线、首板、市值 > 100 亿 | 次日收阴/低开比例显著偏高（模式.md 里说 60%+） |

## 2. 指标定义

对每只"上榜样本"（第 D 日涨停），用日线 OHLC 计算：

- 次日竞价收益 = `(D+1.open - D.close) / D.close`（高开为正）
- 次日收盘收益 = `(D+1.close - D.close) / D.close`（收阳为正）
- 收阴率 = `次日收盘收益 < 0` 的样本占比
- 低开率 = `次日竞价收益 < 0` 的样本占比

其中 `D.close` 用不复权（`adjust=none`）日线的收盘价（≈涨停价）。

## 3. 分组规则（对第 D 日涨停池逐只判定）

1. 取第 D 日 `limit-up-pool`（`date_ms=D`），用 `split_reason` 聚合出当日主线 Top3（复用现有 `sector_aggregator`）。
2. 市值取现有全市场 `float_cap` 字典（**近似**：当前市值代理历史市值，见限制）。
3. 分组：
   - **主线前排连板组**：`continue_day_cnt >= 3` 且 `float_cap < 50亿` 且 `limit_up_reason` 与主线 Top3 有交集。
   - **杂毛首板组**：`continue_day_cnt == 1` 且 `float_cap > 100亿` 且 `limit_up_reason` 与主线 Top3 无交集。
   - 其余样本忽略（不参与对比）。

## 4. 数据流与 API 调用

```
对近 N 个交易日 D（用 limit-up-ladder.window.date_list 取交易日列表）：
  1. limit-up-pool?date_ms=D            → 当日涨停池（含 continue_day_cnt / limit_up_reason）
  2. 按分组规则挑出「主线前排」+「杂毛首板」样本
  3. prices/historical-batch?thscodes=<10只>&interval=1d&start=D00:00&end=D+1 23:59&adjust=none
        → 每只取 D.close、D+1.open、D+1.close，算次日收益
  4. 汇总到两组
```

**成本估算**：30 个交易日 ×（1 次涨停池 + 约 3~6 次历史 K 线批量）≈ 30 + 150 ≈ **180 次请求**。结果缓存 Redis（TTL 24h，键 `backtest_v2:{days}`），盘后/次日早盘一次性拉取，不重复调。

**注意**：`prices/historical-batch` 单次最多 10 只；`start`/`end` 取 D 与 D+1 两天窗口，覆盖 D+1 为最近交易日时跳过（无次日数据）。

## 5. 输出契约

```
GET /api/radar/backtest-v2?days=30
```
```json
{
  "days": 30,
  "mainline": {
    "sample_count": 45,
    "avg_open_return": 0.031,
    "avg_close_return": 0.025,
    "gap_down_ratio": 0.18,
    "down_ratio": 0.22
  },
  "noise": {
    "sample_count": 88,
    "avg_open_return": -0.012,
    "avg_close_return": -0.028,
    "gap_down_ratio": 0.55,
    "down_ratio": 0.63
  }
}
```

前端在「复盘」Tab 增加两张对比卡片（两组：样本数 / 平均竞价收益 / 平均收盘收益 / 低开率 / 收阴率），主线组用红、杂毛组用绿，直观对比溢价差。

## 6. 限制与假设（诚实标注）

1. **市值是当前值**：`float_cap` 字典是 9:25 建的全市场当前市值，用它代理历史市值有偏差（尤其超小市值票涨了几倍后）。可接受，但结论要标注"按当前市值分组"。
2. **主线判定是词频近似**：`split_reason` 拆关键词聚合，非精确板块归属。
3. **涨停价取不复权 D.close**：除权除息日会有误差；用 `adjust=none` 是刻意的（次日收益要用真实价格差）。
4. **样本量**：30 天 × 每天主线前排 3 板+ 样本可能只有几十个，结论是参考性而非统计严格。

## 7. 实现顺序（后续）

1. 后端 `services/backtest_v2.py` + `routes_backtest.py` 加 `GET /api/radar/backtest-v2`（复用 `split_reason`/`float_cap`/`ThsClient`）。
2. 单测（FakeClient 返回涨停池 + 历史 K 线，断言两组收益计算正确）。
3. 前端 `BacktestPanel.tsx` 加对比卡片。
