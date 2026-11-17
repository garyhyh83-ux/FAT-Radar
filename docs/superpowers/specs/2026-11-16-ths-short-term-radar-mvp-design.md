# THS 短线雷达 · MVP 垂直切片设计

- 日期：2026-11-16
- 状态：已实现（as-built，MVP + Phase 2 + Phase 3；68 后端测试全绿 + 前端 build 零错误 + 真机 API 实测通过）
- 关联文档：[prd.md](../../../prd.md)、[模式.md](../../../模式.md)、`llms-full.txt`（同花顺 Fuyao API 全文）、[实施计划](../plans/2026-11-16-ths-short-term-radar-mvp.md)

---

## 0. 实现状态（as-built 补充）

在原始设计之上，实现与真机联调阶段新增/修正了以下内容：

| 项 | 说明 |
|---|---|
| 全市场流通市值字典 | `MarketJobs.build_full_float_cap()`：9:25（竞价终态）按 `meta/tickers/list` 拉全市场代码表 + `auction/snapshot?stage=final` 分批建 `float_cap`（真机实测 5579 只），每日一次 + 盘中启动兜底 + 日期守卫。使"市值<50亿"铁律覆盖盘中新首板 |
| 题材聚合拆分 | `sector_aggregator.split_reason()`：`limit_up_reason` 实为复合字符串（`+` 等分隔），按关键词拆分后再聚合，`classify_first_board` 主线判断同步按拆分关键词匹配 |
| 一进二掉队展示 | `one_to_two.laggards` 补名称 + `prices/snapshot` 取当前涨跌幅；前端 `OneToTwoTable` 加可折叠掉队区 |
| 个股透视镜路由 | `routes_stock.py` `/api/radar/stock/{thscode}`（概念归属 + 异动解读 + 龙虎榜机构，缓存 5 分钟） |
| 健壮性修正 | `detect_phase` 增 `lunch` 相、`ths_client` HTTP 429/非 JSON 处理、调度器 `start_scheduler=True`、poll 异常隔离、涨停池分页取全、RE_SEAL 回封事件、nginx 反代 |

**真机联调验证**（2026-11-16）：概念目录 390、涨停池 33、炸板池 16、情绪统计（封板率 66.7%）、主线题材（国企3/AI应用3/北京国资2）、首板三因子打分带标签、全市场市值字典 5579 只，整条流水线对真实 API 跑通。

---

## 0b. Phase 2 增强（as-built）

MVP 之后第二轮新增（56 测试全绿）：

| 项 | 说明 |
|---|---|
| 策略回测 | `backtest.py` + `GET /api/radar/backtest?days=30`：按 `limit-up-ladder` 交易日列表逐日拉 `limit-up-statistics`，产出情绪/晋级率/最高连板时间序列；前端「复盘」Tab ECharts 双 Y 轴折线 |
| 盘中预警 | `services/alert.ts`：WS `FLASH_EVENT` 触发 Web Audio 提示音 + Web Notification 桌面通知 |
| RANK_CHANGE | 中频轮询对 `skyrocket-list` 排名跃升 ≥5 名广播 `RANK_CHANGE` 事件 |
| 题材 Treemap | `SectorPanel` 改 ECharts treemap（面积=涨停家数，红涨绿跌） |
| 龙虎榜双向柱 | `poll_dragon_tiger` 缓存机构/游资榜；`DragonTigerChart` ECharts 双向柱（净买红右/净卖绿左） |
| 前端健壮性 | 修 zustand v5 selector `?? []` 引发的无限重渲染白屏 |

**真机验证**：`/api/radar/backtest` 返回真实序列（如 2026-11-10 封板率 83%、涨停 93、最高 7 板）；`dragon_tiger` 实测 112 条。

---

## 0c. Phase 3 增强（as-built）

第三轮新增（68 测试全绿）：

| 项 | 说明 |
|---|---|
| 个股透视镜增强 | 概念胶囊过滤噪声类型、最热概念标红；新增重点监控警示横幅 + 人气排名（飙升/热股榜） |
| 交互下钻 | 题材 Treemap 点击过滤作战池；连板天梯点击联动透视镜 |
| 退潮预警 | `poll_mid_freq` 广播 `STATS_UPDATE`，前端封板率 <55% 显示琥珀呼吸横幅；>70% 流光 |
| 视觉打磨 | 新板滑入、一进二双标签（时间先锋/资金中军）、竞价暖红高亮、回封微闪、龙虎榜徽章 |
| 题材脉冲 + 回封徽章 | `NEW_LIMIT_UP` 事件带 reason；3 分钟同题材 ≥2 只新涨停 → 色块 `+N板`；回封股 `[回封]` 徽章 |
| 演示动画按钮 | 右下角「▶ 演示动画」注入假事件预览动画/声音 |
| 主线首板红色 | 首板表主线票名称红色 + 行淡红底色 |
| 题材精确分类 | 主线题材从 `limit_up_reason` 词频 → `ths-index-list-by-stock` 精确概念指数计数；首板主线判断改精确归属 |
| 噪声概念过滤 | 剔除融资融券/沪深股通/ST/地域（大湾区等）被 API 误标为 `cn_concept` 的通用指数 |
| 财经快讯 | `poll_news_flash` 盘中轮询 `news/flash/list`，左栏实时快讯面板 |
| 极客终端视觉 | 等宽数字、点阵网格底纹、扫描线、磷光发光、终端式面板标题 |

**真机验证**：主线题材精确映射后为「国企改革 16 / DeepSeek概念 8 / 虚拟现实 7」（旧词频仅「国企 3 / AI应用 3 / 北京国资 2」）；财经快讯 20 条；个股透视镜命中「奥精医疗」等重点监控名单。

---

## 1. 目标与范围

构建同花顺（Fuyao）公开 REST API 驱动的短线看盘系统，服务"主线前排首板 / 一进二接力"交易模式（资金 < 100 万、吃连板溢价与情绪主升）。

**MVP 范围（本次交付）**：后端数据引擎 + 单页暗黑看盘界面，覆盖交易模式核心的五个视图：

1. 资金与情绪总览（涨停/炸板/封板率/连板晋级率）
2. 集合竞价抢筹（一进二与弱转强）
3. 首板挖掘（日内新启动龙头）
4. 一进二晋级（连板接力）
5. 炸板与回封监控

**MVP 简化**：个股透视镜保留概念胶囊 + 异动解读 + 重点监控警示（题材 Treemap、龙虎榜双向柱已在 Phase 2 补齐）。

**非目标（后续迭代）**：多用户、自动下单、盘中历史胜率（次日收益）完整回测、DuckDB 盘后归档自动回测。

---

## 2. API 核对结论（与 PRD 的出入）

Base URL：`https://fuyao.aicubes.cn`；鉴权头 `X-api-key`；统一响应信封 `{code, message, request_id, data}`，`code=0` 成功。

| 结论 | 说明 |
|---|---|
| 板块/指数接口路径修正 | PRD 的 `/api/a-share/index/...` 应为 `/api/a-share-index/...`（连字符）：`catalog/ths-index-list`、`prices/snapshot`、`constituents/ths-index-list-by-stock`、`constituents/ths-stock-list` |
| 流通市值唯一来源 | `float_market_cap` 仅在 `/api/a-share/auction/snapshot` 返回；`limit-up-pool`、`prices/snapshot`、`valuations/snapshot`、`meta/tickers/list` 均不含市值 |
| 涨停池无成交额 | `limit-up-pool` 无 `turnover`，"封单/成交比"需用 `prices/snapshot` 或 `limit-break-pool` 的 `turnover` 补算 |
| 晋级率直接取 `page_boards` | `limit-up-statistics.page_boards` 的 `promotion_rate`：`two`→1→2、`three`→2→3、`four`→3→4、`five_plus`→5+（`one` 档为 `null`，首板无晋级率） |

**错误码约定**：`2001`/`2003` 鉴权失效 → 告警并停止采集；`4001`/HTTP 429 限流 → 指数退避重试；`1002`/`1003` 参数错误 → 记录日志。

---

## 3. 架构

单体 FastAPI 后端（进程内 APScheduler 轮询调度 + httpx 采集 + Redis 快照/Diff + DuckDB 归档），React 18 + Vite 前端。盘前静态预载 + 盘中分级轮询 + 盘后归档。

```text
同花顺 Fuyao API
      │  httpx AsyncClient + 令牌桶限流 + 指数退避
      ▼
┌───────────────── backend (FastAPI) ─────────────────┐
│ ths_client ─► market_jobs(APScheduler) ─► services    │
│                │ 快照 ─► snapshot_diff ─► Redis 旧帧  │
│                │ 归档 ─► DuckDB                        │
│                ▼                                      │
│  REST (routes_market)  +  WebSocket (/ws/radar)       │
└──────────────────────────────────────────────────────┘
      │ REST 冷启动 + WS 增量事件
      ▼
frontend (React + Zustand + TanStack Table)：三栏暗黑工作台
```

---

## 4. 后端设计

### 4.1 THS 客户端（`clients/ths_client.py`）

- 统一 `GET` 封装，自动拼 `X-api-key`，解包信封，`code≠0` 分类抛异常。
- `httpx.AsyncClient` 连接池复用；`tenacity` 对 429/4001 指数退避；`aiolimiter` 全局令牌桶限流（保守默认，防服务端动态限流）。

### 4.2 分级轮询（`schedulers/market_jobs.py`）

APScheduler `AsyncIOScheduler` 状态机，按交易日历 + 当前时刻自动切换：

| 时段 | 频率 | 接口 |
|---|---|---|
| 盘前 09:00（每日一次） | 静态字典 | `meta/tickers/list?asset_type=a-share`（代码/名称表）、`a-share-index/catalog/ths-index-list?tag=cn_concept`（概念目录） |
| 竞价 09:15–09:25 | 3–5s | `auction/snapshot?stage=live/final`（候选池，含 `float_market_cap`）、`auction-stock-opportunities`、`auction/short-term-benchmark` |
| 盘中 高频 | 3–5s | `limit-up-pool`（size=200 分页取全）、`limit-break-pool`、`prices/snapshot`（自选监控池，补 `turnover`）、`a-share-index/prices/snapshot`（主线题材指数） |
| 盘中 中频 | 30–60s | `limit-up-statistics`、`limit-down-pool`、`skyrocket-list`、`limit-up-ladder` |
| 事件触发 | 点击个股 | `ths-index-list-by-stock`、`anomaly-analysis-stock`、`dragon-tiger-stock-institution`（本地缓存 5 分钟） |
| 盘后 15:00+ | 归档 | DuckDB 落盘当日涨停池/炸板池/统计/竞价快照 |

### 4.3 快照 Diff 引擎（`services/snapshot_diff.py`）

当前帧 vs Redis 上一帧比对，广播事件：

- `NEW_LIMIT_UP`：新首板（新增 `continue_day_cnt==1` 标的）
- `SEAL_DROP_50PCT`：封单额 1 分钟内骤降 > 50%
- `RE_SEAL`：炸板池标的回封进涨停池
- `RANK_CHANGE`：飙升榜排名跃升

### 4.4 交易模式编码（`services/strategy_filter.py`）

阈值全部走 `core/config.py`（env 可配），不硬编码：

- **主线题材**：`limit_up_reason` 归一化词频聚合，涨停家数 Top3 为主线（带板块效应校验）。MVP 用词频聚合；概念指数成员映射留待后续。
  - 题材排序条的"板块涨跌幅"：把 `limit_up_reason` 关键词与 `ths-index-list?tag=cn_concept` 的概念指数名做模糊匹配，命中则用 `a-share-index/prices/snapshot` 取涨跌幅；未命中只显示家数、涨跌幅标 N/A（不阻塞主流程）。
- **首板**：`continue_day_cnt==1 && !is_st && float_market_cap<50亿 && limit_up_time<=10:30 && 题材∈主线`，按封板时间升序/封单额降序。
- **一进二**：昨日首板池 ∩ 今日 `continue_day_cnt==2`；竞价 `auction_pct≥2%` 或平开放量。
- **竞价抢筹**：`auction_pct∈[3%,7%] && auction_yesterday_ratio_pct` 放大。

### 4.5 流通市值缺口处理

9:25 用 `auction/snapshot?stage=final` 给候选池（昨日涨停池 ∪ 今日竞价机会，分批 ≤100）建立"流通市值字典"入 Redis。盘中新首板未入字典 → 标"市值未知"灰色提示，不直接滤掉。

---

## 5. 前端设计

暗黑极客风 `#0B0E14`；语义色：珊瑚红 `#FF3B5C`（涨停/流入）、琥珀金 `#FFB800`（炸板/预警）、翡翠绿 `#00D084`（跌停/流出）。12 列三栏 Grid。

- **顶部状态栏**：情绪温度计（涨停家数/炸板家数/封板率进度条）、连板晋级率胶囊（<20% 灰、>40% 呼吸灯）、交易阶段指示器。
- **左栏**：主线题材排序条（Top N：家数 + 板块涨跌幅）+ 人气飙升榜 Top15。
- **中栏作战池**：4 Tab（竞价抢筹/首板/一进二/炸板监控），TanStack Table 多列瞬时排序 + 行级闪光动画（新板琥珀闪光、封单骤降橙闪、回封红绿双拼）。
- **右栏**：精简连板天梯 + 个股透视镜（概念胶囊 + 异动解读 + 龙虎榜机构净买 + 重点监控警示横幅）。
- Zustand 订阅 WS 事件，仅重渲染变化行。

---

## 6. 数据流与容错

- 冷启动：REST 从 Redis 拉全量（首屏 ≤200ms）。
- 盘中：后端轮询 → Diff → WS `/ws/radar` 广播轻量事件 → 前端更新 store → 局部 DOM 闪烁。
- 容错：THS 异常时降级（保留最后状态 + "数据延迟/API 异常"横幅）；WS 自动重连；Redis 不可用时退化为进程内存态（日志告警）。

---

## 7. 目录结构（Monorepo）

```text
FAT-Radar/
├── docker-compose.yml          # backend + frontend + redis
├── .env.example                # THS_API_KEY、轮询间隔、策略阈值
├── backend/
│   ├── Dockerfile
│   ├── requirements.txt
│   └── app/
│       ├── main.py             # FastAPI 入口、生命周期（启停调度器）
│       ├── core/
│       │   ├── config.py       # 交易时段、轮询频率、策略阈值
│       │   ├── rate_limiter.py # 令牌桶限流
│       │   └── ws_manager.py   # WS 连接池与广播
│       ├── clients/ths_client.py
│       ├── schedulers/market_jobs.py
│       ├── services/
│       │   ├── snapshot_diff.py
│       │   ├── strategy_filter.py
│       │   └── sector_aggregator.py
│       ├── api/
│       │   ├── routes_market.py
│       │   └── ws_endpoint.py
│       ├── models/schemas.py
│       └── storage/
│           ├── redis_cache.py
│           └── duckdb_archive.py
└── frontend/
    ├── Dockerfile
    ├── package.json
    ├── vite.config.ts
    ├── tailwind.config.js
    └── src/
        ├── App.tsx
        ├── types/market.ts
        ├── services/api.ts
        ├── services/socket.ts
        ├── store/useRadarStore.ts
        ├── components/
        │   ├── TopStatusBar.tsx
        │   ├── LeftPanel/SectorPanel.tsx
        │   ├── CenterPool/ (AuctionTable / FirstBoardTable / OneToTwoTable / BreakPoolTable)
        │   └── RightInspector/ (LadderTree / StockLens)
        └── utils/formatters.ts
```

---

## 8. 测试策略

本会话网络访问受限、无法实测 API，用文档样例 JSON 做 fixture 单测：

- 响应解包与错误码分类（`ths_client`）
- Diff 引擎（新板 / 封单骤降 / 回封）
- 策略过滤（首板 / 一进二 / 竞价规则）
- 主线题材聚合（词频）
- 令牌桶限流

**启动后第一步**：实测 API 连通性，校准字段与限流阈值。

---

## 9. 后续迭代

Treemap 题材热力图、龙虎榜双向柱状图、概念指数成员映射（替代词频聚合）、盘后历史胜率回测（DuckDB）。
