from __future__ import annotations
import json
import duckdb


class DuckDBArchive:
    def __init__(self, path: str):
        self._conn = duckdb.connect(path)
        self._init()

    def _init(self) -> None:
        self._conn.execute(
            """
            CREATE TABLE IF NOT EXISTS limit_up_pool (
                date VARCHAR, thscode VARCHAR, name VARCHAR, limit_up_time VARCHAR,
                reason VARCHAR, continue_day_cnt INTEGER, seal_money DOUBLE,
                max_seal_money DOUBLE, concepts VARCHAR
            )
            """
        )
        # 迁移：旧表补 max_seal_money / concepts 字段（历史数据为 NULL，回测时回退用 seal_money）
        try:
            self._conn.execute("ALTER TABLE limit_up_pool ADD COLUMN max_seal_money DOUBLE")
        except Exception:
            pass
        try:
            self._conn.execute("ALTER TABLE limit_up_pool ADD COLUMN concepts VARCHAR")
        except Exception:
            pass
        self._conn.execute(
            """
            CREATE TABLE IF NOT EXISTS daily_bars (
                date VARCHAR, thscode VARCHAR,
                open_price DOUBLE, high_price DOUBLE, low_price DOUBLE, close_price DOUBLE,
                PRIMARY KEY (date, thscode)
            )
            """
        )
        self._conn.execute(
            """
            CREATE TABLE IF NOT EXISTS daily_stats (
                date VARCHAR PRIMARY KEY,
                seal_rate DOUBLE, limit_up_count INTEGER, open_count INTEGER
            )
            """
        )
        self._conn.execute(
            """
            CREATE TABLE IF NOT EXISTS auction_seal (
                date VARCHAR, thscode VARCHAR, name VARCHAR,
                seal_amount DOUBLE, auction_pct DOUBLE,
                continue_day_cnt INTEGER, limit_up_reason VARCHAR,
                PRIMARY KEY (date, thscode)
            )
            """
        )
        self._conn.execute(
            """
            CREATE TABLE IF NOT EXISTS break_pool (
                date VARCHAR, thscode VARCHAR,
                PRIMARY KEY (date, thscode)
            )
            """
        )
        self._conn.execute(
            """
            CREATE TABLE IF NOT EXISTS stock_concepts (
                date VARCHAR, thscode VARCHAR, concept VARCHAR,
                PRIMARY KEY (date, thscode, concept)
            )
            """
        )
        self._conn.execute(
            """
            CREATE TABLE IF NOT EXISTS llm_reports (
                date VARCHAR, report_type VARCHAR, content TEXT, created_at_ms BIGINT,
                PRIMARY KEY (date, report_type)
            )
            """
        )
        # 迁移：旧表 created_at_ms 为 INTEGER(INT32)，会溢出毫秒时间戳，改为 BIGINT
        try:
            self._conn.execute("ALTER TABLE llm_reports ALTER created_at_ms TYPE BIGINT")
        except Exception:
            pass
        self._conn.execute(
            """
            CREATE TABLE IF NOT EXISTS user_trades (
                date VARCHAR, time VARCHAR, code VARCHAR, name VARCHAR,
                operation VARCHAR, quantity INTEGER, price DOUBLE, amount DOUBLE,
                contract_no VARCHAR, order_time VARCHAR, trade_no VARCHAR
            )
            """
        )
        # 迁移：旧 theme_rank_history 无 type 字段则删除重建
        try:
            cols = [r[0] for r in self._conn.execute("DESCRIBE theme_rank_history").fetchall()]
            if cols and "type" not in cols:
                self._conn.execute("DROP TABLE theme_rank_history")
        except Exception:
            pass
        self._conn.execute(
            """
            CREATE TABLE IF NOT EXISTS theme_rank_history (
                date VARCHAR, type VARCHAR, rank INTEGER, name VARCHAR, score DOUBLE, lu INTEGER,
                PRIMARY KEY (date, type, rank)
            )
            """
        )

    def append_limit_up(self, rows: list[dict]) -> None:
        self._conn.executemany(
            "INSERT INTO limit_up_pool VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            [(r["date"], r["thscode"], r["name"], r["limit_up_time"],
              r["reason"], r["continue_day_cnt"], r["seal_money"],
              r.get("max_seal_money"), r.get("concepts")) for r in rows],
        )

    def replace_limit_up(self, date: str, rows: list[dict]) -> None:
        """按交易日幂等重建涨停池：先删当日再插。"""
        self._conn.execute("DELETE FROM limit_up_pool WHERE date = ?", [date])
        if rows:
            self.append_limit_up(rows)

    def upsert_daily_bars(self, rows: list[dict]) -> None:
        self._conn.executemany(
            """
            INSERT OR REPLACE INTO daily_bars
            (date, thscode, open_price, high_price, low_price, close_price)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            [(r["date"], r["thscode"], r["open_price"], r["high_price"],
              r["low_price"], r["close_price"]) for r in rows],
        )

    def upsert_daily_stats(self, row: dict) -> None:
        self._conn.execute(
            """
            INSERT OR REPLACE INTO daily_stats
            (date, seal_rate, limit_up_count, open_count)
            VALUES (?, ?, ?, ?)
            """,
            [row["date"], row.get("seal_rate"),
             row.get("limit_up_count"), row.get("open_count")],
        )

    def has_date(self, date: str) -> bool:
        out = self._conn.execute(
            "SELECT COUNT(*) FROM daily_stats WHERE date = ?", [date]
        ).fetchone()
        return bool(out and out[0])

    def trading_dates(self, limit: int) -> list[str]:
        """交易日历：limit_up_pool 与 daily_stats 日期并集（降序，取最近 limit 个）。"""
        rows = self._conn.execute(
            """
            SELECT date FROM (
                SELECT date FROM limit_up_pool
                UNION
                SELECT date FROM daily_stats
            ) ORDER BY date DESC LIMIT ?
            """,
            [limit],
        ).fetchall()
        return [r[0] for r in rows]

    def pool_rows(self, date: str) -> list[dict]:
        rows = self._conn.execute(
            "SELECT thscode, name, reason, continue_day_cnt, seal_money, limit_up_time, max_seal_money, concepts "
            "FROM limit_up_pool WHERE date = ?",
            [date],
        ).fetchall()
        out = []
        for r in rows:
            concepts = []
            if r[7]:
                try:
                    concepts = json.loads(r[7])
                except Exception:
                    concepts = []
            out.append({"thscode": r[0], "name": r[1], "reason": r[2],
                        "continue_day_cnt": r[3], "seal_money": r[4], "limit_up_time": r[5],
                        "max_seal_money": r[6], "concepts": concepts})
        return out

    def all_pool_codes(self) -> list[str]:
        rows = self._conn.execute("SELECT DISTINCT thscode FROM limit_up_pool").fetchall()
        return [r[0] for r in rows]

    def clear_all(self) -> None:
        """清空所有归档表（历史回测数据）。"""
        for table in ["limit_up_pool", "daily_bars", "daily_stats", "auction_seal", "break_pool", "stock_concepts"]:
            self._conn.execute(f"DELETE FROM {table}")

    def save_report(self, date: str, report_type: str, content: str, created_at_ms: int) -> None:
        """保存/覆盖一份 LLM 报告（幂等，首次调用确保表存在）。"""
        self._conn.execute(
            "CREATE TABLE IF NOT EXISTS llm_reports ("
            "date VARCHAR, report_type VARCHAR, content TEXT, created_at_ms BIGINT, "
            "PRIMARY KEY (date, report_type))"
        )
        try:
            self._conn.execute("ALTER TABLE llm_reports ALTER created_at_ms TYPE BIGINT")
        except Exception:
            pass
        self._conn.execute(
            "INSERT OR REPLACE INTO llm_reports (date, report_type, content, created_at_ms) VALUES (?, ?, ?, ?)",
            [date, report_type, content, created_at_ms],
        )

    def get_report(self, date: str, report_type: str) -> str | None:
        row = self._conn.execute(
            "SELECT content FROM llm_reports WHERE date = ? AND report_type = ?",
            [date, report_type],
        ).fetchone()
        return row[0] if row else None

    def save_user_trades(self, date: str, records: list[dict]) -> None:
        """按交易日幂等保存用户完整成交流水。"""
        self._conn.execute("DELETE FROM user_trades WHERE date = ?", [date])
        if records:
            self._conn.executemany(
                "INSERT INTO user_trades VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                [(date, r["time"], r["code"], r["name"], r["operation"],
                  r["quantity"], r["price"], r["amount"],
                  r.get("contractNo"), r.get("orderTime"), r.get("tradeNo")) for r in records],
            )

    def get_user_trades(self, date: str) -> list[dict]:
        rows = self._conn.execute(
            "SELECT time, code, name, operation, quantity, price, amount, contract_no, order_time, trade_no "
            "FROM user_trades WHERE date = ? ORDER BY time", [date],
        ).fetchall()
        return [{"time": r[0], "code": r[1], "name": r[2], "operation": r[3],
                 "quantity": r[4], "price": r[5], "amount": r[6],
                 "contractNo": r[7], "orderTime": r[8], "tradeNo": r[9]} for r in rows]

    def list_user_trade_dates(self) -> list[str]:
        rows = self._conn.execute("SELECT DISTINCT date FROM user_trades ORDER BY date DESC").fetchall()
        return [r[0] for r in rows]

    def get_user_positions(self) -> list[dict]:
        """累计净持仓（所有交易日买入-卖出，仅保留净多头），成本取买入加权均价。"""
        rows = self._conn.execute(
            "SELECT date, time, code, name, operation, quantity, amount "
            "FROM user_trades ORDER BY date, time"
        ).fetchall()
        pos: dict[str, dict] = {}
        for r in rows:
            d, t, code, name, op, qty, amount = r[0], r[1], r[2], r[3], r[4], r[5], r[6]
            p = pos.setdefault(code, {"code": code, "name": name, "quantity": 0, "buyQty": 0, "buyAmount": 0.0, "buyTime": ""})
            if op == "buy":
                p["quantity"] += qty
                p["buyQty"] += qty
                p["buyAmount"] += amount or 0
                if not p["buyTime"]:
                    p["buyTime"] = f"{d} {t}".strip()
            else:
                p["quantity"] -= qty
        out = []
        for p in pos.values():
            if p["quantity"] > 0:
                out.append({
                    "code": p["code"],
                    "name": p["name"],
                    "quantity": p["quantity"],
                    "avgCost": round(p["buyAmount"] / p["buyQty"], 3) if p["buyQty"] else 0,
                    "totalCost": round(p["buyAmount"], 2),
                    "buyTime": p["buyTime"],
                })
        return out

    def save_theme_rank(self, date: str, strong_list: list[dict], weak_list: list[dict]) -> None:
        """按交易日幂等保存主题热度榜（最强前3 + 最弱后3）。"""
        self._conn.execute("DELETE FROM theme_rank_history WHERE date = ?", [date])
        rows: list[tuple] = []
        for i, t in enumerate(strong_list):
            rows.append((date, "strong", i + 1, t.get("name"), t.get("score"), t.get("lu")))
        for i, t in enumerate(weak_list):
            rows.append((date, "weak", i + 1, t.get("name"), t.get("score"), t.get("lu")))
        if rows:
            self._conn.executemany(
                "INSERT INTO theme_rank_history VALUES (?, ?, ?, ?, ?, ?)", rows
            )

    def get_theme_rank_history(self, days: int = 20) -> list[dict]:
        """近 N 个交易日的主题热度榜（降序日期），返回 [{date, strong:[...], weak:[...]}]。"""
        rows = self._conn.execute(
            "SELECT date, type, rank, name, score, lu FROM theme_rank_history ORDER BY date DESC, type ASC, rank ASC"
        ).fetchall()
        dates: list[str] = []
        result: dict[str, dict] = {}
        for r in rows:
            d = r[0]
            if d not in result:
                if len(dates) >= days:
                    break
                dates.append(d)
                result[d] = {"strong": [], "weak": []}
            result[d][r[1]].append({"rank": r[2], "name": r[3], "score": r[4], "lu": r[5]})
        return [{"date": d, "strong": result[d]["strong"], "weak": result[d]["weak"]} for d in dates]

    def list_report_dates(self) -> list[str]:
        rows = self._conn.execute("SELECT DISTINCT date FROM llm_reports ORDER BY date DESC").fetchall()
        return [r[0] for r in rows]

    def replace_break_pool(self, date: str, codes: list[str]) -> None:
        """按交易日幂等重建炸板池。"""
        self._conn.execute("DELETE FROM break_pool WHERE date = ?", [date])
        if codes:
            self._conn.executemany("INSERT INTO break_pool VALUES (?, ?)", [(date, c) for c in codes])

    def replace_stock_concepts(self, date: str, rows: list[tuple[str, str]]) -> None:
        """按交易日幂等重建个股->概念映射。rows: [(thscode, concept), ...]"""
        self._conn.execute("DELETE FROM stock_concepts WHERE date = ?", [date])
        if rows:
            self._conn.executemany(
                "INSERT INTO stock_concepts VALUES (?, ?, ?)", [(date, r[0], r[1]) for r in rows])

    def break_codes(self, date: str) -> list[str]:
        rows = self._conn.execute("SELECT thscode FROM break_pool WHERE date = ?", [date]).fetchall()
        return [r[0] for r in rows]

    def stock_concepts_map(self, date: str) -> dict[str, set[str]]:
        rows = self._conn.execute(
            "SELECT thscode, concept FROM stock_concepts WHERE date = ?", [date]
        ).fetchall()
        m: dict[str, set[str]] = {}
        for r in rows:
            m.setdefault(r[0], set()).add(r[1])
        return m

    def pool_codes(self, date: str) -> list[str]:
        rows = self._conn.execute(
            "SELECT thscode FROM limit_up_pool WHERE date = ?", [date]
        ).fetchall()
        return [r[0] for r in rows]

    def bars_map(self, dates: list[str]) -> dict[tuple[str, str], dict]:
        if not dates:
            return {}
        marks = ",".join(["?"] * len(dates))
        rows = self._conn.execute(
            f"SELECT date, thscode, open_price, close_price FROM daily_bars WHERE date IN ({marks})",
            dates,
        ).fetchall()
        return {(r[0], r[1]): {"open": r[2], "close": r[3]} for r in rows}

    def seal_map(self) -> dict[str, float]:
        rows = self._conn.execute("SELECT date, seal_rate FROM daily_stats").fetchall()
        return {r[0]: r[1] for r in rows if r[1] is not None}

    def get_daily_stats(self, date: str) -> dict:
        row = self._conn.execute(
            "SELECT seal_rate, limit_up_count, open_count FROM daily_stats WHERE date = ?", [date]
        ).fetchone()
        if not row:
            return {}
        return {"seal_rate": row[0], "limit_up_count": row[1], "open_count": row[2]}

    def upsert_auction_seal(self, rows: list[dict]) -> None:
        self._conn.executemany(
            """
            INSERT OR REPLACE INTO auction_seal
            (date, thscode, name, seal_amount, auction_pct, continue_day_cnt, limit_up_reason)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            [(r["date"], r["thscode"], r["name"], r["seal_amount"], r["auction_pct"],
              r["continue_day_cnt"], r["limit_up_reason"]) for r in rows],
        )

    def auction_seal_map(self, date: str) -> dict[str, dict]:
        rows = self._conn.execute(
            "SELECT thscode, name, seal_amount, auction_pct, continue_day_cnt, limit_up_reason "
            "FROM auction_seal WHERE date = ?",
            [date],
        ).fetchall()
        return {r[0]: {"name": r[1], "seal_amount": r[2], "auction_pct": r[3],
                       "continue_day_cnt": r[4], "limit_up_reason": r[5]} for r in rows}

    def query(self, sql: str):
        return self._conn.execute(sql).fetchall()

    def close(self) -> None:
        self._conn.close()

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()
