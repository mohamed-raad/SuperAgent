"""Memory viewer routes — browse and query unified memory layers."""

from __future__ import annotations

import json
import logging

from fastapi import APIRouter, Query
from fastapi.responses import HTMLResponse

from superagent.memory.orchestrator import MemoryQuery, global_orchestrator

logger = logging.getLogger(__name__)
router = APIRouter()


@router.get("/viewer", response_class=HTMLResponse)
async def memory_viewer():
    layers = global_orchestrator.list_layers()

    layers_html = "<table><tr><th>Layer</th><th>Priority</th></tr>"
    for l in layers:
        layers_html += f"<tr><td>{l['name']}</td><td>{l['priority']}</td></tr>"
    layers_html += "</table>"

    return f"""
    <h1>Memory System</h1>
    <div class="card">
        <h2>Memory Layers ({len(layers)})</h2>
        {layers_html}
    </div>
    <div class="card">
        <h2>Query Memory</h2>
        <div class="flex">
            <input type="text" id="memory-query" placeholder="Search memory..." style="flex:1">
            <button hx-post="/api/memory/query" hx-include="#memory-query" hx-target="#memory-results">Search</button>
        </div>
        <div id="memory-results" style="margin-top:15px"></div>
    </div>
    <div class="card">
        <h2>Memory Status</h2>
        <p>Layers registered: {len(layers)}</p>
        <p>Orchestrator active: {'yes' if len(layers) > 0 else 'no'}</p>
    </div>
    """


@router.post("/query", response_class=HTMLResponse)
async def query_memory(query: str = Query(default="")):
    if not query:
        return "<p>Enter a query to search memory</p>"

    mq = MemoryQuery(text=query, limit=5)
    results = await global_orchestrator.query(mq)

    if not results:
        return "<p>No results found</p>"

    html = "<table><tr><th>Layer</th><th>Relevance</th><th>Content</th></tr>"
    for r in results:
        relevance_pct = f"{r.relevance * 100:.0f}%"
        content_preview = r.content[:200]
        html += f"<tr><td>{r.layer}</td><td>{relevance_pct}</td><td><small>{content_preview}</small></td></tr>"
    html += "</table>"
    return html
