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
                 "concept_list": [{"name": "芯片"}, {"name": "半导体"}]},
                {"name": "B", "net_value": 200, "range_days": 1,
                 "org_net_value": 0, "hot_money_net_value": 100,
                 "concept_list": [{"name": "芯片"}]},
                {"name": "C", "net_value": 50, "range_days": 3,
                 "org_net_value": 0, "hot_money_net_value": 0,
                 "concept_list": [{"name": "芯片"}]},
            ]}
        return None


async def test_compute_dragon_tiger_flow_splits_by_concept():
    result = await compute_dragon_tiger_flow(FlowFakeClient(), days=2)
    by_name = {c["name"]: c for c in result["concepts"]}
    # A 有 2 概念 net=100 -> 各 50；B 有 1 概念 net=200 -> 芯片 200；每天芯片 250、半导体 50；两天累计
    assert by_name["芯片"]["end"] == 500
    assert by_name["半导体"]["end"] == 100
    # 3 日榜被过滤，不上榜股票数只计当日榜
    assert result["summary"]["stock_count"] == 2
