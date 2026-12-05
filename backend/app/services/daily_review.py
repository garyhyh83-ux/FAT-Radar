from __future__ import annotations
import json
from pathlib import Path
from app.core.config import now_cn

_LLM_ROLE_PATH = Path(__file__).resolve().parent.parent.parent / "llm_role.md"

_DEFAULT_ROLE = """你是 A 股短线打板复盘与盘前预案助手，服务专业打板选手。"""

# 固定的安全约束：由代码强制追加，不受 llm_role.md 影响
SAFETY_CONSTRAINTS = """硬约束（最高优先级，覆盖一切）：
1. 只基于我提供的数据回答，不得编造任何数字、股票名、盘口或事实。
2. 数据不足时明确列出需要我补充的字段，不要臆测。"""


def _load_role_prompt() -> str:
    try:
        return _LLM_ROLE_PATH.read_text(encoding="utf-8").strip()
    except Exception:
        return _DEFAULT_ROLE


def build_system_prompt(extra: str = "") -> str:
    """角色定义（llm_role.md）+ 安全约束 + 可选任务说明。"""
    parts = [_load_role_prompt(), SAFETY_CONSTRAINTS]
    if extra:
        parts.append(extra)
    return "\n\n".join(p for p in parts if p)


def build_review_context(cache, user_trades: list[dict] | None = None) -> dict:
    """从 Redis 缓存收集当天盘面数据，组装成精简 JSON（供 LLM 输入）。"""
    stats = cache.get_json("stats") or {}
    theme_rank = cache.get_json("theme_rank") or []
    negative_sectors = cache.get_json("negative_sectors") or []
    abnormal = cache.get_json("abnormal_monitor") or []
    anomaly = cache.get_json("anomaly_analysis") or []
    dragon_tiger = cache.get_json("dragon_tiger") or {}
    paper = cache.get_json("paper_trade") or {}

    sentiment = stats.get("sentiment") or {}
    promo = stats.get("promotion_rates") or {}

    severe_count = sum(1 for it in abnormal if it.get("monitor_type") in (1, 2))
    monitor_count = len(abnormal) - severe_count
    anomaly_tags = [it.get("tag_name") for it in anomaly if it.get("tag_name")]

    stock_items = dragon_tiger.get("stock_items") or []
    org_net = sum(it.get("org_net_value") or 0 for it in stock_items)
    hot_money_net = sum(it.get("hot_money_net_value") or 0 for it in stock_items)

    holding = paper.get("holding")
    start_capital = paper.get("start_capital") or 0
    final_value = paper.get("capital") or 0
    if holding:
        final_value += (holding.get("shares") or 0) * (holding.get("price") or 0)
    return_pct = round((final_value - start_capital) / start_capital * 100, 2) if start_capital else None

    # 涨停池（与连板天梯 UI 同源，实时准确）
    limit_up_pool = list((cache.get_snapshot("limit_up_pool") or {}).values())

    # 连板梯队（从涨停池按 continue_day_cnt 统计，与连板天梯 UI 口径一致）
    levels = {"2板": 0, "3板": 0, "4板": 0, "5板": 0, "6板": 0, "7板+": 0}
    for it in limit_up_pool:
        cnt = it.get("continue_day_cnt") or 0
        if cnt == 2:
            levels["2板"] += 1
        elif cnt == 3:
            levels["3板"] += 1
        elif cnt == 4:
            levels["4板"] += 1
        elif cnt == 5:
            levels["5板"] += 1
        elif cnt == 6:
            levels["6板"] += 1
        elif cnt >= 7:
            levels["7板+"] += 1

    # 涨停池总封单额（亿元，用最大封单额）
    total_seal_money = sum(it.get("max_seal_money") or it.get("seal_money") or 0 for it in limit_up_pool)

    # 炸板率 = 炸板家数 / (涨停家数 + 炸板家数)
    lu_cnt = stats.get("limit_up_stock_count") or 0
    open_cnt = stats.get("open_stock_count") or 0
    break_rate = round(open_cnt / (lu_cnt + open_cnt), 4) if (lu_cnt + open_cnt) else 0.0

    return {
        "date": now_cn().strftime("%Y-%m-%d"),
        "user_trades": user_trades or [],
        "emotion": {
            "seal_rate": stats.get("seal_rate"),
            "limit_up_count": stats.get("limit_up_stock_count"),
            "open_count": stats.get("open_stock_count"),
            "break_rate": break_rate,
            "limit_down_count": stats.get("limit_down_stock_count"),
            "max_board": stats.get("max_board"),
            "temperature": stats.get("temperature"),
            "phase": sentiment.get("phase"),
            "advice": sentiment.get("advice"),
            "promotion_1to2": promo.get("1to2"),
            "promotion_2to3": promo.get("2to3"),
        },
        "ladder": levels,
        "total_seal_money": round(total_seal_money / 1e8, 2),
        "main_sectors": [
            {
                "name": t.get("name"),
                "sub_concept": t.get("sub_concept"),
                "lu": t.get("lu"),
                "score": t.get("score"),
                "board": t.get("board"),
                "seal_money": round((t.get("seal") or 0) / 1e8, 2),
            }
            for t in theme_rank[:3]
        ],
        "negative_sectors": [
            {"name": s.get("name"), "down_count": s.get("down_count")}
            for s in negative_sectors[:3]
        ],
        "abnormal": {
            "severe_count": severe_count,
            "monitor_count": monitor_count,
            "anomaly_tags": anomaly_tags[:10],
        },
        "dragon_tiger": {
            "stock_count": dragon_tiger.get("stock_count"),
            "org_net": org_net,
            "hot_money_net": hot_money_net,
        },
        "paper_trade": {
            "holding": holding.get("name") if holding else None,
            "return_pct": return_pct,
            "trade_count": len(paper.get("trades") or []),
        },
    }


async def generate_review(context: dict, llm) -> str:
    """把上下文转成 User Prompt，调 LLM，返回 Markdown。"""
    user = (
        "盘后复盘数据（JSON）：\n\n"
        f"{json.dumps(context, ensure_ascii=False)}\n\n"
        "请按「模式三：盘后深度复盘文档」输出。"
    )
    return await llm.chat(build_system_prompt(), user)


def build_premarket_context(cache, overnight_titles: list[str], user_trades: list[dict] | None = None, user_positions: list[dict] | None = None) -> dict:
    """盘前简报上下文：昨日盘面数据 + 隔夜快讯标题 + 热门专题 + 用户持仓交割。"""
    market = build_review_context(cache, user_trades)
    market.pop("date", None)
    market["user_positions"] = user_positions or []
    return {
        "date": now_cn().strftime("%Y-%m-%d"),
        "yesterday": market,
        "overnight_news": overnight_titles,
        "hot_topics": [t.get("title") for t in (cache.get_json("hot_topics") or [])][:5],
    }


async def generate_premarket_review(context: dict, llm) -> str:
    """盘前预案 Prompt，返回 Markdown。"""
    user = (
        "盘前数据（JSON）：\n\n"
        f"{json.dumps(context, ensure_ascii=False)}\n\n"
        "请按「模式一：盘前交易推演文档」输出。"
    )
    return await llm.chat(build_system_prompt(), user)


async def generate_potential_themes(context: dict, llm) -> list:
    """今日潜力题材：从盘前数据中提取 3 个最可能爆发的题材（结构化 JSON）。"""
    user = (
        "盘前数据（JSON）：\n\n"
        f"{json.dumps(context, ensure_ascii=False)}\n\n"
        "分析今日最可能爆发的 3 个题材，每个给出名称和一句话爆发逻辑（催化剂/资金/预期差）。\n"
        "注意：排除「国企改革」「央企重组」「并购重组」等泛化标签题材，只输出有明确产业催化 + 有连板梯队或资金容量的题材。"
        "只输出 JSON 数组，格式：[{\"name\":\"题材名\",\"reason\":\"一句话逻辑\"}]，最多 3 个。不要输出任何其他文字。"
    )
    content = await llm.chat(build_system_prompt(), user)
    themes = parse_json_array(content)
    # 硬过滤泛化标签题材
    themes = [t for t in themes if not any(kw in (t.get("name") or "") for kw in ("国企", "央企"))]
    return themes


async def generate_theme_judgment(pool_data: list[dict], llm) -> list:
    """主线题材判定（LLM）：把涨停池数据给大模型，判断主线题材 + 梯队完整度。"""
    user = (
        "以下是今日涨停股数据（JSON）：\n\n"
        f"{json.dumps(pool_data, ensure_ascii=False)}\n\n"
        "请按「题材主线判定」规则，把这些涨停股按涨停原因归类为主题，并判断每个主题的梯队完整度。\n"
        "归类规则：\n"
        "1. 一只股票按涨停原因的多个关键词，应同时归入多个主题（如「华为昇腾+算力+机器人」应同时归入华为昇腾算力和机器人两个主题）。\n"
        "2. 参考 concepts 字段（同花顺概念标签）辅助归类，concepts 里明确标了某个主题（如「量子科技」）就应归入该主题，即使涨停原因里的关键词不直白。\n"
        "3. 按涨停原因判断驱动概念，不要把「覆铜板」归为有色资源、「铝电解电容器」归为有色资源。\n"
        "4. 不要把「国企改革」「央企」「重组」「并购」等泛化标签单独作为题材——它们是共性标签（很多票都带），不是驱动涨停的产业题材；这些票要归到它真正的产业题材（军工、算力、机器人等）。\n"
        "梯队完整度规则（看连板梯队，有连板梯队的优先于全首板）：\n"
        "- 完整：≥3板且有2板梯队（有4板/3板/2板/首板的完整梯队）\n"
        "- 半完整：有2板或有3板但缺2板梯队\n"
        "- 空心：全首板零高度（无2板及以上）\n"
        "- 过载：广度≥30且全首板\n"
        "- 零星异动：零高度且广度<3\n"
        "只输出 JSON 数组，格式：[{\"name\":\"主题名\",\"lu\":涨停家数,\"board\":最高板,\"completeness\":\"完整\",\"sub_concept\":\"最强子概念\",\"codes\":[\"股票代码\"]}]，最多10个。不要输出任何其他文字。"
    )
    content = await llm.chat(build_system_prompt(), user)
    themes = parse_json_array(content)
    # 硬过滤泛化标签题材（国企/央企等共性标签不是驱动产业题材）
    themes = [t for t in themes if not any(kw in (t.get("name") or "") for kw in ("国企", "央企"))]
    # 后端强制按梯队完整度降序（完整>半完整>空心>过载>零星异动），同档按最高板降序
    order = {"完整": 4, "半完整": 3, "空心": 2, "过载": 1, "零星异动": 0}
    themes.sort(key=lambda x: (-order.get(x.get("completeness", ""), 0), -(x.get("board") or 0)))
    return themes


def build_intraday_context(cache) -> dict:
    """盘中实时上下文：情绪 + 主线（含爆发原因）+ 炸板数。"""
    stats = cache.get_json("stats") or {}
    sentiment = stats.get("sentiment") or {}
    theme_rank = cache.get_json("theme_rank") or []
    break_pool = cache.get_snapshot("break_pool") or {}
    limit_up_pool = list((cache.get_snapshot("limit_up_pool") or {}).values())

    mainline = theme_rank[0] if theme_rank else None
    mainline_codes = set(mainline.get("codes") or []) if mainline else set()
    mainline_reasons: list[str] = []
    if mainline:
        seen: list[str] = []
        for it in limit_up_pool:
            if it.get("thscode") in mainline_codes:
                r = it.get("limit_up_reason")
                if r and r not in seen:
                    seen.append(r)
        mainline_reasons = seen[:8]

    return {
        "time": now_cn().strftime("%H:%M"),
        "emotion": {
            "seal_rate": stats.get("seal_rate"),
            "limit_up_count": stats.get("limit_up_stock_count"),
            "open_count": stats.get("open_stock_count"),
            "limit_down_count": stats.get("limit_down_stock_count"),
            "temperature": stats.get("temperature"),
            "phase": sentiment.get("phase"),
        },
        "main_sectors": [
            {"name": t.get("name"), "sub_concept": t.get("sub_concept"), "lu": t.get("lu"), "score": t.get("score")}
            for t in theme_rank[:3]
        ],
        "mainline": {
            "name": (mainline or {}).get("name"),
            "sub_concept": (mainline or {}).get("sub_concept"),
            "lu": (mainline or {}).get("lu"),
            "score": (mainline or {}).get("score"),
            "reasons": mainline_reasons,
        },
        "break_count": len(break_pool),
    }


async def generate_intraday_summary(context: dict, llm) -> str:
    """盘中一句话盘面综述。"""
    user = (
        "盘中实时数据（JSON）：\n\n"
        f"{json.dumps(context, ensure_ascii=False)}\n\n"
        "用一句话（≤80字）概括当前盘面，指出最值得注意的变化（情绪/主线/风险）。"
        "若存在主线题材，务必说明主线爆发的核心原因，并用 **双星号** 把「主线名称+爆发原因」括起来。"
    )
    return await llm.chat(build_system_prompt("这是盘中盘面综述，保持极简电报风格。"), user)


async def generate_sector_logic(context: dict, llm) -> str:
    """主线题材逻辑解读：为什么这个题材强。"""
    user = (
        "题材数据（JSON）：\n\n"
        f"{json.dumps(context, ensure_ascii=False)}\n\n"
        "请解释这个题材为什么强：用一句话概括核心催化，再列举1~2个代表性涨停股佐证。"
    )
    return await llm.chat(build_system_prompt(), user)


async def generate_stock_decision(context: dict, llm) -> str:
    """个股决策摘要：利好/利空/结论。"""
    user = (
        "个股数据（JSON）：\n\n"
        f"{json.dumps(context, ensure_ascii=False)}\n\n"
        "请输出三段：\n1. 利好：\n2. 利空：\n3. 结论（三选一：适合打板 / 观望 / 回避 + 一句话理由）。"
    )
    return await llm.chat(build_system_prompt(), user)


async def generate_attribution(context: dict, llm) -> str:
    """模拟盘策略归因。"""
    user = (
        "模拟盘交易数据（JSON）：\n\n"
        f"{json.dumps(context, ensure_ascii=False)}\n\n"
        "分析这套策略的盈亏规律：指出在什么市场环境下有效/失效，哪些买卖方法贡献了收益，给出改进方向。"
    )
    return await llm.chat(build_system_prompt(), user)


async def generate_intraday_chat(context: dict, message: str, llm) -> str:
    """模式二：盘中实时参谋（用户提问）。"""
    user = (
        "盘中实时数据（JSON）：\n\n"
        f"{json.dumps(context, ensure_ascii=False)}\n\n"
        f"我的问题/盘口现象：{message}\n\n"
        "请按「模式二：盘中实时参谋与风控」的极简电报风格回复。"
    )
    return await llm.chat(build_system_prompt("现在是盘中，按模式二回复。"), user)


async def generate_next_day_candidates(context: dict, llm) -> str:
    """次日一进二候选：AI 从今日首板中筛选。"""
    user = (
        "今日盘面数据（JSON）：\n\n"
        f"{json.dumps(context, ensure_ascii=False)}\n\n"
        "筛选出最适合次日做一进二（1板→2板）的个股，重点关注：主线延续、爆量换手、封单质量、题材逻辑。"
        "只输出 JSON 数组，格式：[{\"thscode\":\"股票代码\",\"name\":\"名称\",\"reason\":\"一句话理由\"}]，最多 10 只。不要输出任何其他文字。"
    )
    return await llm.chat(build_system_prompt(), user)


def parse_json_array(content: str) -> list:
    """从 LLM 输出中提取 JSON 数组（容错 markdown 围栏/多余文字）。"""
    text = (content or "").strip()
    if text.startswith("```"):
        text = text.strip("`")
        if text.startswith("json"):
            text = text[4:]
    start = text.find("[")
    end = text.rfind("]")
    if start == -1 or end == -1 or end <= start:
        return []
    try:
        data = json.loads(text[start:end + 1])
        return data if isinstance(data, list) else []
    except Exception:
        return []
