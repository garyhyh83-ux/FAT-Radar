from app.core.config import Settings, detect_phase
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
    assert detect_phase(datetime(2026, 11, 16, 9, 28)) == "premarket"


def test_detect_phase_lunch():
    assert detect_phase(datetime(2026, 11, 16, 12, 0)) == "lunch"
