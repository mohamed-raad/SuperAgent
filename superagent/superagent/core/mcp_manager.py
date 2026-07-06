"""MCP Manager — connect and manage MCP (Model Context Protocol) tool servers (odysseus).

Supports stdio, SSE, and Streamable HTTP transports. Each server exposes tools
that are made available to the agent loop.
"""

from __future__ import annotations

import json
import logging
import os
from typing import Any

logger = logging.getLogger(__name__)

_MCP_READONLY_VERBS = (
    "list", "get", "read", "search", "fetch", "query", "find", "describe",
    "show", "view", "lookup", "count", "status", "info", "inspect", "summar",
)


def mcp_tool_is_readonly(tool: dict) -> bool:
    ann = tool.get("annotations")
    read_hint = None
    destructive = None
    if ann is not None:
        if isinstance(ann, dict):
            read_hint = ann.get("readOnlyHint")
            destructive = ann.get("destructiveHint")
        else:
            read_hint = getattr(ann, "readOnlyHint", None)
            destructive = getattr(ann, "destructiveHint", None)
    if read_hint is True:
        return True
    if read_hint is False or destructive is True:
        return False
    name = (tool.get("name") or "").lower()
    return name.startswith(_MCP_READONLY_VERBS)


class McpManager:
    def __init__(self):
        self._connections: dict[str, dict[str, Any]] = {}
        self._tools: dict[str, list[dict]] = {}
        self._sessions: dict[str, Any] = {}
        self._stacks: dict[str, Any] = {}
        self._generation = 0

    async def connect_server(
        self,
        server_id: str,
        name: str,
        transport: str,
        command: str | None = None,
        args: list[str] | None = None,
        env: dict[str, str] | None = None,
        url: str | None = None,
    ) -> bool:
        try:
            if transport == "stdio":
                res = await self._connect_stdio(server_id, name, command, args or [], env or {})
            elif transport == "sse":
                res = await self._connect_sse(server_id, name, url)
            else:
                logger.error(f"Unknown MCP transport: {transport}")
            self._connections[server_id] = {"status": "error", "error": f"Unknown transport: {transport}", "name": name}
            res = False
            if res:
                self._generation += 1
            return res
        except Exception as e:
            logger.error(f"Failed to connect MCP server {name} ({server_id}): {e}")
            self._connections[server_id] = {"status": "error", "error": str(e), "name": name}
            self._generation += 1
            return False

    async def _connect_stdio(self, server_id: str, name: str, command: str, args: list[str], env: dict[str, str]) -> bool:
        try:
            from mcp import ClientSession, StdioServerParameters
            from mcp.client.stdio import stdio_client
            from contextlib import AsyncExitStack

            server_params = StdioServerParameters(
                command=command,
                args=args,
                env={**os.environ, **env} if env else None,
            )
            stack = AsyncExitStack()
            try:
                transport = await stack.enter_async_context(stdio_client(server_params))
                read_stream, write_stream = transport
                session = await stack.enter_async_context(ClientSession(read_stream, write_stream))
                await session.initialize()
                tools_result = await session.list_tools()
            except Exception:
                await stack.aclose()
                raise

            tools = []
            for tool in tools_result.tools:
                tools.append({
                    "name": tool.name,
                    "description": tool.description or "",
                    "input_schema": tool.inputSchema if hasattr(tool, "inputSchema") else {},
                    "annotations": getattr(tool, "annotations", None),
                })

            self._sessions[server_id] = session
            self._stacks[server_id] = stack
            self._tools[server_id] = tools
            self._connections[server_id] = {
                "status": "connected",
                "name": name,
                "transport": "stdio",
                "tool_count": len(tools),
            }
            logger.info(f"MCP server connected: {name} ({server_id}) - {len(tools)} tools via stdio")
            return True

        except ImportError:
            logger.warning("MCP package not installed. Install with: pip install mcp")
            self._connections[server_id] = {"status": "error", "error": "mcp package not installed", "name": name}
            return False

    async def _connect_sse(self, server_id: str, name: str, url: str) -> bool:
        try:
            from mcp import ClientSession
            from mcp.client.sse import sse_client
            from contextlib import AsyncExitStack

            stack = AsyncExitStack()
            try:
                transport = await stack.enter_async_context(sse_client(url))
                read_stream, write_stream = transport
                session = await stack.enter_async_context(ClientSession(read_stream, write_stream))
                await session.initialize()
                tools_result = await session.list_tools()
            except Exception:
                await stack.aclose()
                raise

            tools = []
            for tool in tools_result.tools:
                tools.append({
                    "name": tool.name,
                    "description": tool.description or "",
                    "input_schema": tool.inputSchema if hasattr(tool, "inputSchema") else {},
                    "annotations": getattr(tool, "annotations", None),
                })

            self._sessions[server_id] = session
            self._stacks[server_id] = stack
            self._tools[server_id] = tools
            self._connections[server_id] = {
                "status": "connected",
                "name": name,
                "transport": "sse",
                "tool_count": len(tools),
            }
            logger.info(f"MCP server connected: {name} ({server_id}) - {len(tools)} tools via SSE")
            return True

        except ImportError:
            logger.warning("MCP package not installed. Install with: pip install mcp")
            self._connections[server_id] = {"status": "error", "error": "mcp package not installed", "name": name}
            return False

    async def call_tool(self, server_id: str, tool_name: str, arguments: dict) -> str:
        session = self._sessions.get(server_id)
        if not session:
            return json.dumps({"error": f"MCP server '{server_id}' not connected"})
        try:
            result = await session.call_tool(tool_name, arguments)
            return json.dumps({
                "content": [{"type": c.type, "text": c.text} for c in result.content],
                "isError": getattr(result, "isError", False),
            })
        except Exception as e:
            logger.error(f"MCP tool call failed: {server_id}/{tool_name}: {e}")
            return json.dumps({"error": str(e)})

    async def disconnect_server(self, server_id: str):
        stack = self._stacks.pop(server_id, None)
        if stack:
            try:
                await stack.aclose()
            except Exception as e:
                logger.warning(f"MCP server cleanup failed: {server_id}: {e}")
        self._sessions.pop(server_id, None)
        self._tools.pop(server_id, None)
        self._connections.pop(server_id, None)
        self._generation += 1

    def get_all_tools(self) -> list[dict]:
        all_tools = []
        for sid, tools in self._tools.items():
            for tool in tools:
                all_tools.append({**tool, "_server_id": sid})
        return all_tools

    def get_status(self) -> dict[str, dict]:
        return dict(self._connections)

    async def disconnect_all(self):
        for sid in list(self._stacks.keys()):
            await self.disconnect_server(sid)


global_mcp_manager = McpManager()
