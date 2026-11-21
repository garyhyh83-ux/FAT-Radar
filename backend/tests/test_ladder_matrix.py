from app.services.ladder_matrix import compute_ladder_matrix


class LadderFakeClient:
    def __init__(self):
        self.pool_date_ms = None

    async def get(self, path, **kw):
        params = kw.get("params") or {}
        if "limit-up-ladder" in path:
            return {
                "window": {"date_list": ["2026-11-20", "2026-11-19"]},
                "item": [
                    {"date": "2026-11-20", "boards": {
                        "two_board": [{"name": "A", "board_num": 2}],
                        "three_board": [{"name": "B", "board_num": 3}],
                        "four_board": [], "five_board": [], "six_board": [],
                        "seven_over": [{"name": "C", "board_num": 7}],
                    }},
                    {"date": "2026-11-19", "boards": {
                        "two_board": [], "three_board": [], "four_board": [],
                        "five_board": [], "six_board": [], "seven_over": [],
                    }},
                ],
            }
        if "limit-up-pool" in path:
            self.pool_date_ms = params.get("date_ms")
            return {
                "pagination": {"total": 3},
                "item": [
                    {"name": "A", "continue_day_cnt": 7, "limit_up_reason": "芯片"},
                    {"name": "B", "continue_day_cnt": 3, "limit_up_reason": "算力"},
                    {"name": "D", "continue_day_cnt": 1, "limit_up_reason": None},
                ],
            }
        return None


async def test_compute_ladder_matrix(tmp_path):
    client = LadderFakeClient()
    result = await compute_ladder_matrix(client, tmp_path)
    assert result["trade_date"] == "2026-11-20"
    assert result["limit_up_count"] == 3
    assert result["max_board"] == 7
    # 目标交易日正确转成毫秒戳传给涨停池
    assert isinstance(client.pool_date_ms, int) and client.pool_date_ms > 0
    # 矩阵第一行（最新交易日）各板位数量：2板=1, 3板=1, 7板+=1
    assert result["matrix"]["rows"][0]["counts"] == [1, 1, 0, 0, 0, 1]
    # 近 30 日最高板高度：最新 7 板，次日空集为 None
    assert result["max_board_trend"][0]["max_board"] == 7
    assert result["max_board_trend"][1]["max_board"] is None
    # 各连板层级数量：首板 1、3板 1、7板 1
    levels = {b["level"]: b["count"] for b in result["board_level_counts"]}
    assert levels == {1: 1, 3: 1, 7: 1}
    # 完整天梯结果写入临时文件
    assert (tmp_path / "limit_up_ladder_full.json").exists()
