"""LLM Wiki Cache — prior-knowledge cache for routing decisions and domain knowledge."""

from __future__ import annotations

import json
import logging
from pathlib import Path
from typing import Any

from .orchestrator import LayerAdapter, MemoryQuery, MemoryResult

logger = logging.getLogger(__name__)


class LLMWikiCache(LayerAdapter):
    """Caches prior-knowledge entries from AGK routing decisions and domain-specific knowledge."""

    name = "llm_wiki_cache"

    def __init__(self, cache_dir: str | Path | None = None):
        self.cache_dir = Path(cache_dir) if cache_dir else None
        self._entries: list[dict] = []
        self._entry_index: dict[str, list[int]] = {}

    def load_directory(self, path: str | Path):
        self.cache_dir = Path(path)
        self._load_all()

    def _load_all(self):
        if not self.cache_dir or not self.cache_dir.exists():
            return
        self._entries.clear()
        self._entry_index.clear()

        for f in sorted(self.cache_dir.rglob("*.md")):
            try:
                content = f.read_text(encoding="utf-8")
                entry = {
                    "path": str(f.relative_to(self.cache_dir)),
                    "content": content,
                    "domain": f.parent.name if f.parent != self.cache_dir else "general",
                    "title": f.stem,
                }
                idx = len(self._entries)
                self._entries.append(entry)
                domain = entry["domain"]
                if domain not in self._entry_index:
                    self._entry_index[domain] = []
                self._entry_index[domain].append(idx)
            except Exception as e:
                logger.warning(f"Failed to load wiki entry {f}: {e}")

        logger.info(f"Loaded LLM wiki: {len(self._entries)} entries from {self.cache_dir}")

    async def query(self, query: MemoryQuery) -> list[MemoryResult]:
        results = []
        query_lower = query.text.lower()
        query_words = set(query_lower.split())

        domain = query.domain

        candidates = self._entries
        if domain != "general":
            domain_indices = self._entry_index.get(domain, [])
            if domain_indices:
                candidates = [self._entries[i] for i in domain_indices]

        for entry in candidates:
            combined = f"{entry['title']} {entry['content'][:500]}".lower()
            score = sum(1 for w in query_words if w in combined) / max(len(query_words), 1)

            if score > 0:
                preview = entry["content"][:300].strip()
                results.append(MemoryResult(
                    layer=self.name,
                    content=f"[{entry['domain']}/{entry['title']}]\n{preview}",
                    relevance=score,
                    source=entry["path"],
                ))

        return results

    async def add(self, key: str, content: str, metadata: dict | None = None):
        if not self.cache_dir:
            return
        meta = metadata or {}
        domain = meta.get("domain", "general")
        domain_dir = self.cache_dir / domain
        domain_dir.mkdir(parents=True, exist_ok=True)

        entry_path = domain_dir / f"{key}.md"
        entry_path.write_text(content, encoding="utf-8")

        entry = {
            "path": str(entry_path.relative_to(self.cache_dir)),
            "content": content,
            "domain": domain,
            "title": key,
        }
        idx = len(self._entries)
        self._entries.append(entry)
        if domain not in self._entry_index:
            self._entry_index[domain] = []
        self._entry_index[domain].append(idx)

    async def remove(self, key: str):
        if not self.cache_dir:
            return
        self._entries = [e for e in self._entries if e["title"] != key]
        self._entry_index.clear()
        for i, e in enumerate(self._entries):
            d = e["domain"]
            if d not in self._entry_index:
                self._entry_index[d] = []
            self._entry_index[d].append(i)
