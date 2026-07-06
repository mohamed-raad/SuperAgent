"""Tests for core/mcp_manager.py"""

import pytest
from superagent.core.mcp_manager import McpManager, mcp_tool_is_readonly


class TestMcpManager:
    @pytest.mark.asyncio
    async def test_initial_state(self):
        mgr = McpManager()
        assert mgr.get_all_tools() == []
        assert mgr.get_status() == {}

    def test_get_generation(self):
        mgr = McpManager()
        assert mgr._generation == 0

    @pytest.mark.asyncio
    async def test_connect_unknown_transport(self):
        mgr = McpManager()
        result = await mgr.connect_server("test", "Test Server", "unknown")
        assert result is False
        assert mgr.get_status()["test"]["status"] == "error"

    @pytest.mark.asyncio
    async def test_disconnect_nonexistent(self):
        mgr = McpManager()
        await mgr.disconnect_server("nonexistent")
        assert "nonexistent" not in mgr.get_status()

    @pytest.mark.asyncio
    async def test_disconnect_all(self):
        mgr = McpManager()
        await mgr.disconnect_all()
        assert mgr.get_status() == {}


class TestMcpToolIsReadonly:
    def test_readonly_hint(self):
        tool = {"annotations": {"readOnlyHint": True}}
        assert mcp_tool_is_readonly(tool) is True

    def test_destructive_hint(self):
        tool = {"annotations": {"destructiveHint": True}}
        assert mcp_tool_is_readonly(tool) is False

    def test_no_annotations_read_verb(self):
        tool = {"name": "list_files"}
        assert mcp_tool_is_readonly(tool) is True

    def test_no_annotations_write_verb(self):
        tool = {"name": "delete_file"}
        assert mcp_tool_is_readonly(tool) is False

    def test_no_annotations_neutral(self):
        tool = {"name": "run"}
        assert mcp_tool_is_readonly(tool) is False
