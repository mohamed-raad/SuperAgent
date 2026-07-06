"""Memory Orchestrator — MiMo-Code inspired: ranks, merges, and injects memory layers per request."""

from __future__ import annotations

import asyncio
import logging
from dataclasses import dataclass, field
from typing import Any

logger = logging.getLogger(__name__)


@dataclass
class MemoryResult:
    layer: str
    content: str
    relevance: float = 0.5
    source: str = ""


@dataclass
class MemoryQuery:
    text: str
    domain: str = "general"
    limit: int = 5


class LayerAdapter:
    name: str = "base"

    async def query(self, query: MemoryQuery) -> list[MemoryResult]:
        return []

    async def add(self, key: str, content: str, metadata: dict | None = None):
        pass

    async def remove(self, key: str):
        pass


class MemoryOrchestrator:
    def __init__(self):
        self._layers: list[LayerAdapter] = []
        self._layer_priority: dict[str, int] = {}
        self._default_priority = [
            "session_search",
            "vector_store",
            "graph_store",
            "wiki_vault",
            "llm_wiki_cache",
        ]

    def register_layer(self, layer: LayerAdapter, priority: int | None = None):
        self._layers.append(layer)
        if priority is not None:
            self._layer_priority[layer.name] = priority

    def _get_priority(self, layer_name: str) -> int:
        if layer_name in self._layer_priority:
            return self._layer_priority[layer_name]
        try:
            return self._default_priority.index(layer_name)
        except ValueError:
            return 99

    async def query(self, query: MemoryQuery) -> list[MemoryResult]:
        if not self._layers:
            logger.warning("No memory layers registered")
            return []

        sorted_layers = sorted(self._layers, key=lambda l: self._get_priority(l.name))
        tasks = [layer.query(query) for layer in sorted_layers]

        results = await asyncio.gather(*tasks, return_exceptions=True)

        all_results: list[MemoryResult] = []
        for i, layer in enumerate(sorted_layers):
            res = results[i]
            if isinstance(res, Exception):
                logger.warning(f"Memory layer '{layer.name}' failed: {res}")
                continue
            all_results.extend(res)

        all_results.sort(key=lambda r: r.relevance, reverse=True)

        seen = set()
        deduped = []
        for r in all_results:
            key = r.content[:100]
            if key not in seen:
                seen.add(key)
                deduped.append(r)

        return deduped[:query.limit]

    async def add_to_all(self, key: str, content: str, metadata: dict | None = None):
        for layer in self._layers:
            try:
                await layer.add(key, content, metadata)
            except Exception as e:
                logger.warning(f"Failed to add to layer '{layer.name}': {e}")

    async def build_system_prompt_block(self, query: str, limit: int = 3) -> str:
        results = await self.query(MemoryQuery(text=query, limit=limit))
        if not results:
            return ""
        blocks = []
        for r in results:
            blocks.append(f"[{r.layer}:{r.source}] {r.content[:500]}")
        return "## Memory Context\n" + "\n".join(blocks)

    @property
    def layer_count(self) -> int:
        return len(self._layers)

    def list_layers(self) -> list[dict]:
        return [
            {
                "name": l.name,
                "priority": self._get_priority(l.name),
            }
            for l in sorted(self._layers, key=lambda l: self._get_priority(l.name))
        ]


global_orchestrator = MemoryOrchestrator()
