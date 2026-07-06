"""Graph Store — Graphify-inspired knowledge graph for codebase entities and relationships."""

from __future__ import annotations

import json
import logging
from pathlib import Path
from typing import Any

from .orchestrator import LayerAdapter, MemoryQuery, MemoryResult

logger = logging.getLogger(__name__)


class GraphStore(LayerAdapter):
    """Loads and queries a Graphify knowledge graph JSON file."""

    name = "graph_store"

    def __init__(self, graph_path: str | Path | None = None):
        self.graph_path = Path(graph_path) if graph_path else None
        self._nodes: list[dict] = []
        self._edges: list[dict] = []
        self._loaded = False

    def load_from_file(self, path: str | Path):
        self.graph_path = Path(path)
        self._loaded = False
        self._load()

    def _load(self):
        if self._loaded or not self.graph_path or not self.graph_path.exists():
            return
        try:
            data = json.loads(self.graph_path.read_text(encoding="utf-8"))
            self._nodes = data.get("nodes", data.get("vertices", []))
            self._edges = data.get("edges", data.get("relationships", []))
            self._loaded = True
            logger.info(f"Loaded graph: {len(self._nodes)} nodes, {len(self._edges)} edges")
        except Exception as e:
            logger.warning(f"Failed to load graph from {self.graph_path}: {e}")

    async def query(self, query: MemoryQuery) -> list[MemoryResult]:
        self._load()
        results = []

        query_lower = query.text.lower()
        query_words = set(query_lower.split())

        for edge in self._edges:
            source_label = str(edge.get("source", edge.get("from", ""))).lower()
            target_label = str(edge.get("target", edge.get("to", ""))).lower()
            edge_type = str(edge.get("type", edge.get("label", edge.get("relationship", "")))).lower()

            combined = f"{source_label} {target_label} {edge_type}"
            score = sum(1 for w in query_words if w in combined) / max(len(query_words), 1)

            if score > 0:
                results.append(MemoryResult(
                    layer=self.name,
                    content=f"{edge.get('source', '?')} --[{edge.get('type', edge.get('label', '?'))}]--> {edge.get('target', '?')}",
                    relevance=score * 0.7,
                    source="graphify",
                ))

        for node in self._nodes:
            label = str(node.get("label", node.get("name", node.get("id", "")))).lower()
            desc = str(node.get("description", node.get("type", ""))).lower()
            combined = f"{label} {desc}"
            score = sum(1 for w in query_words if w in combined) / max(len(query_words), 1)

            if score > 0.3:
                results.append(MemoryResult(
                    layer=self.name,
                    content=f"Node: {node.get('label', node.get('name', node.get('id', '?')))} ({node.get('description', '')})",
                    relevance=score * 0.8,
                    source="graphify",
                ))

        return results

    async def add(self, key: str, content: str, metadata: dict | None = None):
        pass

    async def remove(self, key: str):
        pass
