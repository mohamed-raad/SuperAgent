"""Web tools — search, fetch, and extract web content (from hermes web_tools)."""

from __future__ import annotations

import json
import os
from superagent.core.tool_registry import ToolDef, registry


async def web_search(query: str, max_results: int = 5) -> str:
    from httpx import AsyncClient
    search_provider = os.getenv("SEARCH_PROVIDER", "duckduckgo")
    try:
        if search_provider == "duckduckgo":
            async with AsyncClient(timeout=15) as client:
                resp = await client.get("https://api.duckduckgo.com/", params={
                    "q": query, "format": "json", "no_html": 1, "skip_disambig": 1,
                })
                data = resp.json()
                results = []
                related = data.get("RelatedTopics", [])
                for r in related[:max_results]:
                    text = r.get("Text", r.get("Result", ""))
                    url = r.get("FirstURL", "")
                    if text:
                        results.append({"title": text[:100], "url": url, "snippet": text[:300]})
                return json.dumps({"success": True, "results": results})
        return json.dumps({"error": f"Unknown search provider: {search_provider}"})
    except Exception as e:
        return json.dumps({"error": f"Search failed: {str(e)}"})


async def web_fetch(url: str) -> str:
    from httpx import AsyncClient
    try:
        async with AsyncClient(timeout=30, follow_redirects=True) as client:
            resp = await client.get(url, headers={
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
            })
            content = resp.text[:10000]
            return json.dumps({"success": True, "url": url, "content": content, "status": resp.status_code})
    except Exception as e:
        return json.dumps({"error": str(e)})


registry.register(ToolDef(
    name="web_search",
    description="Search the web for information",
    toolset="core",
    is_async=True,
    handler=lambda query, max_results=5, **kw: web_search(query, int(max_results or 5)),
    schema={
        "type": "function",
        "function": {
            "name": "web_search",
            "description": "Search the web for current information",
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {"type": "string", "description": "Search query"},
                    "max_results": {"type": "integer", "description": "Max results", "default": 5},
                },
                "required": ["query"],
            },
        },
    },
))

registry.register(ToolDef(
    name="web_fetch",
    description="Fetch content from a URL",
    toolset="core",
    is_async=True,
    handler=lambda url, **kw: web_fetch(url),
    schema={
        "type": "function",
        "function": {
            "name": "web_fetch",
            "description": "Fetch and read content from a URL",
            "parameters": {
                "type": "object",
                "properties": {
                    "url": {"type": "string", "description": "The URL to fetch"},
                },
                "required": ["url"],
            },
        },
    },
))
