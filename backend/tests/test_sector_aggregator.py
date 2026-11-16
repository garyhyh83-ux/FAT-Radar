from app.models.schemas import LimitUpPoolItem
from app.services.sector_aggregator import aggregate_sectors, fuzzy_match_index, is_noise_concept


def _item(code, reason):
    return LimitUpPoolItem(
        thscode=code, ticker=code[:6], name="x", is_st=False, is_new=False,
        last_price=10.0, price_change_ratio_pct=10.0, limit_up_time="09:40",
        limit_up_reason=reason, continue_day_text="首板", continue_day_cnt=1,
        seal_money=1e8, max_seal_money=1e8, open_times=0,
    )


def test_aggregate_sectors_counts_and_sorts():
    pool = [
        _item("000001.SZ", "机器人"),
        _item("000002.SZ", "机器人"),
        _item("000003.SZ", "AI应用"),
        _item("000004.SZ", None),
    ]
    result = aggregate_sectors(pool)
    assert result[0] == {"name": "机器人", "limit_up_count": 2}
    assert result[1] == {"name": "AI应用", "limit_up_count": 1}


def test_aggregate_splits_compound_reason():
    pool = [
        _item("000001.SZ", "机器人+AI"),
        _item("000002.SZ", "机器人+减速器"),
        _item("000003.SZ", "AI+算力"),
    ]
    counts = {r["name"]: r["limit_up_count"] for r in aggregate_sectors(pool)}
    assert counts["机器人"] == 2
    assert counts["AI"] == 2
    assert counts["减速器"] == 1
    assert counts["算力"] == 1


def test_split_reason():
    from app.services.sector_aggregator import split_reason
    assert split_reason("AI眼镜+染料化学+消费电子") == ["AI眼镜", "染料化学", "消费电子"]
    assert split_reason("机器人") == ["机器人"]
    assert split_reason(None) == []
    assert split_reason("") == []


def test_fuzzy_match_exact():
    catalog = {"白酒概念": "886042.TI"}
    assert fuzzy_match_index("白酒概念", catalog) == "886042.TI"


def test_fuzzy_match_contains():
    catalog = {"白酒概念": "886042.TI"}
    assert fuzzy_match_index("白酒", catalog) == "886042.TI"


def test_is_noise_concept():
    assert is_noise_concept("融资融券") is True
    assert is_noise_concept("深股通") is True
    assert is_noise_concept("沪股通") is True
    assert is_noise_concept("ST板块") is True
    assert is_noise_concept("粤港澳大湾区") is True
    assert is_noise_concept("国企改革") is False
    assert is_noise_concept("机器人概念") is False
    assert is_noise_concept(None) is True
