# 同花顺短线模式看盘系统（首板 / 一进二 / 题材情绪监控）产品与技术方案

> **技术边界提示**：同花顺（Fuyao）金融数据 API 文档中标注了“已经接入同花顺AI客户端 / 暂未开放外部接入”的接口（如单股主力资金明细 `/api/a-share/capital-flow`、高频动向、新增概念等）无法在端外直接通过 API Key 调用。因此，本方案 **100% 基于可外部直连的公开 REST API**，通过多维接口的组合计算来完美还原资金、题材与个股的核心动向。
API KEY="sk-fuyao-xxx"（真实 Key 已移至 .env，勿提交到仓库）
---

## 第一部分：产品功能说明书（PRD）

### 一、 系统架构与数据源映射

为实现“秒级捕获重点”，系统后端采用**“盘前静态索引预加载 + 盘中高频差量轮询 + 盘后复盘归档”**的架构，严格控制请求频率以规避 `HTTP 429` / `code=4001` 限流。

| 核心看板维度 | 业务追踪目标 | 底层调用 API 端点 (端外可用) | 核心提取字段 |
| :--- | :--- | :--- | :--- |
| **1. 情绪与资金雷达** | 封板率、连板高度、炸板/跌停恐慌度、大资金流向（龙虎榜/封单额） | • `/api/a-share/special-data/limit-up-statistics`<br>• `/api/a-share/special-data/limit-up-pool`<br>• `/api/a-share/special-data/limit-break-pool`<br>• `/api/a-share/special-data/dragon-tiger-list` | `seal_rate` (封板率), `open_stock_count` (炸板数), `seal_money` (封单额), `net_value` (龙虎榜净买), `org_net_value` (机构净买) |
| **2. 题材主线热力图** | 最强风口板块、板块涨速/涨幅、题材发酵梯队 | • `/api/a-share/index/catalog/ths-index-list`<br>• `/api/a-share/index/prices/snapshot`<br>• `/api/a-share/special-data/limit-up-pool` (聚合 `limit_up_reason`) | `thscode` (`886xxx.TI`), `price_change_ratio_pct` (板块涨幅), `turnover` (板块成交额), `limit_up_reason` (涨停原因词频聚合) |
| **3. 集合竞价抢筹** | 9:25 竞价异动、弱转强、高开爆量标的选择 | • `/api/a-share/auction/short-term-benchmark`<br>• `/api/a-share/auction/snapshot`<br>• `/api/a-share/special-data/auction-stock-opportunities` | `auction_pct` (竞价涨幅), `auction_volume_ratio` (竞价量比), `auction_yesterday_ratio_pct` (竞价占昨量比), `warn_name` (异动类型如“涨停试盘”) |
| **4. 个股核心作战区** | 首板打板、一进二晋级、炸板回封监控、人气飙升 | • `/api/a-share/prices/snapshot`<br>• `/api/a-share/special-data/limit-up-ladder`<br>• `/api/a-share/special-data/skyrocket-list`<br>• `/api/a-share/special-data/anomaly-analysis-stock`<br>• `/api/a-share/index/constituents/ths-index-list-by-stock` | `limit_up_time` (封板时间), `open_times` (开板次数), `continue_day_cnt` (连板数), `rank_change` (热榜飙升), `analysis_content` (异动解读) |

---

### 二、 全局视觉与界面布局（Grid 工作台）

界面采用**暗黑极客风（Deep Dark `#0B0E14`）**，高对比度语义色（涨停/资金流入使用高饱和珊瑚红 `#FF3B5C`，炸板/预警使用琥珀金 `#FFB800`，跌停/流出使用翡翠绿 `#00D084`）。

采用 **12列响应式三栏布局**，确保一屏尽览所有核心矛盾，无需频繁切换 Tab：

*   **顶部全局状态栏（高度 48px）**：
    *   **市场情绪温度计（动态仪表盘）**：实时展示全市场涨停家数 `limit_up_stock_count`、炸板家数 `open_stock_count`、市场封板率 `seal_rate`（带动态百分比进度条）。
    *   **连板晋级率胶囊**：横向排列 `1→2`、`2→3`、`3→4`、`5+` 晋级率（源自 `limit-up-statistics` 的 `page_boards`），低于 20% 标灰，高于 40% 呼吸灯高亮。
    *   **交易阶段指示器**：自动识别 `09:15-09:25 竞价期` / `09:30-15:00 盘中交易` / `15:00+ 盘后复盘`，自动切换对应模块的刷新频率。
*   **左侧栏（占 3 列）：【题材主线 & 资金流向矩阵】**
    *   上半部分：**最强风口矩阵（Treemap 矩形树图）**。
    *   下半部分：**同花顺人气飙升榜（Top 15 滚动雷达）**。
*   **中间栏（占 5 列）：【核心模式作战池（首板 / 一进二 / 炸板回封）】**
    *   顶部支持一键切换四个模式视图：`[09:25 竞价抢筹]` | `[首板挖掘]` | `[一进二晋级]` | `[炸板监控]`。
    *   核心数据表格支持多字段瞬时排序与高亮闪烁提醒。
*   **右侧栏（占 4 列）：【连板天梯 & 个股透视镜】**
    *   上半部分：**精简连板天梯（2板至最高板）**，点击任意标的联动下方透视镜。
    *   下半部分：**个股三维透视镜**（所属概念标签 + 异动原因解读 + 龙虎榜席位/机构净买透视）。

---

### 三、 核心功能模块与动态交互设计

#### 模块 1：资金与情绪总览（解决“今天能不能干、资金在哪”）
*   **动态情绪水位条**：
    *   实时对比 `limit_up_stock_count`（涨停）与 `limit-down-pool`（跌停总数）。当市场封板率 `seal_rate` 连续两次轮询上升且高于 70% 时，顶部边框触发微弱的红色流光动画（表示多头情绪加速）；若炸板数激增且封板率跌破 55%，界面右上角弹出**“分歧/退潮预警”**琥珀色呼吸提示。
*   **大资金火力榜（盘后/次日早盘核心）**：
    *   调用 `/api/a-share/special-data/dragon-tiger-list`（分别按 `board_type=org` 和 `hot_money` 聚合）。
    *   **动态交互**：用**双向水平柱状图**展示当日龙虎榜净买入 Top 10 个股（红色向右代表 `net_value` 净买入，绿色向左代表净卖出）。在柱体右侧用醒目徽章标注 `[机构净买 X 亿]` 或 `[知名游资联动]`。

#### 模块 2：题材主线热力图（解决“买什么方向”）
*   **双因子共振算法**：
    1.  调用 `/api/a-share/index/prices/snapshot` 监控同花顺核心概念指数（`886xxx.TI`）的实时涨跌幅 `price_change_ratio_pct` 与成交额 `turnover`。
    2.  实时抓取 `limit-up-pool` 中的 `limit_up_reason` 字段，在本地按题材关键词聚合**“板块涨停家数”**。
*   **动态交互效果**：
    *   **矩形树图（Treemap）**：面积大小映射“板块内涨停家数”，颜色深浅映射“板块指数涨幅”。
    *   **异动脉冲波纹（Pulse Effect）**：当某个板块在 3 分钟内新增 2 只以上涨停股，或板块指数涨跌幅在短时间内跃升 > 1.5% 时，该板块色块产生**由中心向外扩散的波纹动效**，并在右上角弹出 `+N板` 角标，辅助第一时间捕捉日内新发酵题材。
    *   **点击下钻**：点击任意题材方块，中间栏的作战池立刻过滤出该题材下的所有涨停、炸板及前排跟风个股。

#### 模块 3：分时段模式作战池（解决“具体买哪只”）
根据交易时间轴自动切换或手动切换以下 4 个核心子视图：

##### 1. 09:25 集合竞价抢筹视图（一进二与弱转强核心）
*   **数据源**：`auction-stock-opportunities`（筛选 `warn_types` 如涨停试盘、竞价抢筹等） + `short-term-benchmark` + 昨日涨停股池的 `auction/snapshot`。
*   **核心展示列**：股票名称 | 所属题材 | **竞价涨幅 (`auction_pct`)** | **竞价占昨量比 (`auction_yesterday_ratio_pct`)** | **竞价金额 (`auction_amount`)** | **竞价未匹配量 (`auction_unmatched`)** | 异动标签 (`warn_name` / `tags`)。
*   **动态效果**：9:15–9:25 期间（`stage=live`），`auction_unmatched`（未匹配买单）为正且持续放大、竞价涨幅在 `3%~7%` 之间的标的，行背景呈渐进式暖红高亮。9:25 终态（`stage=final`）锁定后，自动置顶符合“昨日首板 + 今日高开爆量（`auction_yesterday_ratio_pct > 15%`）”的标的。

##### 2. 首板挖掘视图（日内新启动龙头）
*   **数据源**：`limit-up-pool`（过滤 `continue_day_cnt == 1` 且 `is_st == false`），关联 `ths-index-list-by-stock` 补全概念标签。
*   **核心展示列**：封板时间 (`limit_up_time`) | 股票名称 | 核心题材 (`limit_up_reason`) | **当前封单额 (`seal_money`)** | 封单/成交比（本地计算 `seal_money / turnover`） | 开板次数 (`open_times`)。
*   **动态效果**：
    *   **新封板入场动画**：每当轮询发现新的首板个股，表格顶部滑入新行并伴有 **2秒琥珀色闪光边框**。
    *   **封单锐减预警**：对比前后两次快照的 `seal_money`，若封单额在 1 分钟内骤降超过 50%，封单数字变为橙色闪烁，提示随时可能炸板。

##### 3. 一进二晋级视图（连板接力核心）
*   **数据源**：`limit-up-pool`（过滤 `continue_day_cnt == 2`），结合昨日首板池计算**实时一进二晋级率**。
*   **动态效果**：展示二板标的中**封板最早（时间先锋）**与**封单最大（资金中军）**的双标签；同时在底部折叠区列出“昨日首板但今日未涨停”的掉队标的及其当前跌幅（防坑指南）。

##### 4. 炸板与回封监控视图
*   **数据源**：`limit-break-pool`（炸板池）与 `limit-up-pool` 中 `open_times > 0` 的个股对比。
*   **动态效果**：
    *   当炸板池中的某只股票当前涨幅 `price_change_ratio_pct` 重新逼近涨停价（距离涨停 < 1.5%）时，整行触发**“回封预警”高频微闪动效**，辅助捕捉炸板回封买点。
    *   一旦重新封板，该行自动从“炸板池”平滑过渡动画迁移至“涨停池”并打上 `[回封]` 绿色/红色双拼徽章。

#### 模块 4：个股三维透视镜（右侧联动面板）
点击界面中任意一只股票（无论是来自热榜、板块还是涨停池），右侧面板在 300ms 内完成数据渲染：
1.  **概念归属胶囊**：调用 `/api/a-share/index/constituents/ths-index-list-by-stock`，列出该股所有的同花顺概念与行业，并用颜色区分“当前市场最热概念”与“冷门概念”。
2.  **官方异动直击**：调用 `/api/a-share/special-data/anomaly-analysis-stock`，直接展示 `tag_name`（如“快速拉升”、“涨停”）和 `analysis_content`（异动核心逻辑与关键词）。
3.  **人气与资金背书**：
    *   展示该股在 `skyrocket-list`（飙升榜）和 `hot-stock-list`（热股榜）中的排名及 `rank_change`（如 `↑42名`）。
    *   若该股近 3 日上榜龙虎榜，调用 `dragon-tiger-stock-institution` 展示机构买入/卖出金额（`org_buy_value` / `org_sell_value`）及具体买入营业部名称（`buy_departments`）。
4.  **风险红线排雷**：自动比对 `abnormal-monitor-list`（严重异动与重点监控名单），若该股处于重点监控期内，面板顶部立即亮起醒目的**“重点监控期（至 YYYY-MM-DD）”**红色警示横幅。

---

### 四、 后端工程与接口调度策略（防限流与低延迟）

1.  **盘前静态字典缓存（每日 09:00 执行一次）**：
    *   全量拉取 `/api/meta/tickers/list?asset_type=a-share` 与 `/api/a-share/index/catalog/ths-index-list?tag=cn_concept`，将股票代码、中文名称、概念代码存入本地 Redis / SQLite 内存表。盘中所有快照接口均无需重复查询名称，节省 50% 以上的 API 请求量。
2.  **分级轮询机制（Polling Scheduler）**：
    *   **高频层（每 3–5 秒一次，仅限盘中）**：`limit-up-pool`（前 200 条）、`limit-break-pool`、核心关注板块指数的 `index/prices/snapshot`、以及当前加入“自选监控池”的个股 `prices/snapshot`。
    *   **中频层（每 30–60 秒一次）**：`limit-up-statistics`（全市场统计）、`skyrocket-list`（小时级人气飙升榜）、`anomaly-analysis-list`（当日异动原因全量）。
    *   **事件触发层（按需单次调用）**：仅在用户点击某只个股时，并发请求该股的 `ths-index-list-by-stock` 和 `dragon-tiger-stock-institution`，并在本地缓存 5 分钟。
3.  **前端增量 Diff 渲染**：
    *   后端通过 WebSocket 将每次轮询的新旧快照对比结果（如 `新增涨停`、`封单增减百分比`、`排名跃升值`）封装为轻量化事件推送到前端。前端仅对发生变化的 DOM 单元格触发 CSS Keyframes 闪烁动画（Flash Highlight），保证在 5000 只股票全市场监控下的 60fps 丝滑渲染。

---

## 第二部分：前后端技术栈选型与目录结构

### 一、 前后端技术栈选型

整体采用**“Python 异步量化后端 + 轻量级内存/时序缓存 + 响应式高频前端”**架构，兼顾量化策略计算效率与看盘界面的 60fps 丝滑渲染。

| 架构层级 | 核心选型 | 版本/组件 | 选型理由（针对短线看盘痛点） |
| :--- | :--- | :--- | :--- |
| **后端框架** | **Python + FastAPI** | Python 3.11+<br>FastAPI + Uvicorn | 原生支持 `asyncio` 异步高并发，内置 WebSocket 服务端，方便后续直接复用 `pandas` / `numpy` 编写短线情绪打分与竞价筛选逻辑。 |
| **HTTP 采集层** | **HTTPX + Tenacity** | `httpx` (AsyncClient)<br>`tenacity` | 复用底层 TCP 连接池降低同花顺 API 握手延迟；配合令牌桶算法（`aiolimiter`）严格控制请求速率，遇到 `HTTP 429` 或 `code=4001` 自动指数退避重试。 |
| **任务调度层** | **APScheduler** | `AsyncIOScheduler` | 精确控制盘前（09:00 静态字典更新）、集合竞价（09:15-09:25 逐秒快照）、盘中（09:30-15:00 分级轮询）的自动化状态机切换。 |
| **缓存与存储** | **Redis + DuckDB** | Redis 7.x<br>DuckDB (或 SQLite) | **Redis**：存储实时快照、新旧快照 Diff 状态及 API 限流计数，亚毫秒级读写。<br>**DuckDB**：单文件列式存储，极速归档每日涨停池、龙虎榜及竞价快照，方便盘后做“一进二”历史胜率回测。 |
| **前端框架** | **React 18 + TypeScript** | Vite 5 + TS 5 | 强类型约束保证与后端数十个行情字段（`seal_money`、`auction_pct` 等）严格对齐，避免盘中字段解析报错。 |
| **状态管理** | **Zustand** | `zustand` + `immer` | 相比 Redux 极度轻量，支持按个股/板块维度做细粒度订阅，单个股票封单变化仅触发对应行组件重渲染，避免整表卡顿。 |
| **视觉与图表** | **TailwindCSS + ECharts** | TailwindCSS 3.4<br>Apache ECharts 5 | TailwindCSS 快速构建暗黑极客风（`#0B0E14`）及 CSS Keyframes 闪烁动效；ECharts 负责渲染**题材主线矩形树图（Treemap）**与**龙虎榜双向柱状图**。 |
| **高性能表格** | **TanStack Table** | `@tanstack/react-table` | 支持前端多列瞬时排序（如按封板时间、封单额、竞价占昨量比秒级切换排序）与虚拟滚动。 |

---

### 二、 完整工程目录结构

采用前后端分离的 Monorepo 结构，支持本地 Docker Compose 一键启动：

```text
ths-short-term-radar/
├── docker-compose.yml                  # 编排 backend、frontend、redis 服务
├── .env.example                        # 环境变量模板（THS_API_KEY、轮询间隔配置等）
│
├── backend/                            # 【后端】Python 异步数据引擎与策略过滤服务
│   ├── Dockerfile
│   ├── requirements.txt
│   └── app/
│       ├── main.py                     # FastAPI 入口、生命周期管理（启动定时任务/连接池）
│       ├── core/
│       │   ├── config.py               # 全局配置（交易时段定义、各接口轮询频率阈值）
│       │   ├── rate_limiter.py         # 基于令牌桶的同花顺 API 全局防限流控制器
│       │   └── ws_manager.py           # WebSocket 连接池与增量 Diff 事件广播器
│       ├── clients/
│       │   └── ths_client.py           # 同花顺 Fuyao API 异步封装（统一鉴权、异常码拦截）
│       ├── schedulers/
│       │   └── market_jobs.py          # 分级轮询任务（盘前字典/竞价高频/盘中高低频切换）
│       ├── services/
│       │   ├── snapshot_diff.py        # 【核心】新旧快照对比引擎（识别新封板/封单锐减/回封）
│       │   ├── strategy_filter.py      # 模式过滤算法（首板挖掘、一进二晋级率、竞价弱转强）
│       │   └── sector_aggregator.py    # 题材主线双因子计算（指数涨幅 + 涨停原因词频聚合）
│       ├── api/
│       │   ├── routes_market.py        # REST 接口（情绪统计、涨停池、竞价池、龙虎榜查询）
│       │   ├── routes_stock.py         # 个股三维透视接口（概念归属 + 异动解读 + 机构席位）
│       │   └── ws_endpoint.py          # 前端实时行情与异动闪烁推送端点 (/ws/radar)
│       ├── models/
│       │   └── schemas.py              # Pydantic 数据模型（强类型校验 API 原始返回）
│       └── storage/
│           ├── redis_cache.py          # 实时状态与字典缓存操作
│           └── duckdb_archive.py       # 盘后快照落盘与历史复盘查询
│
└── frontend/                           # 【前端】暗黑极客风三栏看盘终端
    ├── Dockerfile
    ├── package.json
    ├── vite.config.ts
    ├── tailwind.config.js              # 自定义高对比语义色（珊瑚红/琥珀金）与闪烁动画
    └── src/
        ├── main.tsx
        ├── App.tsx                     # 12列响应式 Grid 主工作台骨架
        ├── types/
        │   └── market.ts               # 股票、板块、竞价、龙虎榜与 WS 增量事件 TS 接口
        ├── services/
        │   ├── api.ts                  # Axios 封装（初次全量加载与个股点击按需查询）
        │   └── socket.ts               # WebSocket 自动重连与消息分发客户端
        ├── store/
        │   └── useRadarStore.ts        # Zustand 全局状态树（存储实时池、高亮闪烁标记队列）
        ├── components/
        │   ├── TopStatusBar/           # 【顶部栏】情绪温度计、封板率进度条、连板晋级率胶囊
        │   ├── LeftPanel/              # 【左侧栏】题材主线 Treemap 热力图 + 人气飙升榜
        │   ├── CenterPool/             # 【中间栏】作战池（竞价抢筹 / 首板 / 一进二 / 炸板 Tab）
        │   │   ├── AuctionTable.tsx    # 09:25 集合竞价视图（未匹配量高亮）
        │   │   ├── FirstBoardTable.tsx # 首板挖掘视图（新板入场闪光 + 封单锐减预警）
        │   │   ├── OneToTwoTable.tsx   # 一进二视图（时间先锋/资金中军双标签）
        │   │   └── BreakPoolTable.tsx  # 炸板监控视图（逼近涨停回封高频微闪）
        │   └── RightInspector/         # 【右侧栏】精简连板天梯 + 个股三维透视镜
        │       ├── LadderTree.tsx      # 2板至最高板连板天梯
        │       └── StockLens.tsx       # 概念胶囊 + 异动解读 + 龙虎榜席位 + 重点监控警示
        └── utils/
            └── formatters.ts           # 亿/万金额格式化、涨跌幅颜色映射、封单成交比计算
```

---

### 三、 核心数据流转链路（前后端协同）

1. **冷启动全量拉取**：前端打开页面时，通过 HTTP REST 接口（`routes_market.py`）从后端 Redis 瞬间拉取当前最新的全量情绪统计、涨停池、炸板池与板块指数，确保首屏 **200ms 内完成渲染**。
2. **盘中增量推送（Diff 机制）**：后端 `market_jobs.py` 每次轮询同花顺接口后，交由 `snapshot_diff.py` 与 Redis 中的上一帧快照比对，仅提取发生变化的数据生成轻量化事件包通过 `/ws/radar` 广播：
   ```json
   {
     "type": "FLASH_EVENT",
     "events": [
       { "code": "002432.SZ", "event": "NEW_LIMIT_UP", "seal_money": 245000000 },
       { "code": "600519.SH", "event": "SEAL_DROP_50PCT", "seal_money": 41000000 }
     ]
   }
   ```
3. **局部 DOM 精准闪烁**：前端 `useRadarStore` 接收到 `FLASH_EVENT` 后，更新对应股票对象的 `flashType` 状态并启动一个 `2000ms` 的清理定时器。表格行组件监听到 `flashType` 变化后，自动挂载 Tailwind 动画类（如 `animate-flash-amber` 或 `animate-pulse-red`），实现视觉上的“秒级捕获重点”。