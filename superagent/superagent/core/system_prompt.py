"""Dynamic system prompt builder — composes system prompt from context, memory, skills."""

from __future__ import annotations

from dataclasses import dataclass, field


@dataclass
class PromptContext:
    agent_name: str = "SuperAgent"
    personality: str = "Helpful, concise, and capable AI assistant."
    tools_schemas: list[dict] = field(default_factory=list)
    memory_blocks: list[str] = field(default_factory=list)
    skills_summary: str = ""
    workspace_info: str = ""
    time_info: str = ""


def build_system_prompt(ctx: PromptContext) -> str:
    parts = [
        f"You are {ctx.agent_name}, a unified AI agent.",
        ctx.personality,
    ]

    if ctx.workspace_info:
        parts.append(f"\n## Workspace\n{ctx.workspace_info}")

    if ctx.time_info:
        parts.append(f"\n## Time\n{ctx.time_info}")

    if ctx.memory_blocks:
        parts.append("\n## Memory\n" + "\n".join(ctx.memory_blocks))

    if ctx.skills_summary:
        parts.append(f"\n## Skills\n{ctx.skills_summary}")

    if ctx.tools_schemas:
        tool_names = [s.get("function", {}).get("name", "?") for s in ctx.tools_schemas]
        parts.append(f"\n## Tools Available\n{', '.join(tool_names)}")

    return "\n\n".join(parts)
