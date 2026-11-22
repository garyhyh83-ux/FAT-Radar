# FAT-Radar 同花顺短线模式看盘系统

基于同花顺（Fuyao）公开 REST API 的 A 股短线看盘终端：首板 / 一进二 / 炸板回封监控 + 题材主线 + 集合竞价抢筹 + 情绪/晋级率回测 + 龙虎榜 + 模拟盘 + 持仓股 + **大模型 AI 助手**（盘前推演 / 盘中参谋 / 盘后复盘 / 盘中综述 / 题材逻辑 / 个股决策 / 模拟盘归因）。

- 后端：FastAPI + APScheduler 分级轮询 + Redis 实时快照 + DuckDB 盘后归档 + DeepSeek 大模型接入
- 前端：React 18 + TypeScript + Vite + TailwindCSS（暗黑极客风三栏工作台）

## 目录结构

```
├── docker-compose.yml      # 编排 backend / frontend / redis
├── .env.example            # 环境变量模板（THS_API_KEY / LLM_API_KEY 等）
├── backend/                # FastAPI 后端
│   ├── Dockerfile
│   ├── requirements.txt
│   ├── llm_role.md         # 大模型角色定位（三阶段工作模式，可自定义）
│   └── app/
├── frontend/               # React 前端
│   ├── Dockerfile
│   ├── nginx.conf          # 反代 /api 与 /ws 到 backend
│   ├── vite.config.ts
│   └── src/
├── docs/
│   ├── 大模型接入设计方案.md  # 大模型接入设计（已全阶段落地）
│   ├── 部署文档.md            # 部署文档
│   └── 盘前检查清单.md
└── prd.md                  # 产品与技术方案
```

## 本地开发

### 后端

```bash
cd backend
pip install -r requirements.txt
uvicorn app.main:app --reload
```

后端默认监听 `http://localhost:8000`，健康检查 `GET /api/health`。本地运行时需要本机有 Redis（默认 `redis://localhost:6379/0`），也可通过 `.env` 覆盖（复制 `.env.example` 为 `.env` 并填入 `THS_API_KEY`）。启用 AI 助手功能需额外配置 `LLM_API_KEY`（DeepSeek）。

### 前端

```bash
cd frontend
npm install
npm run dev
```

> 注意：`vite.config.ts` 里的 proxy 目标 `backend:8000` 仅在 Docker 网络内可用（nginx 已处理好反代，Docker 部署无需改）。**本地 dev 时**需要把 `/api`、`/ws` 的 target 改成：
>
> - `/api` → `http://localhost:8000`
> - `/ws` → `ws://localhost:8000`

## Docker 启动

```bash
cp .env.example .env
# 编辑 .env，填入真实 THS_API_KEY
docker compose up --build
```

启动完成后浏览器打开 <http://localhost:5173>（nginx 反代 `/api`、`/ws` 到 backend 容器）。

## 启动后第一步实测 API

用真实 Key 依次验证同花顺 Fuyao API 是否连通、返回字段是否与后端 `schemas.py` 一致：

```bash
KEY="你的THS_API_KEY"
BASE="https://fuyao.aicubes.cn"

# 1. 涨停统计（情绪温度计 / 封板率）
curl -s -H "X-api-key: $KEY" "$BASE/api/a-share/special-data/limit-up-statistics"

# 2. 涨停池（首板 / 一进二 / 炸板监控数据源）
curl -s -H "X-api-key: $KEY" "$BASE/api/a-share/special-data/limit-up-pool?page=1&size=3&sort_field=limit_up_time"

# 3. 概念指数目录（题材主线，注意路径为 /api/a-share-index/）
curl -s -H "X-api-key: $KEY" "$BASE/api/a-share-index/catalog/ths-index-list?tag=cn_concept"

# 4. 竞价快照（验证 float_market_cap 字段）
curl -s -H "X-api-key: $KEY" "$BASE/api/a-share/auction/snapshot?thscodes=600519.SH&stage=final"
```

每个接口期望返回 `"code": 0`；若返回 `code` 为 `2001` / `2003`，说明 API Key 失效。

## 盘前检查清单

首个真实交易日启动前，按 [docs/盘前检查清单.md](docs/盘前检查清单.md) 逐项自检（数据链路是否正常出数、市值字典是否建好、限流排查）。

## 设计文档

- 产品功能说明书（as-built）：[prd.md](prd.md)
- 大模型接入设计方案：[docs/大模型接入设计方案.md](docs/大模型接入设计方案.md)
- 部署文档：[docs/部署文档.md](docs/部署文档.md)
- 盘前检查清单：[docs/盘前检查清单.md](docs/盘前检查清单.md)
