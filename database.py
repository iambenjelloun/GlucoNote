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
    """Crée la table au premier lancement."""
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
                created_at  TEXT NOT NULL DEFAULT (datetime('now'))
            )
            """
        )
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_measures_date ON measures (measured_at DESC)"
        )


def add_measure(value, context, measured_at, note=""):
    with get_conn() as conn:
        cur = conn.execute(
            "INSERT INTO measures (uid, value, context, measured_at, note) VALUES (?, ?, ?, ?, ?)",
            (str(uuid.uuid4()), value, context, measured_at, note),
        )
        row = conn.execute("SELECT * FROM measures WHERE id = ?", (cur.lastrowid,)).fetchone()
    return dict(row)


def list_measures(since=None):
    """Mesures de la plus récente à la plus ancienne (option : depuis une date 'YYYY-MM-DDTHH:MM')."""
    with get_conn() as conn:
        if since:
            rows = conn.execute(
                "SELECT * FROM measures WHERE measured_at >= ? ORDER BY measured_at DESC, id DESC",
                (since,),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM measures ORDER BY measured_at DESC, id DESC"
            ).fetchall()
    return [dict(r) for r in rows]


def delete_measure(measure_id):
    with get_conn() as conn:
        cur = conn.execute("DELETE FROM measures WHERE id = ?", (measure_id,))
        return cur.rowcount > 0
