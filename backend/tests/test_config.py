from app.core.config import Settings, detect_phase, now_cn
from datetime import datetime

def test_detect_phase_intraday():
    assert detect_phase(datetime(2026, 11, 16, 10, 0)) == "intraday"

def test_detect_phase_auction():
    assert detect_phase(datetime(2026, 11, 16, 9, 20)) == "auction"

def test_detect_phase_premarket():
    assert detect_phase(datetime(2026, 11, 16, 9, 5)) == "premarket"

def test_detect_phase_afterhours():
    assert detect_phase(datetime(2026, 11, 16, 15, 30)) == "afterhours"

def test_detect_phase_weekend():
    # 2026-11-15 是周日
    assert detect_phase(datetime(2026, 11, 15, 10, 0)) == "closed"

def test_detect_phase_preopen_gap():
    # 9:25-9:30 开盘前仍算竞价，继续轮询避免数据滞后
    assert detect_phase(datetime(2026, 11, 16, 9, 28)) == "auction"


def test_detect_phase_lunch():
    assert detect_phase(datetime(2026, 11, 16, 12, 0)) == "lunch"


def test_now_cn_is_asia_shanghai():
    assert now_cn().tzinfo is not None
    assert str(now_cn().tzinfo) == "Asia/Shanghai"
