"""Tool discovery and registration system — auto-discovers tools from superagent/tools/."""

from __future__ import annotations

import ast
import importlib
import inspect
import json
import os
import sys
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable


@dataclass
class ToolDef:
    name: str
    description: str
    schema: dict
    handler: Callable[..., str]
    toolset: str = "core"
    check_fn: Callable[[], bool] | None = None
    requires_env: list[str] = field(default_factory=list)
    is_async: bool = False


class ToolRegistry:
    def __init__(self):
        self._tools: dict[str, ToolDef] = {}
        self._toolset_map: dict[str, list[str]] = {}

    def register(self, tool: ToolDef):
        self._tools[tool.name] = tool
        if tool.toolset not in self._toolset_map:
            self._toolset_map[tool.toolset] = []
        self._toolset_map[tool.toolset].append(tool.name)

    def get(self, name: str) -> ToolDef | None:
        return self._tools.get(name)

    def list_tools(self, toolset: str | None = None) -> list[ToolDef]:
        if toolset:
            return [self._tools[n] for n in self._toolset_map.get(toolset, []) if n in self._tools]
        return list(self._tools.values())

    def get_schemas(self, toolset: str | None = None) -> list[dict]:
        return [t.schema for t in self.list_tools(toolset) if not t.check_fn or t.check_fn()]

    def execute(self, name: str, args: dict[str, Any]) -> str:
        tool = self.get(name)
        if not tool:
            return json.dumps({"error": f"Tool '{name}' not found"})
        if tool.check_fn and not tool.check_fn():
            return json.dumps({"error": f"Tool '{name}' not available (prerequisites not met)"})
        if tool.is_async:
            import asyncio
            try:
                loop = asyncio.get_event_loop()
            except RuntimeError:
                loop = asyncio.new_event_loop()
            return loop.run_until_complete(tool.handler(**args))
        return tool.handler(**args)


registry = ToolRegistry()


def discover_tools(tools_dir: str | Path | None = None):
    """Auto-discover tools by scanning superagent/tools/ for registry.register() calls."""
    if tools_dir is None:
        tools_dir = Path(__file__).resolve().parent.parent / "tools"
    else:
        tools_dir = Path(tools_dir)

    if not tools_dir.exists():
        return

    sys.path.insert(0, str(tools_dir.parent))

    for f in sorted(tools_dir.iterdir()):
        if f.name.startswith("_") or f.suffix not in (".py",):
            continue
        if f.name == "__init__.py":
            continue
        module_name = f"superagent.tools.{f.stem}"
        try:
            importlib.import_module(module_name)
        except Exception as e:
            import logging
            logging.getLogger(__name__).warning(f"Failed to load tool {module_name}: {e}")
