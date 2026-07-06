"""Terminal tool — execute shell commands (from hermes terminal_tool)."""

from __future__ import annotations

import asyncio
import json
import subprocess
import sys
from superagent.core.tool_registry import ToolDef, registry


def execute_command(command: str, timeout: int = 30) -> str:
    try:
        result = subprocess.run(
            command,
            shell=True,
            capture_output=True,
            text=True,
            timeout=timeout,
        )
        stdout = result.stdout[-5000:]
        stderr = result.stderr[-2000:]
        exit_code = result.returncode

        output_parts = []
        if stdout:
            output_parts.append(f"stdout:\n{stdout}")
        if stderr:
            output_parts.append(f"stderr:\n{stderr}")
        output = "\n".join(output_parts)

        return json.dumps({
            "success": exit_code == 0,
            "exit_code": exit_code,
            "output": output or "(no output)",
            "truncated": len(result.stdout) > 5000 or len(result.stderr) > 2000,
        })
    except subprocess.TimeoutExpired:
        return json.dumps({"error": f"Command timed out after {timeout}s", "timeout": timeout})
    except Exception as e:
        return json.dumps({"error": str(e)})


registry.register(ToolDef(
    name="execute_command",
    description="Execute a shell command and get its output",
    toolset="core",
    handler=lambda command, timeout=30, **kw: execute_command(command, int(timeout or 30)),
    schema={
        "type": "function",
        "function": {
            "name": "execute_command",
            "description": "Execute a shell command",
            "parameters": {
                "type": "object",
                "properties": {
                    "command": {"type": "string", "description": "The shell command to run"},
                    "timeout": {"type": "integer", "description": "Timeout in seconds", "default": 30},
                },
                "required": ["command"],
            },
        },
    },
))
