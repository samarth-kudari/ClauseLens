import json
import os
import sqlite3
import uuid
from typing import Any

_DEFAULT_DATA_DIR = (
    "/tmp/clauselens_data" if os.getenv("VERCEL") else os.path.dirname(__file__)
)
DATA_DIR = os.getenv("DATA_DIR", _DEFAULT_DATA_DIR)
DB_PATH = os.getenv("SQLITE_DB_PATH", os.path.join(DATA_DIR, "clauselens.db"))


def get_connection() -> sqlite3.Connection:
    """Open a SQLite connection with foreign keys enabled and dict-like rows."""
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


def init_db() -> None:
    """Create sessions, messages, query_cache, and credit_stats tables if missing."""
    db_dir = os.path.dirname(DB_PATH)
    if db_dir:
        os.makedirs(db_dir, exist_ok=True)
    with get_connection() as conn:
        conn.executescript(
            """
            PRAGMA foreign_keys = ON;
            CREATE TABLE IF NOT EXISTS sessions (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                subject TEXT DEFAULT 'Contracts',
                language TEXT DEFAULT 'English',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
            CREATE TABLE IF NOT EXISTS messages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                session_id TEXT NOT NULL,
                role TEXT CHECK(role IN ('user', 'assistant')) NOT NULL,
                content TEXT NOT NULL,
                sources TEXT,
                meta TEXT,
                timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
            );
            CREATE TABLE IF NOT EXISTS query_cache (
                cache_key TEXT PRIMARY KEY,
                subject TEXT NOT NULL,
                doc_fingerprint TEXT NOT NULL,
                answer TEXT NOT NULL,
                sources TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
            CREATE TABLE IF NOT EXISTS credit_stats (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                cache_hits INTEGER NOT NULL DEFAULT 0,
                eco_queries INTEGER NOT NULL DEFAULT 0,
                deep_queries INTEGER NOT NULL DEFAULT 0,
                calls_saved INTEGER NOT NULL DEFAULT 0
            );
            INSERT OR IGNORE INTO credit_stats (id, cache_hits, eco_queries, deep_queries, calls_saved)
            VALUES (1, 0, 0, 0, 0);
            """
        )


def create_session(
    session_id: str | None = None,
    title: str = "New Brief",
    subject: str = "Contracts",
    language: str = "English",
) -> dict[str, Any]:
    """Create a new workspace chat session and return its record."""
    sid = (session_id or "").strip() or str(uuid.uuid4())
    clean_title = (title or "New Brief").strip()[:120] or "New Brief"
    clean_subject = (subject or "Contracts").strip() or "Contracts"
    clean_language = (language or "English").strip() or "English"

    with get_connection() as conn:
        conn.execute(
            """
            INSERT INTO sessions (id, title, subject, language)
            VALUES (?, ?, ?, ?)
            """,
            (sid, clean_title, clean_subject, clean_language),
        )
        row = conn.execute(
            "SELECT id, title, subject, language, created_at FROM sessions WHERE id = ?",
            (sid,),
        ).fetchone()
    return dict(row)


def ensure_session(
    session_id: str,
    subject: str = "Contracts",
    language: str = "English",
    title: str = "New Brief",
) -> None:
    """Create the session row if it doesn't exist yet."""
    with get_connection() as conn:
        conn.execute(
            """
            INSERT OR IGNORE INTO sessions (id, title, subject, language)
            VALUES (?, ?, ?, ?)
            """,
            (session_id, title, subject, language),
        )


def get_session(session_id: str) -> dict[str, Any] | None:
    """Fetch a single session row by id, or None if not found."""
    with get_connection() as conn:
        row = conn.execute(
            "SELECT id, title, subject, language, created_at FROM sessions WHERE id = ?",
            (session_id,),
        ).fetchone()
    return dict(row) if row else None


def list_sessions() -> list[dict[str, Any]]:
    """Return all sessions sorted newest first."""
    with get_connection() as conn:
        rows = conn.execute(
            """
            SELECT s.id, s.title, s.subject, s.language, s.created_at,
                   COUNT(m.id) AS message_count
            FROM sessions s
            LEFT JOIN messages m ON m.session_id = s.id
            GROUP BY s.id
            ORDER BY s.created_at DESC, s.rowid DESC
            """
        ).fetchall()
    return [dict(r) for r in rows]


def update_session_title(session_id: str, title: str) -> None:
    """Update the display title of a session."""
    with get_connection() as conn:
        conn.execute(
            "UPDATE sessions SET title = ? WHERE id = ?",
            (title, session_id),
        )


def update_session_meta(
    session_id: str,
    subject: str | None = None,
    language: str | None = None,
) -> None:
    """Update workspace subject and/or language on an existing session."""
    updates: list[str] = []
    params: list[Any] = []
    if subject is not None:
        updates.append("subject = ?")
        params.append(subject)
    if language is not None:
        updates.append("language = ?")
        params.append(language)
    if not updates:
        return
    params.append(session_id)
    with get_connection() as conn:
        conn.execute(
            f"UPDATE sessions SET {', '.join(updates)} WHERE id = ?",
            params,
        )


def _parse_json(raw_value: str | None, default: Any) -> Any:
    if not raw_value:
        return default
    try:
        parsed = json.loads(raw_value)
        return parsed if isinstance(parsed, type(default)) else default
    except json.JSONDecodeError:
        return default


def get_session_with_messages(session_id: str) -> dict[str, Any] | None:
    """Return a session and its full chronological message thread, or None if missing."""
    session = get_session(session_id)
    if session is None:
        return None

    with get_connection() as conn:
        rows = conn.execute(
            """
            SELECT id, role, content, sources, meta, timestamp
            FROM messages
            WHERE session_id = ?
            ORDER BY id ASC
            """,
            (session_id,),
        ).fetchall()

    messages = [
        {
            "id": row["id"],
            "role": row["role"],
            "content": row["content"],
            "sources": _parse_json(row["sources"], []),
            "meta": _parse_json(row["meta"], {}),
            "timestamp": row["timestamp"],
        }
        for row in rows
    ]
    session["messages"] = messages
    return session


def count_session_messages(session_id: str) -> int:
    """Return the number of messages stored for a session."""
    with get_connection() as conn:
        row = conn.execute(
            "SELECT COUNT(*) AS cnt FROM messages WHERE session_id = ?",
            (session_id,),
        ).fetchone()
    return int(row["cnt"]) if row else 0


def clear_session_messages(session_id: str) -> int:
    """Delete all messages for a session while keeping the session record."""
    with get_connection() as conn:
        cur = conn.execute(
            "DELETE FROM messages WHERE session_id = ?",
            (session_id,),
        )
        return int(cur.rowcount)


def save_message(
    session_id: str,
    role: str,
    content: str,
    sources: list[dict[str, Any]] | None = None,
    meta: dict[str, Any] | None = None,
) -> int:
    """Persist a user or assistant message and return its row id."""
    serialized_sources = json.dumps(sources) if sources else None
    serialized_meta = json.dumps(meta) if meta else None
    with get_connection() as conn:
        cur = conn.execute(
            """
            INSERT INTO messages (session_id, role, content, sources, meta)
            VALUES (?, ?, ?, ?, ?)
            """,
            (session_id, role, content, serialized_sources, serialized_meta),
        )
        return int(cur.lastrowid)


def get_recent_messages(session_id: str, limit: int = 4) -> list[dict[str, Any]]:
    """Return the most recent messages for a session in chronological order."""
    with get_connection() as conn:
        rows = conn.execute(
            """
            SELECT id, role, content, sources, meta, timestamp
            FROM messages
            WHERE session_id = ?
            ORDER BY id DESC
            LIMIT ?
            """,
            (session_id, limit),
        ).fetchall()

    return [
        {
            "id": row["id"],
            "role": row["role"],
            "content": row["content"],
            "sources": _parse_json(row["sources"], []),
            "meta": _parse_json(row["meta"], {}),
            "timestamp": row["timestamp"],
        }
        for row in reversed(rows)
    ]


def get_cached_answer(cache_key: str, doc_fingerprint: str) -> dict[str, Any] | None:
    """Return a cached response when the workspace document fingerprint still matches."""
    with get_connection() as conn:
        row = conn.execute(
            """
            SELECT answer, sources, doc_fingerprint
            FROM query_cache
            WHERE cache_key = ?
            """,
            (cache_key,),
        ).fetchone()
    if row is None or row["doc_fingerprint"] != doc_fingerprint:
        return None
    return {
        "answer": row["answer"],
        "sources": _parse_json(row["sources"], []),
    }


def set_cached_answer(
    cache_key: str,
    subject: str,
    doc_fingerprint: str,
    answer: str,
    sources: list[dict[str, Any]],
) -> None:
    """Save a generated answer in the SQLite query cache."""
    with get_connection() as conn:
        conn.execute(
            """
            INSERT INTO query_cache (cache_key, subject, doc_fingerprint, answer, sources)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(cache_key) DO UPDATE SET
                doc_fingerprint = excluded.doc_fingerprint,
                answer = excluded.answer,
                sources = excluded.sources,
                created_at = CURRENT_TIMESTAMP
            """,
            (cache_key, subject, doc_fingerprint, answer, json.dumps(sources)),
        )


def invalidate_subject_cache(subject: str) -> None:
    """Remove cached answers for a workspace when its documents change."""
    with get_connection() as conn:
        conn.execute("DELETE FROM query_cache WHERE subject = ?", (subject,))


def record_credit_event(*, cache_hit: bool = False, eco_mode: bool = True, saved_calls: int = 0) -> dict[str, int]:
    """Increment credit-saving counters and return updated totals."""
    with get_connection() as conn:
        conn.execute(
            """
            UPDATE credit_stats
            SET cache_hits = cache_hits + ?,
                eco_queries = eco_queries + ?,
                deep_queries = deep_queries + ?,
                calls_saved = calls_saved + ?
            WHERE id = 1
            """,
            (
                1 if cache_hit else 0,
                1 if eco_mode else 0,
                0 if eco_mode else 1,
                max(0, saved_calls),
            ),
        )
        row = conn.execute(
            "SELECT cache_hits, eco_queries, deep_queries, calls_saved FROM credit_stats WHERE id = 1"
        ).fetchone()
    return dict(row) if row else {"cache_hits": 0, "eco_queries": 0, "deep_queries": 0, "calls_saved": 0}


def get_credit_stats() -> dict[str, int]:
    """Return cumulative credit-efficiency counters."""
    with get_connection() as conn:
        row = conn.execute(
            "SELECT cache_hits, eco_queries, deep_queries, calls_saved FROM credit_stats WHERE id = 1"
        ).fetchone()
    return dict(row) if row else {"cache_hits": 0, "eco_queries": 0, "deep_queries": 0, "calls_saved": 0}
