"""Core agent conversation loop — orchestrates LLM calls, tool execution, and memory sync."""

from __future__ import annotations

import json
import logging
import time
from dataclasses import dataclass, field
from typing import Any

from .context_engine import ConversationContext
from .providers import ChatMessage, ChatResponse, ChatChoice, global_router
from .system_prompt import PromptContext, build_system_prompt
from .tool_registry import registry

logger = logging.getLogger(__name__)


@dataclass
class AgentConfig:
    max_iterations: int = 30
    context_window: int = 32000
    model: str = "AGK"
    agent_name: str = "SuperAgent"
    personality: str = "Helpful, concise, and capable AI assistant."


class Agent:
    def __init__(
        self,
        config: AgentConfig | None = None,
        memory_orchestrator=None,
        skill_manager=None,
        provider=None,
    ):
        self.config = config or AgentConfig()
        self._provider = provider
        self.context = ConversationContext(max_tokens=self.config.context_window)
        self.memory_blocks: list[str] = []
        self.orchestrator = memory_orchestrator
        self.skill_manager = skill_manager
        self.prompt_context = PromptContext(
            agent_name=self.config.agent_name,
            personality=self.config.personality,
        )
        self._session_id = f"{self.config.agent_name}-{int(time.time())}"

    def set_system_prompt(self, prompt: str):
        self.context.system_prompt = prompt

    def set_memory_blocks(self, blocks: list[str]):
        self.memory_blocks = blocks

    def add_user_message(self, content: str):
        self.context.add_entry("user", content)

    def add_assistant_message(self, content: str):
        self.context.add_entry("assistant", content)

    def add_tool_result(self, tool_name: str, result: str):
        self.context.add_entry("tool", f"Result of {tool_name}:\n{result[:2000]}")

    async def _fetch_memory(self, user_message: str) -> list[str]:
        if not self.orchestrator:
            return []
        try:
            block = await self.orchestrator.build_system_prompt_block(user_message, limit=5)
            if block:
                return [block]
        except Exception as e:
            logger.warning(f"Memory fetch failed: {e}")
        return []

    async def _store_conversation(self, user_msg: str, assistant_msg: str, iterations: int):
        if not self.orchestrator:
            return
        try:
            summary = f"User: {user_msg[:300]}\nAgent: {assistant_msg[:300]}"
            await self.orchestrator.add_to_all(
                key=f"session:{self._session_id}:{int(time.time())}",
                content=summary,
                metadata={"iterations": iterations, "model": self.config.model},
            )
        except Exception as e:
            logger.warning(f"Failed to store conversation: {e}")

    async def run(self, user_message: str) -> str:
        start_time = time.time()
        logger.info(f"Agent run starting (message len={len(user_message)})")

        memory_blocks = await self._fetch_memory(user_message)
        self.memory_blocks = memory_blocks

        skill_blocks = ""
        if self.skill_manager:
            try:
                skill_blocks = self.skill_manager.get_instructions_block()
            except Exception as e:
                logger.warning(f"Skill loading failed: {e}")

        self.add_user_message(user_message)
        self.context.compact()

        tool_schemas = registry.get_schemas(toolset="core")

        self.prompt_context.tools_schemas = tool_schemas
        self.prompt_context.memory_blocks = self.memory_blocks
        self.prompt_context.skills_summary = skill_blocks
        system_prompt = build_system_prompt(self.prompt_context)
        self.set_system_prompt(system_prompt)

        messages_data = self.context.to_messages()
        llm_messages = [ChatMessage(role=m["role"], content=m["content"]) for m in messages_data]

        iterations = 0
        while iterations < self.config.max_iterations:
            iterations += 1

            router = self._provider or global_router
            response = await router.chat(
                messages=llm_messages,
                model=self.config.model,
            )

            if not response.choices or not response.choices[0].message:
                error_msg = "No response from LLM"
                logger.error(error_msg)
                return error_msg

            msg = response.choices[0].message

            if msg.tool_calls:
                self.add_assistant_message(f"[Tool calls: {len(msg.tool_calls)}]")

                for tc in msg.tool_calls:
                    func_name = tc.get("function", {}).get("name", "")
                    try:
                        raw_args = tc.get("function", {}).get("arguments", "{}")
                        func_args = json.loads(raw_args) if isinstance(raw_args, str) else raw_args
                    except json.JSONDecodeError:
                        func_args = {}

                    logger.info(f"Executing tool: {func_name}({func_args})")
                    result = registry.execute(func_name, func_args)

                    self.add_tool_result(func_name, result)
                    llm_messages.append(ChatMessage(role="tool", content=result, tool_call_id=tc.get("id", ""), name=func_name))
                continue

            final_content = msg.content or ""
            elapsed = time.time() - start_time

            self.add_assistant_message(final_content)
            await self._store_conversation(user_message, final_content, iterations)

            logger.info(f"Agent run complete ({iterations} iterations, {elapsed:.2f}s)")
            return final_content

        return "Max iterations reached without final response."

    def run_sync(self, user_message: str) -> str:
        import asyncio
        try:
            loop = asyncio.get_event_loop()
        except RuntimeError:
            loop = asyncio.new_event_loop()
            asyncio.set_event_loop(loop)
        return loop.run_until_complete(self.run(user_message))
