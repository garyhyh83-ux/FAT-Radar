from __future__ import annotations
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
                reason VARCHAR, continue_day_cnt INTEGER, seal_money DOUBLE
            )
            """
        )

    def append_limit_up(self, rows: list[dict]) -> None:
        self._conn.executemany(
            "INSERT INTO limit_up_pool VALUES (?, ?, ?, ?, ?, ?, ?)",
            [(r["date"], r["thscode"], r["name"], r["limit_up_time"],
              r["reason"], r["continue_day_cnt"], r["seal_money"]) for r in rows],
        )

    def query(self, sql: str):
        return self._conn.execute(sql).fetchall()

    def close(self) -> None:
        self._conn.close()

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()
