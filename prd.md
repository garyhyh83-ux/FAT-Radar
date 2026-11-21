# 同花顺短线模式看盘系统（首板 / 一进二 / 题材情绪监控）产品与技术方案

> **状态**：本文档已按**当前实现（as-built）**更新，反映实际交付的功能与布局（含 MVP + 后续多轮迭代）。
> **技术边界提示**：同花顺（Fuyao）金融数据 API 文档中标注了"已经接入同花顺AI客户端 / 暂未开放外部接入"的接口（如单股主力资金明细 `/api/a-share/capital-flow`、高频动向、新增概念等）无法在端外直接通过 API Key 调用。因此，本方案 **100% 基于可外部直连的公开 REST API**，通过多维接口的组合计算来还原资金、题材与个股的核心动向。
API KEY="sk-fuyao-xxx"（真实 Key 已移至 `.env`，勿提交到仓库）

---

## 第一部分：产品功能说明书（PRD）

### 一、 系统架构与数据源映射

系统后端采用 **"盘前静态索引预加载 + 盘中分级轮询 + 盘后 DuckDB 归档"** 的架构，严格控制请求频率以规避 `HTTP 429` / `code=4001` 限流。**盘前（交易日 9:15 之前）显示上一交易日的完整数据，9:15 之后自动切换到当天。**

| 核心看板维度 | 业务追踪目标 | 底层调用 API 端点 (端外可用) | 核心提取字段 |
| :--- | :--- | :--- | :--- |
| **1. 情绪与资金雷达** | 封板率、连板高度、炸板/跌停恐慌度、大资金流向（龙虎榜/封单额） | • `/api/a-share/special-data/limit-up-statistics`<br>• `/api/a-share/special-data/limit-up-pool`<br>• `/api/a-share/special-data/limit-break-pool`<br>• `/api/a-share/special-data/limit-down-pool`<br>• `/api/a-share/special-data/dragon-tiger-list` | `seal_rate` (封板率), `open_stock_count` (炸板数), `seal_money` (封单额), `net_value` (龙虎榜净买), `org_net_value` (机构净买) |
| **2. 题材主线热力图** | 最强风口板块、板块涨速/涨幅、题材发酵梯队、跌停避雷 | • `/api/a-share/index/catalog/ths-index-list`<br>• `/api/a-share-index/prices/snapshot`<br>• `/api/a-share-index/constituents/ths-index-list-by-stock` | `price_change_ratio_pct` (板块涨幅), `turnover` (板块成交额), 精确概念归属 |
| **3. 集合竞价封单** | 2 板+连板竞价封单今日 vs 昨日对比、首板一字封单 | • `/api/a-share/auction/snapshot`（`stage=live/final`）<br>• `/api/a-share/special-data/auction-stock-opportunities` | `auction_pct` (竞价涨幅), `auction_unmatched` (竞价未匹配量), `auction_amount` (竞价成交额), `auction_price` (竞价价) |
| **4. 个股核心作战区** | 首板打板、一进二晋级、炸板回封监控、人气飙升、跌停排雷 | • `/api/a-share/prices/snapshot`<br>• `/api/a-share/special-data/limit-up-pool`<br>• `/api/a-share/special-data/skyrocket-list`<br>• `/api/a-share/special-data/anomaly-analysis-stock`<br>• `/api/a-share/special-data/hot-stock-list` | `limit_up_time` (封板时间), `open_times` (开板次数), `continue_day_cnt` (连板数), `rank_change` (热榜飙升), `analysis_content` (异动解读) |

> 竞价封单金额口径：`auction_unmatched`（未匹配量，单位**手**）× **100**（股/手）× `auction_price`（竞价价），单位元。

---

### 二、 全局视觉与界面布局（Grid 工作台）

界面采用**暗黑极客风（Deep Dark `#0B0E14`）**，高对比度语义色：珊瑚红 `#FF3B5C`（涨停/流入/强势）、琥珀金 `#FFB800`（炸板/预警/黄金）、翡翠绿 `#00D084`（跌停/流出/弱势）。

整体为**固定一屏（`h-screen`）的 12 列三栏布局**，页面本身不纵向滚动，各栏内容超出时**内部滚动**：

*   **顶部全局状态栏（高度 48px）**：
    *   FAT-Radar 标识 + 四大指数（沪指 / 深指 / 创业 / 科创，涨红跌绿）。
    *   两市成交额（上证+深证），增量对比「较昨同时」（半小时桶对齐，无昨日曲线时兜底「较上日」）。
    *   市场热度温度计（0-100°）。
    *   退潮/分歧预警横幅（封板率 < 55% 时琥珀色呼吸提示）。
    *   交易时段指示器（集合竞价 / 盘中交易 / 午间休市 / 盘前 / 盘后复盘 / 休市，中文 + 按阶段着色加粗）。
*   **左侧栏（3 列）**：
    *   上半：**市场情绪周期图**（冰点期 / 发酵期 / 高潮期 / 退潮期 四相位环形图，当前相位发光，建议文字高亮框）+ **主线题材**（精确概念映射排序）。
    *   下半：**人气榜前 30**（hot_rank）+ **主线强势（5%~9%）**；再往下是**负反馈题材**（跌停家数 Top3 避雷）。
*   **中间栏（6 列）：核心模式作战池**，顶部 Tab 一键切换：`涨停股 | 竞价封单 | 首板挖掘 | 一进二晋级 | 炸板监控 | 跌停 | 复盘 | 龙虎榜`；支持多字段瞬时排序与行级高亮闪烁。9:30 前默认进「竞价封单」，9:30 后默认进「涨停股」。
*   **右侧栏（3 列）**：**连板天梯**（2 板至最高板，每级内联显示晋级率，按高低着色）+ **财经快讯**（固定高度滚动）。

---

### 三、 核心功能模块与动态交互设计

#### 模块 1：市场情绪总览（解决"今天能不能干、资金在哪"）
*   **情绪周期判定**：按封板率 / 最高连板 / 2→3 晋级率 / 炸板率 / 跌停家数，判定**冰点期 / 发酵期 / 高潮期 / 退潮期**，并给出对应操作建议（"混沌试错，控制仓位"等）。
*   **情绪统计对比**：涨停 / 炸板 / 跌停 / 封板率，每项**今日 vs 昨日**并排展示（昨日数据每日一次从 `limit-up-statistics?date=昨` + `limit-down-pool?date_ms=昨` 拉取）。
*   **市场热度温度计**：封板率/涨停/跌停/连板高度/炸板率加权合成 0-100°。
*   **退潮/分歧预警**：封板率 < 55% 时顶栏琥珀色呼吸横幅。

#### 模块 2：题材主线与避雷（解决"买什么方向"）
*   **主线题材**：用 `ths-index-list-by-stock` 精确概念映射，按"涨停家数"排序，主线（含 2 板+梯队）标红 + 主线角标；显示板块涨跌幅、涨停家数、跌停家数。
*   **负反馈题材**：跌停家数最多的前 3 个概念，第一名"避雷"角标，用于退潮避险。
*   **题材下钻**：点击任意题材，中间栏作战池过滤出该题材下的涨停/炸板/跌停个股。

#### 模块 3：竞价封单（9:15-9:25 核心，9:20 不可撤单后加单）
*   **上表：2 板+连板竞价封单对比**——`名称 | 连板（今日冲击板数）| 竞价涨幅 | 今日封单 | 昨日封单 | 差异 | 9:20加单 | 昨日涨停原因`。
    *   封单金额 = 未匹配量 × 100 股 × 竞价价，只对竞价涨停（涨幅 ≥ 9.8%）个股显示。
    *   **9:20 加单**：9:20 后不可撤单，记录竞价加单基线，实时算"当前封单 − 基线"= 加单，代表主力真实进攻。
    *   **每日 9:25 归档**竞价封单到 DuckDB，供次日对比。
*   **下表：首板一字封单**——今日首板（连板=1）且一字板（`limit_up_time ≤ 09:30` 且未开板）的封单额。

#### 模块 4：作战池（解决"具体买哪只"）
*   **涨停股**：封板时间 / 名称（主线标红、回封标绿）/ 题材 / 连板 / 封单额 / 开板次数。
*   **首板挖掘**：`continue_day_cnt == 1` 且非 ST、市值 < 50 亿、封板早（≤10:30）、题材属主线，三因子打分排序。
*   **一进二晋级**：`continue_day_cnt == 2`，展示"时间先锋/资金中军"双标签 + 掉队标的（昨日首板今日未涨停）。
*   **炸板监控**：炸板池，逼近涨停（<1.5%）触发回封预警微闪，重新封板打 `[回封]` 徽章。
*   **跌停**：跌停池，显示名称 / 所属概念 / 跌幅 / 首次跌停 / 换手率。
*   **复盘（回测）**：情绪/晋级率时间序列 + 次日收益胜率（主线前排连板 vs 杂毛首板），支持**实时 API / 本地 DuckDB 归档**两种数据源切换。

#### 模块 5：连板天梯 + 个股透视镜
*   **连板天梯**：2 板至最高板，每级标题内联「晋级率：X%」（对应 1→2 / 2→3 / 3→4 / 5+，≥40% 红、<20% 灰、其余琥珀），点击标的联动透视镜。
*   **个股透视镜（紫色霓虹弹窗）**：所属概念胶囊（最热概念标红）+ 官方异动解读 + 龙虎榜机构席位 + 人气排名（飙升榜/热股榜）+ 重点监控期红色警示横幅。股票名称后附（股票代码）。

---

### 四、 后端工程与接口调度策略（防限流与低延迟）

1.  **盘前显示上一交易日**：9:15 前，涨停池/炸板池/跌停池/涨停统计均按**上一交易日**加载（`limit-up-pool?date_ms=昨`、`limit-up-statistics?date=昨`、`limit-down-pool?date_ms=昨`）；9:15 后切换当天。
2.  **静态字典缓存（每日 09:00）**：全量拉取股票代码/名称表 + 概念目录，盘中快照无需重复查询名称。
3.  **分级轮询（APScheduler）**：
    *   **高频层（4s，仅盘中）**：涨停池、炸板池、核心板块指数快照、竞价封单。
    *   **中频层（45s，盘中/盘后）**：涨停统计、跌停池、人气榜、热股榜、财经快讯、题材聚合、情绪周期、两市成交额、昨日情绪统计（每日一次）。
    *   **定时层**：09:00 字典、09:25 竞价封单归档 + 全市场市值字典、15:10 盘后归档。
4.  **DuckDB 归档**：每日盘后归档涨停池、日线、封板率、竞价封单，支撑本地回测与"较昨同时"成交额曲线。
5.  **WebSocket 增量推送**：新旧快照 Diff 产生事件（`NEW_LIMIT_UP` 新涨停 / `SEAL_DROP_50PCT` 封单骤降 / `RE_SEAL` 回封 / `RANK_CHANGE` 排名跃升），前端只对变化单元格做闪烁动画。

---

## 第二部分：前后端技术栈选型与目录结构

### 一、 前后端技术栈选型

| 架构层级 | 核心选型 | 版本/组件 |
| :--- | :--- | :--- |
| **后端框架** | Python + FastAPI | Python 3.11+ / FastAPI + Uvicorn |
| **HTTP 采集层** | HTTPX + Tenacity | httpx AsyncClient + 指数退避 + 令牌桶限流 |
| **任务调度层** | APScheduler | AsyncIOScheduler |
| **缓存与存储** | Redis + DuckDB | Redis 实时快照/Diff + DuckDB 盘后归档回测 |
| **前端框架** | React 18 + TypeScript | Vite 5 + TS 5 |
| **状态管理** | Zustand | 细粒度订阅 |
| **视觉与图表** | TailwindCSS + ECharts | TailwindCSS 3.4 + Apache ECharts 5 |
| **高性能表格** | TanStack Table | @tanstack/react-table |

### 二、 完整工程目录结构（as-built）

```text
FAT-Radar/
├── docker-compose.yml
├── .env.example / .env（真实 Key 在 .env，勿提交）
├── backend/
│   └── app/
│       ├── main.py               # FastAPI 入口、冷启动填充、定时任务挂载
│       ├── core/
│       │   ├── config.py         # 配置（交易时段/轮询频率/策略阈值）
│       │   ├── rate_limiter.py   # 令牌桶限流
│       │   └── ws_manager.py     # WebSocket 连接池与广播
│       ├── clients/ths_client.py # 同花顺 API 异步封装
│       ├── schedulers/market_jobs.py  # 分级轮询 + 归档 + 策略聚合
│       ├── services/
│       │   ├── snapshot_diff.py      # 快照 Diff 引擎
│       │   ├── strategy_filter.py    # 首板/一进二/情绪周期/市场温度
│       │   ├── sector_aggregator.py  # 题材聚合
│       │   ├── backtest.py / backtest_v2.py  # 情绪序列 + 次日收益回测
│       ├── api/
│       │   ├── routes_market.py  # 快照等 REST
│       │   ├── routes_stock.py   # 个股透视镜
│       │   ├── routes_backtest.py # 回测接口
│       │   └── ws_endpoint.py    # /ws/radar
│       ├── models/schemas.py
│       └── storage/
│           ├── redis_cache.py
│           └── duckdb_archive.py # 涨停池/日线/封板率/竞价封单归档
├── frontend/src/
│   ├── App.tsx                    # 固定一屏 12 列工作台骨架
│   ├── types/market.ts
│   ├── services/api.ts / socket.ts / alert.ts / demo.ts
│   ├── store/useRadarStore.ts
│   ├── components/
│   │   ├── TopStatusBar.tsx       # 顶栏
│   │   ├── SentimentCycle.tsx     # 市场情绪周期图
│   │   ├── MarketIndexPanel.tsx(已删) / AlertToast.tsx
│   │   ├── LeftPanel/（SectorPanel 主线题材 / SkyrocketList 人气榜 / MainlineSurge 主线强势 / NegativeSectors 负反馈题材 / NewsFlash 财经快讯 / DragonTigerChart 龙虎榜）
│   │   ├── CenterPool/（PoolTabs + LimitUpTable / AuctionCompare / FirstBoardTable / OneToTwoTable / BreakPoolTable / LimitDownTable / BacktestPanel）
│   │   └── RightInspector/（LadderTree 连板天梯 / StockLens 个股透视镜）
│   └── utils/formatters.ts
└── docs/（设计规格 / 实施计划 / 盘前检查清单）
```

---

### 三、 核心数据流转链路

1. **冷启动全量拉取**：前端打开页面，通过 REST `/api/radar/snapshot` 从 Redis 拉取最新全量数据（涨停池/炸板池/跌停池/统计/题材/竞价/快讯等）。
2. **盘中增量推送**：后端轮询 → Diff → WebSocket `/ws/radar` 广播轻量事件（新涨停/封单骤降/回封/排名跃升）。
3. **局部 DOM 闪烁**：前端收到事件后只对变化行挂闪烁动画（`animate-flash-amber` / `animate-pulse-red` 等），保证高频刷新下 60fps 丝滑渲染。
