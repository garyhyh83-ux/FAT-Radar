from __future__ import annotations

START_CAPITAL = 30_000.0

SELL_METHODS = ["auction", "t0945", "t1000", "ma_break"]
SELL_LABELS = {
    "auction": "集合竞价开盘价",
    "t0945": "9:45 定时",
    "t1000": "10:00 定时",
    "ma_break": "跌破均线",
}


def simulate_trade(archive, days: int, start_capital: float = START_CAPITAL) -> dict:
    """主线首板打板 + 次日卖（四种卖法独立回测）。主线 = 主题聚类 top1。"""
    dates = sorted(archive.trading_dates(days))
    bars = archive.bars_map(dates)

    # 预加载每日涨停池
    day_pool: dict[str, list[dict]] = {}
    for d in dates:
        day_pool[d] = archive.pool_rows(d)

    # 每日主线（主题聚类 top1 主题的股票代码）
    mainline: dict[str, tuple[str | None, set[str]]] = {}
    for d in dates:
        mainline[d] = _mainline_theme(day_pool[d])

    results = {}
    for method in SELL_METHODS:
        results[method] = _run_method(method, dates, bars, day_pool, mainline, start_capital)

    return {
        "days": days,
        "start_capital": start_capital,
        "methods": results,
        "trade_dates": dates,
    }


def _mainline_theme(pool: list[dict]) -> tuple[str | None, set[str]]:
    """主题聚类选主线：返回 (主线主题名, 主线股票代码集合)。"""
    from app.services.theme_cluster import cluster_themes, theme_rank
    normalized = [{
        "thscode": it.get("thscode"),
        "limit_up_reason": it.get("limit_up_reason") or it.get("reason"),
        "max_seal_money": it.get("max_seal_money") or it.get("seal_money") or 0,
        "continue_day_cnt": it.get("continue_day_cnt") or 1,
    } for it in pool]
    rank = theme_rank(cluster_themes(normalized))
    if not rank:
        return None, set()
    top = rank[0]
    return top.get("name"), set(top.get("codes") or [])


def _run_method(method, dates, bars, day_pool, mainline, start_capital) -> dict:
    capital = start_capital
    trades = []
    curve = []
    holding = None  # {code, name, buy_date, price, shares, concept}

    for d in dates:
        bought_today = None

        # 1. 卖出（有持仓时）
        if holding:
            code = holding["code"]
            sealed = _is_sealed(day_pool.get(d, []), code)
            if not sealed:
                bar = bars.get((d, code))
                sell_price = _sell_price(method, bar)
                if sell_price is not None and bar is not None:
                    shares = holding["shares"]
                    amount = sell_price * shares
                    pnl = amount - holding["price"] * shares
                    trades.append({
                        "name": holding["name"],
                        "code": code,
                        "concept": holding["concept"],
                        "buy_date": holding["buy_date"],
                        "buy_time": holding.get("buy_time"),
                        "buy_price": round(holding["price"], 2),
                        "sell_date": d,
                        "sell_price": round(sell_price, 2),
                        "sell_method": SELL_LABELS[method],
                        "shares": shares,
                        "pnl": round(pnl, 2),
                        "pnl_pct": round(pnl / (holding["price"] * shares), 4) if holding["price"] * shares else 0.0,
                    })
                    capital = amount
                    holding = None

        # 2. 买入（空仓时）
        if not holding:
            ml_name, ml_codes = mainline.get(d) or (None, set())
            if ml_codes:
                buy = _find_first_board(day_pool.get(d, []), ml_codes, ml_name, bars, d)
                if buy:
                    shares = int(capital / buy["price"] / 100) * 100
                    if shares > 0:
                        holding = {
                            "code": buy["code"],
                            "name": buy["name"],
                            "concept": buy["concept"],
                            "buy_date": d,
                            "buy_time": buy.get("time"),
                            "price": buy["price"],
                            "shares": shares,
                        }
                        capital -= shares * buy["price"]  # 扣减买入金额
                        bought_today = {"name": buy["name"], "code": buy["code"]}

        # 3. 当日净值（现金 + 持仓市值）
        value = capital
        if holding:
            bar = bars.get((d, holding["code"]))
            price = bar["close"] if bar and bar.get("close") else holding["price"]
            value += holding["shares"] * price
        curve.append({
            "date": d,
            "value": round(value, 2),
            "bought": bought_today,
            "holding": {"name": holding["name"], "code": holding["code"]} if holding else None,
        })

    final_value = capital
    if holding:
        # 期末仍未卖出：按最后一天收盘价估值
        last_bar = bars.get((dates[-1], holding["code"]))
        final_value = capital + holding["shares"] * (last_bar["close"] if last_bar and last_bar.get("close") else holding["price"])

    # 期末仍持仓：追加为「持仓中」记录，sell 字段为空
    if holding:
        trades.append({
            "name": holding["name"],
            "code": holding["code"],
            "concept": holding["concept"],
            "buy_date": holding["buy_date"],
            "buy_time": holding.get("buy_time"),
            "buy_price": round(holding["price"], 2),
            "sell_date": None,
            "sell_price": None,
            "sell_method": "持仓中",
            "shares": holding["shares"],
            "pnl": None,
            "pnl_pct": None,
        })

    return {
        "label": SELL_LABELS[method],
        "trades": trades,
        "curve": curve,
        "final_value": round(final_value, 2),
        "return_pct": round((final_value - start_capital) / start_capital * 100, 2),
        "trade_count": len(trades),
    }


def _is_sealed(pool: list[dict], code: str) -> bool:
    """是否当日封板（在涨停池里）。"""
    return any(it["thscode"] == code for it in pool)


def _find_first_board(pool: list[dict], mainline_codes: set[str], theme_name: str | None, bars, date: str) -> dict | None:
    """主线主题里第一个上板的首板（continue_day_cnt==1，涨停时间最早）。"""
    candidates = []
    for it in pool:
        if it.get("thscode") not in mainline_codes:
            continue
        if (it.get("continue_day_cnt") or 0) != 1:
            continue
        bar = bars.get((date, it["thscode"]))
        if not bar or not bar.get("close"):
            continue
        candidates.append({
            "code": it["thscode"],
            "name": it["name"],
            "concept": theme_name,
            "price": bar["close"],  # 涨停价 ≈ 收盘价
            "time": it.get("limit_up_time") or "99:99",
        })
    if not candidates:
        return None
    candidates.sort(key=lambda x: x["time"])
    return candidates[0]


def _sell_price(method: str, bar) -> float | None:
    """卖出价（日线近似）。bar 为 {open, close} 或 None。"""
    if not bar:
        return None
    if method == "auction":
        return bar["open"]
    if method == "t0945":
        return bar["open"]
    if method == "t1000":
        return bar["open"]
    if method == "ma_break":
        # 近似：阴线（收盘 < 开盘）则按开盘卖；阳线则继续持有
        if bar.get("close") is not None and bar.get("open") is not None and bar["close"] < bar["open"]:
            return bar["open"]
        return None
    return bar["open"]


def init_paper_state(start_capital: float = START_CAPITAL) -> dict:
    """实时模拟盘初始状态。"""
    return {
        "start_capital": start_capital,
        "capital": start_capital,
        "holding": None,
        "trades": [],
        "curve": [],
        "last_date": None,
    }


def advance_paper_trade(state: dict, date: str, pool: list[dict],
                        open_price_map: dict[str, float],
                        close_price_map: dict[str, float]) -> dict:
    """实时模拟盘单日推进：卖出（集合竞价开盘价）→ 买入（主线首板涨停价）→ 记净值。"""
    holding = state["holding"]

    # 1. 卖出（有持仓且非买入日）
    if holding and holding["buy_date"] != date:
        code = holding["code"]
        if not _is_sealed(pool, code):
            open_price = open_price_map.get(code)
            if open_price:
                shares = holding["shares"]
                amount = open_price * shares
                pnl = amount - holding["price"] * shares
                state["trades"].append({
                    "name": holding["name"],
                    "code": code,
                    "concept": holding["concept"],
                    "buy_date": holding["buy_date"],
                    "buy_time": holding.get("buy_time"),
                    "buy_price": round(holding["price"], 2),
                    "sell_date": date,
                    "sell_price": round(open_price, 2),
                    "sell_method": "集合竞价开盘价",
                    "shares": shares,
                    "pnl": round(pnl, 2),
                    "pnl_pct": round(pnl / (holding["price"] * shares), 4) if holding["price"] * shares else 0.0,
                })
                state["capital"] = amount
                holding = None
                state["holding"] = None

    # 2. 买入（空仓）
    if not holding:
        ml_name, ml_codes = _mainline_theme(pool)
        if ml_codes:
            buy = _find_first_board_live(pool, ml_codes, ml_name, close_price_map)
            if buy:
                shares = int(state["capital"] / buy["price"] / 100) * 100
                if shares > 0:
                    state["holding"] = {
                        "code": buy["code"],
                        "name": buy["name"],
                        "concept": buy["concept"],
                        "buy_date": date,
                        "buy_time": buy.get("time"),
                        "price": buy["price"],
                        "shares": shares,
                    }
                    state["capital"] -= shares * buy["price"]

    # 3. 当日净值
    value = state["capital"]
    h = state["holding"]
    if h:
        price = close_price_map.get(h["code"], h["price"])
        value += h["shares"] * price
    state["curve"].append({"date": date, "value": round(value, 2)})
    state["last_date"] = date
    return state


def _find_first_board_live(pool: list[dict], mainline_codes: set[str], theme_name: str | None,
                           close_price_map: dict[str, float]) -> dict | None:
    """实时：主线主题里第一个上板的首板（continue_day_cnt==1，涨停时间最早）。"""
    candidates = []
    for it in pool:
        if it.get("thscode") not in mainline_codes:
            continue
        if (it.get("continue_day_cnt") or 0) != 1:
            continue
        price = close_price_map.get(it["thscode"])
        if not price:
            continue
        candidates.append({
            "code": it["thscode"],
            "name": it["name"],
            "concept": theme_name,
            "price": price,
            "time": it.get("limit_up_time") or "99:99",
        })
    if not candidates:
        return None
    candidates.sort(key=lambda x: x["time"])
    return candidates[0]
