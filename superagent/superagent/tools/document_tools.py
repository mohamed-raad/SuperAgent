"""Document tools — index and search documents via vector store (odysseus document RAG)."""

from __future__ import annotations

import json
import os
from pathlib import Path

from superagent.core.tool_registry import ToolDef, registry
from superagent.memory.vector_store import VectorStore

_doc_store = VectorStore()


async def index_document(filepath: str, content: str = "", metadata: str = "") -> str:
    doc_id = filepath.replace("\\", "/").split("/")[-1]
    if not content and os.path.isfile(filepath):
        try:
            content = Path(filepath).read_text(encoding="utf-8", errors="replace")
        except Exception as e:
            return json.dumps({"error": f"Failed to read file: {str(e)}"})
    if not content:
        return json.dumps({"error": "No content provided or file empty"})

    meta = {}
    if metadata:
        try:
            meta = json.loads(metadata)
        except json.JSONDecodeError:
            meta = {"tag": metadata}

    await _doc_store.add(doc_id, content[:5000], meta)
    return json.dumps({"success": True, "document_id": doc_id, "length": len(content)})


async def search_documents(query: str, limit: int = 5) -> str:
    from superagent.memory.orchestrator import MemoryQuery

    results = await _doc_store.query(MemoryQuery(text=query, limit=limit))
    if not results:
        return json.dumps({"success": True, "results": [], "count": 0})

    docs = []
    for r in results:
        docs.append({
            "id": r.source,
            "content": r.content,
            "relevance": round(r.relevance, 3),
        })
    return json.dumps({"success": True, "results": docs, "count": len(docs)})


async def list_documents() -> str:
    docs = await _doc_store.list_documents()
    return json.dumps({"success": True, "documents": docs, "count": len(docs)})


registry.register(ToolDef(
    name="index_document",
    description="Index a document into the vector store for RAG search",
    toolset="core",
    is_async=True,
    handler=lambda filepath="", content="", metadata="", **kw: index_document(filepath, content, metadata),
    schema={
        "type": "function",
        "function": {
            "name": "index_document",
            "description": "Index a document for semantic search",
            "parameters": {
                "type": "object",
                "properties": {
                    "filepath": {"type": "string", "description": "Path to document file"},
                    "content": {"type": "string", "description": "Document content (if no filepath)"},
                    "metadata": {"type": "string", "description": "Optional JSON metadata"},
                },
                "required": [],
            },
        },
    },
))

registry.register(ToolDef(
    name="search_documents",
    description="Search indexed documents via vector similarity",
    toolset="core",
    is_async=True,
    handler=lambda query, limit=5, **kw: search_documents(query, int(limit or 5)),
    schema={
        "type": "function",
        "function": {
            "name": "search_documents",
            "description": "Search documents by semantic similarity",
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {"type": "string", "description": "Search query"},
                    "limit": {"type": "integer", "description": "Max results", "default": 5},
                },
                "required": ["query"],
            },
        },
    },
))

registry.register(ToolDef(
    name="list_documents",
    description="List all indexed documents",
    toolset="core",
    is_async=True,
    handler=lambda **kw: list_documents(),
    schema={
        "type": "function",
        "function": {
            "name": "list_documents",
            "description": "List all documents in the vector store",
            "parameters": {"type": "object", "properties": {}},
        },
    },
))
