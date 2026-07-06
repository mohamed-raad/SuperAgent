"""Wiki Vault — Obsidian Wiki-inspired structured wiki with claims, evidence, and dashboards."""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Any

from .orchestrator import LayerAdapter, MemoryQuery, MemoryResult

logger = logging.getLogger(__name__)


class WikiVault(LayerAdapter):
    """Manages a hierarchical markdown wiki vault with structured frontmatter."""

    name = "wiki_vault"

    def __init__(self, vault_path: str | Path | None = None):
        self.vault_path = Path(vault_path) if vault_path else None
        self._pages: dict[str, dict] = {}

    def load_vault(self, path: str | Path):
        self.vault_path = Path(path)
        self._index_vault()

    def _index_vault(self):
        if not self.vault_path or not self.vault_path.exists():
            return
        self._pages.clear()

        for f in self.vault_path.rglob("*.md"):
            try:
                content = f.read_text(encoding="utf-8")
                metadata = self._parse_frontmatter(content)
                body = self._strip_frontmatter(content)

                title = metadata.get("title", f.stem)
                tags = metadata.get("tags", metadata.get("category", ""))
                if isinstance(tags, list):
                    tags = ", ".join(tags)

                self._pages[str(f.relative_to(self.vault_path))] = {
                    "title": title,
                    "content": body,
                    "tags": tags or "",
                    "metadata": metadata,
                    "path": str(f),
                }
            except Exception as e:
                logger.warning(f"Failed to index wiki page {f}: {e}")

        logger.info(f"Indexed wiki vault: {len(self._pages)} pages from {self.vault_path}")

    def _parse_frontmatter(self, content: str) -> dict:
        if not content.startswith("---"):
            return {}
        end = content.find("---", 3)
        if end == -1:
            return {}
        import yaml
        try:
            return yaml.safe_load(content[3:end]) or {}
        except Exception:
            return {}

    def _strip_frontmatter(self, content: str) -> str:
        if not content.startswith("---"):
            return content
        end = content.find("---", 3)
        if end == -1:
            return content
        return content[end + 3:].strip()

    async def query(self, query: MemoryQuery) -> list[MemoryResult]:
        results = []
        query_lower = query.text.lower()
        query_words = set(query_lower.split())

        for page_id, page in self._pages.items():
            combined = f"{page['title']} {page['tags']} {page['content'][:500]}".lower()
            score = sum(1 for w in query_words if w in combined) / max(len(query_words), 1)

            if score > 0:
                preview = page["content"][:300].strip()
                results.append(MemoryResult(
                    layer=self.name,
                    content=f"[{page['title']}]({page_id})\n{preview}",
                    relevance=score,
                    source=page_id,
                ))

        return results

    async def add(self, key: str, content: str, metadata: dict | None = None):
        if not self.vault_path:
            return
        self.vault_path.mkdir(parents=True, exist_ok=True)
        page_path = self.vault_path / f"{key}.md"

        meta = metadata or {}
        frontmatter = "---\n"
        for k, v in meta.items():
            frontmatter += f"{k}: {v}\n"
        frontmatter += "---\n\n"

        page_path.write_text(frontmatter + content, encoding="utf-8")
        self._pages[key] = {
            "title": key,
            "content": content,
            "tags": str(meta.get("tags", "")),
            "metadata": meta,
            "path": str(page_path),
        }

    async def remove(self, key: str):
        if not self.vault_path:
            return
        page_path = self.vault_path / f"{key}.md"
        if page_path.exists():
            page_path.unlink()
        self._pages.pop(key, None)
