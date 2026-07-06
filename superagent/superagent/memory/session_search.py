"""Session Search — SQLite FTS5 full-text search across past conversations (hermes-inspired)."""

from __future__ import annotations

import logging
import sqlite3
import time
from pathlib import Path
from typing import Any

from .orchestrator import LayerAdapter, MemoryQuery, MemoryResult

logger = logging.getLogger(__name__)


class SessionSearch(LayerAdapter):
    """Full-text search across all past conversation sessions using SQLite FTS5."""

    name = "session_search"

    def __init__(self, db_path: str | Path | None = None):
        self.db_path = Path(db_path) if db_path else None
        self._conn: sqlite3.Connection | None = None

    def connect(self, db_path: str | Path):
        self.db_path = Path(db_path)
        self._conn = sqlite3.connect(str(self.db_path))
        self._ensure_schema()

    def _ensure_schema(self):
        if not self._conn:
            return
        self._conn.executescript("""
            CREATE TABLE IF NOT EXISTS sessions (
                id TEXT PRIMARY KEY,
                title TEXT,
                created_at REAL,
                updated_at REAL,
                source TEXT DEFAULT 'cli'
            );
            CREATE TABLE IF NOT EXISTS messages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                session_id TEXT,
                role TEXT NOT NULL,
                content TEXT NOT NULL,
                created_at REAL,
                FOREIGN KEY (session_id) REFERENCES sessions(id)
            );
            CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
                content, role, session_id,
                content= messages,
                content_rowid= id
            );
        """)
        self._conn.commit()

    async def query(self, query: MemoryQuery) -> list[MemoryResult]:
        if not self._conn:
            return []

        query_lower = query.text.lower()
        words = [w for w in query_lower.split() if len(w) > 2]
        if not words:
            return []

        fts_query = " OR ".join(words)

        try:
            cursor = self._conn.execute(
                "SELECT m.session_id, m.role, m.content, s.title, s.created_at "
                "FROM messages_fts f "
                "JOIN messages m ON f.rowid = m.id "
                "JOIN sessions s ON m.session_id = s.id "
                "WHERE messages_fts MATCH ? "
                "ORDER BY rank "
                "LIMIT ?",
                (fts_query, query.limit * 3),
            )
            rows = cursor.fetchall()
        except sqlite3.OperationalError:
            cursor = self._conn.execute(
                "SELECT m.session_id, m.role, m.content, s.title, s.created_at "
                "FROM messages m "
                "JOIN sessions s ON m.session_id = s.id "
                "WHERE m.content LIKE ? "
                "ORDER BY s.created_at DESC "
                "LIMIT ?",
                (f"%{query.text}%", query.limit),
            )
            rows = cursor.fetchall()

        results = []
        seen_sessions = set()

        for session_id, role, content, title, created_at in rows:
            if session_id not in seen_sessions:
                seen_sessions.add(session_id)
            relevance = 0.9 if role == "assistant" else 0.7
            preview = content[:500]
            results.append(MemoryResult(
                layer=self.name,
                content=f"[Session: {title or session_id[:8]} | {role}] {preview}",
                relevance=relevance,
                source=f"session/{session_id[:12]}",
            ))

        return results[:query.limit]

    async def add(self, key: str, content: str, metadata: dict | None = None):
        if not self._conn:
            return
        role = (metadata or {}).get("role", "user")
        session_id = (metadata or {}).get("session_id", key)

        self._conn.execute(
            "INSERT OR IGNORE INTO sessions (id, title, created_at, updated_at, source) VALUES (?, ?, ?, ?, ?)",
            (session_id, metadata.get("title", "") if metadata else "", time.time(), time.time(), (metadata or {}).get("source", "cli")),
        )
        self._conn.execute(
            "INSERT INTO messages (session_id, role, content, created_at) VALUES (?, ?, ?, ?)",
            (session_id, role, content, time.time()),
        )
        last_id = self._conn.execute("SELECT last_insert_rowid()").fetchone()[0]
        try:
            self._conn.execute(
                "INSERT INTO messages_fts (rowid, content, role, session_id) VALUES (?, ?, ?, ?)",
                (last_id, content, role, session_id),
            )
        except sqlite3.OperationalError:
            pass
        self._conn.commit()

    async def remove(self, key: str):
        pass
