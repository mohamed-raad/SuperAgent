"""Vector Store — ChromaDB-based semantic similarity search for documents and facts (odysseus-inspired)."""

from __future__ import annotations

import logging
from typing import Any

from .orchestrator import LayerAdapter, MemoryQuery, MemoryResult

logger = logging.getLogger(__name__)


class VectorStore(LayerAdapter):
    """Semantic similarity search using ChromaDB or a simple TF-IDF fallback."""

    name = "vector_store"

    def __init__(self, collection_name: str = "superagent_memory"):
        self.collection_name = collection_name
        self._client = None
        self._collection = None
        self._local_store: dict[str, str] = {}
        self._local_index: list[str] = []

    async def _ensure_chroma(self):
        if self._client is not None:
            return
        try:
            import chromadb
            self._client = chromadb.HttpClient(host="localhost", port=8100)
            self._collection = self._client.get_or_create_collection(self.collection_name)
            logger.info("Connected to ChromaDB")
        except Exception:
            logger.info("ChromaDB not available, using local fallback")

    async def query(self, query: MemoryQuery) -> list[MemoryResult]:
        await self._ensure_chroma()

        if self._collection:
            return await self._query_chroma(query)
        return self._query_local(query)

    async def _query_chroma(self, query: MemoryQuery) -> list[MemoryResult]:
        try:
            results = self._collection.query(query_texts=[query.text], n_results=query.limit)
            mem_results = []
            if results.get("ids") and results["ids"][0]:
                for i, doc_id in enumerate(results["ids"][0]):
                    content = results["documents"][0][i] if results.get("documents") else ""
                    distance = results["distances"][0][i] if results.get("distances") else 0
                    relevance = max(0.0, 1.0 - distance)
                    mem_results.append(MemoryResult(
                        layer=self.name,
                        content=content[:500],
                        relevance=relevance,
                        source=doc_id,
                    ))
            return mem_results
        except Exception as e:
            logger.warning(f"ChromaDB query failed: {e}")
            return self._query_local(query)

    def _query_local(self, query: MemoryQuery) -> list[MemoryResult]:
        query_lower = query.text.lower()
        query_words = set(query_lower.split())
        results = []

        for key, content in self._local_store.items():
            combined = f"{key} {content[:500]}".lower()
            score = sum(1 for w in query_words if w in combined) / max(len(query_words), 1)
            if score > 0:
                results.append(MemoryResult(
                    layer=self.name,
                    content=content[:500],
                    relevance=score,
                    source=key,
                ))

        results.sort(key=lambda r: r.relevance, reverse=True)
        return results[:query.limit]

    async def add(self, key: str, content: str, metadata: dict | None = None):
        await self._ensure_chroma()

        if self._collection:
            try:
                self._collection.add(
                    ids=[key],
                    documents=[content],
                    metadatas=[{"source": key, **(metadata or {})}],
                )
            except Exception as e:
                logger.warning(f"ChromaDB add failed: {e}")

        self._local_store[key] = content

    async def remove(self, key: str):
        if self._collection:
            try:
                self._collection.delete(ids=[key])
            except Exception as e:
                logger.warning(f"ChromaDB delete failed: {e}")
        self._local_store.pop(key, None)

    async def list_documents(self) -> list[dict]:
        docs = []
        if self._collection:
            try:
                results = self._collection.get()
                if results.get("ids"):
                    for i, doc_id in enumerate(results["ids"]):
                        docs.append({
                            "id": doc_id,
                            "content": results["documents"][i][:200] if results.get("documents") else "",
                        })
            except Exception:
                pass
        for key in self._local_store:
            if not any(d["id"] == key for d in docs):
                docs.append({"id": key, "content": self._local_store[key][:200]})
        return docs
