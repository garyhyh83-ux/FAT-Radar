import fakeredis
from app.storage.redis_cache import RedisCache
from app.storage.duckdb_archive import DuckDBArchive
from app.services.daily_review import (
    build_review_context, generate_review,
    build_premarket_context, generate_premarket_review, build_system_prompt,
)


def _cache():
    c = RedisCache(fakeredis.FakeRedis())
    c.set_json("stats", {
        "seal_rate": 0.62, "limit_up_stock_count": 46, "open_stock_count": 12,
        "limit_down_stock_count": 8, "max_board": 7, "temperature": 68,
        "sentiment": {"phase": "发酵期", "advice": "进攻窗口"},
        "promotion_rates": {"1to2": 0.25, "2to3": 0.13},
    })
    c.set_json("main_sectors", [{"name": "储能", "limit_up_count": 6, "tsi": 72.0, "label": "主线", "seal_money": 6e8, "max_board": 4}])
    c.set_json("negative_sectors", [{"name": "白酒", "down_count": 4}])
    c.set_json("ladder", [
        {"date": "20261122", "boards": {
            "two_board": ["a", "b"], "three_board": ["c"],
            "four_board": [], "five_board": [], "six_board": [], "seven_over": ["d"],
        }},
        {"date": "20261121", "boards": {"two_board": ["x"]}},
    ])
    c.set_snapshot("limit_up_pool", {"a": {"seal_money": 2e8}, "b": {"seal_money": 3e8}})
    c.set_json("abnormal_monitor", [{"monitor_type": 1}, {"monitor_type": 2}, {"monitor_type": 3}])
    c.set_json("anomaly_analysis", [{"tag_name": "快速拉升"}, {"tag_name": "大涨"}])
    c.set_json("dragon_tiger", {"stock_count": 55, "stock_items": [
        {"org_net_value": 1e8, "hot_money_net_value": -0.5e8},
    ]})
    c.set_json("paper_trade", {"start_capital": 30000, "capital": 30900, "holding": None, "trades": [{}]})
    return c


def test_build_review_context():
    ctx = build_review_context(_cache())
    assert ctx["user_trades"] == []
    assert ctx["emotion"]["seal_rate"] == 0.62
    assert ctx["emotion"]["phase"] == "发酵期"
    assert ctx["main_sectors"][0]["name"] == "储能"
    assert ctx["main_sectors"][0]["seal_money"] == 6.0
    assert ctx["main_sectors"][0]["max_board"] == 4
    assert ctx["ladder"] == {"2板": 2, "3板": 1, "4板": 0, "5板": 0, "6板": 0, "7板+": 1}
    assert ctx["total_seal_money"] == 5.0
    assert ctx["abnormal"]["severe_count"] == 2
    assert ctx["abnormal"]["monitor_count"] == 1
    assert ctx["abnormal"]["anomaly_tags"] == ["快速拉升", "大涨"]
    assert ctx["dragon_tiger"]["org_net"] == 1e8
    assert ctx["paper_trade"]["return_pct"] == 3.0
    assert ctx["paper_trade"]["trade_count"] == 1


def test_build_review_context_with_user_trades():
    trades = [{"time": "10:48", "code": "002148", "name": "北纬科技", "operation": "buy", "quantity": 1500, "price": 10.08, "amount": 15120}]
    ctx = build_review_context(_cache(), trades)
    assert ctx["user_trades"] == trades


async def test_generate_review():
    class FakeLLM:
        async def chat(self, system, user, **kw):
            assert "模式三" in user
            return "## 市场大局与资金流向总结\n测试"
    content = await generate_review({"date": "2026-11-22"}, FakeLLM())
    assert "市场大局" in content


def test_build_premarket_context():
    c = _cache()
    c.set_json("hot_topics", [{"title": "算力政策"}, {"title": "储能招标"}])
    ctx = build_premarket_context(c, ["央行降准", "隔夜纳指涨"])
    assert ctx["yesterday"]["emotion"]["phase"] == "发酵期"
    assert ctx["overnight_news"] == ["央行降准", "隔夜纳指涨"]
    assert ctx["hot_topics"] == ["算力政策", "储能招标"]
    assert "date" in ctx and "date" not in ctx["yesterday"]


async def test_generate_premarket_review():
    class FakeLLM:
        async def chat(self, system, user, **kw):
            assert "模式一" in user
            return "## 大局观与情绪定调\n测试"
    content = await generate_premarket_review({"date": "2026-11-23"}, FakeLLM())
    assert "大局观" in content


def test_build_system_prompt():
    p = build_system_prompt()
    assert "硬约束" in p
    assert "只基于我提供的数据" in p  # 安全约束
    assert "首板" in p  # 角色定义已从 llm_role.md 加载
    assert "自定义追加" in build_system_prompt("自定义追加")


def test_report_persistence():
    db = DuckDBArchive(":memory:")
    db.save_report("2026-11-22", "afterhours", "复盘内容", 1795340241405)
    assert db.get_report("2026-11-22", "afterhours") == "复盘内容"
    assert db.get_report("2026-11-22", "premarket") is None
    assert db.list_report_dates() == ["2026-11-22"]


def test_user_trades_persistence():
    db = DuckDBArchive(":memory:")
    db.save_user_trades("2026-11-22", [
        {"time": "10:48:22", "code": "002148", "name": "北纬科技", "operation": "buy",
         "quantity": 1500, "price": 10.08, "amount": 15120.0,
         "contractNo": "c1", "orderTime": "10:48:22", "tradeNo": "t1"},
    ])
    rows = db.get_user_trades("2026-11-22")
    assert len(rows) == 1
    assert rows[0]["name"] == "北纬科技"
    assert rows[0]["quantity"] == 1500
    assert rows[0]["contractNo"] == "c1"
    assert db.get_user_trades("2026-11-23") == []
