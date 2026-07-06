"""File operation tools — read, write, search files (from hermes file_tools)."""

from __future__ import annotations

import json
import os
from pathlib import Path

from superagent.core.tool_registry import ToolDef, registry


def read_file(path: str, offset: int = 0, limit: int = 100) -> str:
    try:
        p = Path(path)
        if not p.exists():
            return json.dumps({"error": f"File not found: {path}"})
        content = p.read_text(encoding="utf-8")
        lines = content.splitlines()
        total = len(lines)
        selected = lines[offset:offset + limit] if limit else lines
        result = "\n".join(selected)
        return json.dumps({
            "success": True,
            "content": result,
            "total_lines": total,
            "line_count": len(selected),
            "offset": offset,
        })
    except Exception as e:
        return json.dumps({"error": str(e)})


def write_file(path: str, content: str) -> str:
    try:
        p = Path(path)
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(content, encoding="utf-8")
        return json.dumps({"success": True, "path": str(p.resolve()), "size": len(content)})
    except Exception as e:
        return json.dumps({"error": str(e)})


def search_files(pattern: str, path: str | None = None, max_results: int = 20) -> str:
    try:
        search_root = Path(path) if path else Path.cwd()
        if not search_root.exists():
            return json.dumps({"error": f"Path not found: {path}"})

        import fnmatch
        results = []
        for f in search_root.rglob("*"):
            if f.is_file() and fnmatch.fnmatch(f.name, pattern):
                try:
                    rel = f.relative_to(search_root)
                except ValueError:
                    rel = f.name
                results.append(str(rel))
                if len(results) >= max_results:
                    break

        return json.dumps({"success": True, "matches": results, "count": len(results), "root": str(search_root)})
    except Exception as e:
        return json.dumps({"error": str(e)})


registry.register(ToolDef(
    name="read_file",
    description="Read contents of a file with optional line offset/limit",
    toolset="core",
    handler=lambda path, offset=0, limit=100, **kw: read_file(path, offset, limit),
    schema={
        "type": "function",
        "function": {
            "name": "read_file",
            "description": "Read contents of a file",
            "parameters": {
                "type": "object",
                "properties": {
                    "path": {"type": "string", "description": "Path to the file"},
                    "offset": {"type": "integer", "description": "Line number to start from (0-indexed)", "default": 0},
                    "limit": {"type": "integer", "description": "Max lines to read", "default": 100},
                },
                "required": ["path"],
            },
        },
    },
))

registry.register(ToolDef(
    name="write_file",
    description="Write content to a file (creates directories as needed)",
    toolset="core",
    handler=lambda path, content, **kw: write_file(path, content),
    schema={
        "type": "function",
        "function": {
            "name": "write_file",
            "description": "Write content to a file",
            "parameters": {
                "type": "object",
                "properties": {
                    "path": {"type": "string", "description": "Path to write to"},
                    "content": {"type": "string", "description": "Content to write"},
                },
                "required": ["path", "content"],
            },
        },
    },
))

registry.register(ToolDef(
    name="search_files",
    description="Search for files matching a glob pattern",
    toolset="core",
    handler=lambda pattern, path=None, max_results=20, **kw: search_files(pattern, path, max_results),
    schema={
        "type": "function",
        "function": {
            "name": "search_files",
            "description": "Search for files matching a pattern",
            "parameters": {
                "type": "object",
                "properties": {
                    "pattern": {"type": "string", "description": "Glob pattern (e.g. *.py)"},
                    "path": {"type": "string", "description": "Root directory (defaults to cwd)"},
                    "max_results": {"type": "integer", "description": "Max results", "default": 20},
                },
                "required": ["pattern"],
            },
        },
    },
))
