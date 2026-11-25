from app.services.dragon_tiger_flow import compute_dragon_tiger_flow


class FlowFakeClient:
    async def get(self, path, **kw):
        params = kw.get("params") or {}
        if "trading-days" in path:
            return {"item": [
                {"date_ms": 0, "date": "20261116"},
                {"date_ms": 0, "date": "20261117"},
            ]}
        if "dragon-tiger-list" in path:
            return {"trade_date": params.get("date"), "stock_items": [
                {"name": "A", "net_value": 100, "range_days": 1,
                 "org_net_value": 40, "hot_money_net_value": 30,
                 "limit_reason": "芯片+半导体",
                 "concept_list": [{"name": "芯片"}, {"name": "半导体"}]},
                {"name": "B", "net_value": 200, "range_days": 1,
                 "org_net_value": 0, "hot_money_net_value": 100,
                 "limit_reason": "芯片",
                 "concept_list": [{"name": "芯片"}]},
                {"name": "D", "net_value": 30, "range_days": 1,
                 "org_net_value": 0, "hot_money_net_value": 0,
                 "concept_list": [{"name": "光模块"}]},  # 无 limit_reason，兜底用 concept_list[0]
                {"name": "C", "net_value": 50, "range_days": 3,
                 "org_net_value": 0, "hot_money_net_value": 0,
                 "concept_list": [{"name": "芯片"}]},
            ]}
        return None


async def test_compute_dragon_tiger_flow_attributes_by_primary_reason():
    result = await compute_dragon_tiger_flow(FlowFakeClient(), days=2)
    by_name = {c["name"]: c for c in result["concepts"]}
    # A: 芯片(100)；B: 芯片(200)；D: 光模块(30)。每天芯片 300、光模块 30，两天累计
    assert by_name["芯片"]["end"] == 600
    assert by_name["光模块"]["end"] == 60
    assert "半导体" not in by_name  # 不再等分到第二关键词「半导体」
    # 3 日榜被过滤，上榜股票数只计当日榜
    assert result["summary"]["stock_count"] == 3
