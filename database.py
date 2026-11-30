"""Accès SQLite pour GlucoNote (stockage local, fichier gluconote.db)."""
import os
import sqlite3
import uuid
from contextlib import contextmanager

DEFAULT_DB = os.path.join(os.path.dirname(os.path.abspath(__file__)), "gluconote.db")


def db_path():
    # GLUCONOTE_DB permet d'utiliser une base temporaire (tests).
    return os.environ.get("GLUCONOTE_DB", DEFAULT_DB)


@contextmanager
def get_conn():
    conn = sqlite3.connect(db_path())
    conn.row_factory = sqlite3.Row
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


def init_db():
    """Crée la table au premier lancement et migre les anciennes bases (colonne demo)."""
    with get_conn() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS measures (
                id          INTEGER PRIMARY KEY AUTOINCREMENT,
                uid         TEXT NOT NULL UNIQUE,   -- identifiant stable (préparé pour une future synchro)
                value       REAL NOT NULL CHECK (value BETWEEN 0.2 AND 6.0),
                context     TEXT NOT NULL,
                measured_at TEXT NOT NULL,          -- 'YYYY-MM-DDTHH:MM' (heure locale)
                note        TEXT NOT NULL DEFAULT '',
                created_at  TEXT NOT NULL DEFAULT (datetime('now')),
                demo        INTEGER NOT NULL DEFAULT 0   -- 1 = donnée fictive de démonstration
            )
            """
        )
        cols = {r["name"] for r in conn.execute("PRAGMA table_info(measures)")}
        if "demo" not in cols:  # base créée par la version précédente
            conn.execute("ALTER TABLE measures ADD COLUMN demo INTEGER NOT NULL DEFAULT 0")
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_measures_date ON measures (measured_at DESC)"
        )


def add_measure(value, context, measured_at, note="", demo=0):
    with get_conn() as conn:
        cur = conn.execute(
            "INSERT INTO measures (uid, value, context, measured_at, note, demo) VALUES (?, ?, ?, ?, ?, ?)",
            (str(uuid.uuid4()), value, context, measured_at, note, demo),
        )
        row = conn.execute("SELECT * FROM measures WHERE id = ?", (cur.lastrowid,)).fetchone()
    return dict(row)


def add_many(rows, demo=1):
    """rows : liste de (value, context, measured_at, note)."""
    with get_conn() as conn:
        conn.executemany(
            "INSERT INTO measures (uid, value, context, measured_at, note, demo) VALUES (?, ?, ?, ?, ?, ?)",
            [(str(uuid.uuid4()), v, c, t, n, demo) for v, c, t, n in rows],
        )
    return len(rows)


def list_measures(since=None, context=None, limit=None):
    """Mesures de la plus récente à la plus ancienne, avec filtres facultatifs."""
    sql, params = "SELECT * FROM measures WHERE 1=1", []
    if since:
        sql += " AND measured_at >= ?"
        params.append(since)
    if context:
        sql += " AND context = ?"
        params.append(context)
    sql += " ORDER BY measured_at DESC, id DESC"
    if limit:
        sql += " LIMIT ?"
        params.append(limit)
    with get_conn() as conn:
        return [dict(r) for r in conn.execute(sql, params).fetchall()]


def delete_measure(measure_id):
    with get_conn() as conn:
        cur = conn.execute("DELETE FROM measures WHERE id = ?", (measure_id,))
        return cur.rowcount > 0


def delete_demo():
    with get_conn() as conn:
        return conn.execute("DELETE FROM measures WHERE demo = 1").rowcount


def counts():
    with get_conn() as conn:
        total = conn.execute("SELECT COUNT(*) FROM measures").fetchone()[0]
        demo = conn.execute("SELECT COUNT(*) FROM measures WHERE demo = 1").fetchone()[0]
    return {"total": total, "demo": demo}
