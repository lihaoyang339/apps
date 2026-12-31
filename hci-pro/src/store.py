"""Local SQLite store for synced ring data, plus the JSON settings file."""
import json
import sqlite3
import threading
from pathlib import Path

from ring import Sample, Temp, Vitals

DATA_DIR = Path.home() / "Library" / "Application Support" / "RingControl"


class Store:
    def __init__(self, path: Path | None = None):
        path = path or DATA_DIR / "ring.db"
        path.parent.mkdir(parents=True, exist_ok=True)
        self._db = sqlite3.connect(path, check_same_thread=False)
        self._lock = threading.Lock()
        with self._lock, self._db:
            self._db.executescript(
                """
                CREATE TABLE IF NOT EXISTS hr (t INTEGER PRIMARY KEY, bpm INTEGER NOT NULL);
                CREATE TABLE IF NOT EXISTS steps (t INTEGER PRIMARY KEY, steps INTEGER NOT NULL);
                CREATE TABLE IF NOT EXISTS sleep (t INTEGER PRIMARY KEY, q INTEGER NOT NULL);
                CREATE TABLE IF NOT EXISTS vitals (
                    t INTEGER PRIMARY KEY, hr INTEGER, systolic INTEGER, diastolic INTEGER,
                    spo2 INTEGER NOT NULL, fatigue INTEGER
                );
                CREATE TABLE IF NOT EXISTS temp (t INTEGER PRIMARY KEY, skin INTEGER NOT NULL, body INTEGER NOT NULL);
                CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL);
                """
            )

    def add_hr(self, samples: list[Sample]) -> int:
        return self._upsert("INSERT OR REPLACE INTO hr (t, bpm) VALUES (?, ?)", samples)

    def add_steps(self, samples: list[Sample]) -> int:
        return self._upsert("INSERT OR REPLACE INTO steps (t, steps) VALUES (?, ?)", samples)

    def add_sleep(self, samples: list[Sample]) -> int:
        return self._upsert("INSERT OR REPLACE INTO sleep (t, q) VALUES (?, ?)", samples)

    def add_temp(self, rows: list[Temp]) -> int:
        with self._lock, self._db:
            self._db.executemany("INSERT OR REPLACE INTO temp (t, skin, body) VALUES (?, ?, ?)",
                                 [(r.t, r.skin, r.body) for r in rows])
        return len(rows)

    def add_vitals(self, v: Vitals):
        with self._lock, self._db:
            self._db.execute(
                "INSERT OR REPLACE INTO vitals (t, hr, systolic, diastolic, spo2, fatigue) VALUES (?, ?, ?, ?, ?, ?)",
                (v.t, v.hr, v.systolic, v.diastolic, v.spo2, v.fatigue),
            )

    def _upsert(self, sql: str, samples: list[Sample]) -> int:
        with self._lock, self._db:
            self._db.executemany(sql, [(s.t, s.value) for s in samples])
        return len(samples)

    def hr(self, t0: int, t1: int) -> list[tuple[int, int]]:
        return self._query("SELECT t, bpm FROM hr WHERE t >= ? AND t < ? ORDER BY t", t0, t1)

    def steps(self, t0: int, t1: int) -> list[tuple[int, int]]:
        return self._query("SELECT t, steps FROM steps WHERE t >= ? AND t < ? ORDER BY t", t0, t1)

    def sleep(self, t0: int, t1: int) -> list[tuple[int, int]]:
        return self._query("SELECT t, q FROM sleep WHERE t >= ? AND t < ? ORDER BY t", t0, t1)

    def temp(self, t0: int, t1: int) -> list[tuple[int, int, int]]:
        return self._query("SELECT t, skin, body FROM temp WHERE t >= ? AND t < ? ORDER BY t", t0, t1)

    def vitals(self, t0: int, t1: int) -> list[dict]:
        rows = self._query(
            "SELECT t, hr, systolic, diastolic, spo2, fatigue FROM vitals WHERE t >= ? AND t < ? ORDER BY t", t0, t1
        )
        keys = ("t", "hr", "systolic", "diastolic", "spo2", "fatigue")
        return [dict(zip(keys, r)) for r in rows]

    def last_vitals(self) -> dict | None:
        row = self._query("SELECT MAX(t) FROM vitals")[0][0]
        return self.vitals(row, row + 1)[0] if row else None

    def data_range(self) -> tuple[int | None, int | None]:
        row = self._query(
            "SELECT MIN(t), MAX(t) FROM (SELECT t FROM hr UNION ALL SELECT t FROM steps UNION ALL SELECT t FROM vitals UNION ALL SELECT t FROM temp)"
        )[0]
        return row[0], row[1]

    def _query(self, sql: str, *args) -> list[tuple]:
        with self._lock:
            return self._db.execute(sql, args).fetchall()

    def get(self, key: str, default=None):
        rows = self._query("SELECT v FROM kv WHERE k = ?", key)
        return json.loads(rows[0][0]) if rows else default

    def put(self, key: str, value):
        with self._lock, self._db:
            self._db.execute("INSERT OR REPLACE INTO kv (k, v) VALUES (?, ?)", (key, json.dumps(value)))


def load_settings() -> dict:
    try:
        return json.loads((DATA_DIR / "settings.json").read_text())
    except (OSError, ValueError):
        return {}


def save_settings(settings: dict):
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    tmp = DATA_DIR / "settings.json.tmp"
    tmp.write_text(json.dumps(settings, ensure_ascii=False, indent=2))
    tmp.replace(DATA_DIR / "settings.json")
