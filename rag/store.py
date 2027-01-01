"""SQLite FTS5 retrieval engine for markdown/JSON security advisories in knowledge/."""

from __future__ import annotations

import json
import re
import sqlite3
from pathlib import Path
from typing import Any

DEFAULT_KNOWLEDGE_DIR = Path(__file__).resolve().parent.parent / "knowledge"
DEFAULT_DB_PATH = Path(__file__).resolve().parent.parent / "data" / "security_rag.db"


class SecurityRAG:
    def __init__(
        self,
        knowledge_dir: Path | str = DEFAULT_KNOWLEDGE_DIR,
        db_path: Path | str = DEFAULT_DB_PATH,
    ) -> None:
        self.knowledge_dir = Path(knowledge_dir)
        self.db_path = Path(db_path)
        self.knowledge_dir.mkdir(parents=True, exist_ok=True)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._init_db()

    def _connect(self) -> sqlite3.Connection:
        return sqlite3.connect(str(self.db_path))

    def _init_db(self) -> None:
        with self._connect() as con:
            con.execute(
                "CREATE VIRTUAL TABLE IF NOT EXISTS sec_docs USING fts5(source, title, content, tokenize='porter unicode61')"
            )

    @staticmethod
    def _chunk_text(text: str, max_chars: int = 700, overlap: int = 120) -> list[str]:
        clean = text.strip()
        if not clean:
            return []
        chunks: list[str] = []
        step = max(200, max_chars - overlap)
        for i in range(0, len(clean), step):
            part = clean[i:i + max_chars].strip()
            if part:
                chunks.append(part)
        return chunks

    def reindex(self) -> dict[str, int]:
        docs_count = 0
        chunks_count = 0
        with self._connect() as con:
            con.execute("DELETE FROM sec_docs")
            for p in sorted(self.knowledge_dir.rglob("*")):
                if not p.is_file() or p.suffix.lower() not in {".md", ".txt", ".json"}:
                    continue
                raw = p.read_text(encoding="utf-8", errors="ignore")
                if p.suffix.lower() == ".json":
                    try:
                        raw = json.dumps(json.loads(raw), indent=2)
                    except Exception:
                        pass
                rel = str(p.relative_to(self.knowledge_dir))
                docs_count += 1
                for idx, chunk in enumerate(self._chunk_text(raw)):
                    con.execute(
                        "INSERT INTO sec_docs(source, title, content) VALUES (?, ?, ?)",
                        (rel, f"{p.stem}#{idx + 1}", chunk),
                    )
                    chunks_count += 1
        return {"docs": docs_count, "chunks": chunks_count}

    def search(self, query: str, limit: int = 4) -> list[dict[str, Any]]:
        tokens = re.findall(r"[a-zA-Z0-9_-]{2,}", str(query or ""))
        if not tokens:
            return []
        # FTS5 OR query across sanitized tokens
        fts_q = " OR ".join(f'"{t}"' for t in tokens[:10])
        with self._connect() as con:
            rows = con.execute(
                "SELECT source, title, content, bm25(sec_docs) AS rank FROM sec_docs WHERE sec_docs MATCH ? ORDER BY rank LIMIT ?",
                (fts_q, max(1, min(limit, 10))),
            ).fetchall()
        return [
            {
                "source": r[0],
                "title": r[1],
                "snippet": r[2],
                "score": round(-float(r[3]), 3),
            }
            for r in rows
        ]
