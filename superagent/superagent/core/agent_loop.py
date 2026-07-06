"""Enhanced agent conversation loop — 6-phase processing with per-turn prologue.

Phases:
  1. Prologue  — task_id/turn_id setup, counter reset, memory fetch, system prompt build
  2. Think     — first LLM call for reasoning
  3. Tools     — structured tool call execution
  4. Context   — context window management & compression
  5. Output    — format and return final response
  6. Epilogue  — store conversation, emit events, trigger skill learning
"""

from __future__ import annotations

import json
import logging
import time
import uuid
from dataclasses import dataclass, field
from typing import Any

from .context_engine import ConversationContext
from .event_bus import Event, global_bus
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
    compression_enabled: bool = True
    compression_threshold: float = 0.85
    skill_learning_enabled: bool = True


@dataclass
class TurnState:
    """Values produced by prologue, consumed by loop phases."""
    task_id: str
    turn_id: str
    messages: list[ChatMessage]
    user_message: str
    memory_blocks: list[str]
    skill_blocks: str
    system_prompt: str
    start_time: float
    iterations: int = 0


class Agent:
    def __init__(
        self,
        config: AgentConfig | None = None,
        memory_orchestrator=None,
        skill_manager=None,
        skill_curator=None,
        provider=None,
    ):
        self.config = config or AgentConfig()
        self._provider = provider
        self.context = ConversationContext(max_tokens=self.config.context_window)
        self.memory_blocks: list[str] = []
        self.orchestrator = memory_orchestrator
        self.skill_manager = skill_manager
        self.skill_curator = skill_curator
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

    # ── Phase 1: Prologue ──────────────────────────────────────────────

    async def _prologue(self, user_message: str) -> TurnState:
        task_id = str(uuid.uuid4())
        turn_id = f"{self._session_id}:{task_id}:{uuid.uuid4().hex[:8]}"
        start_time = time.time()

        logger.info(f"Prologue: turn={turn_id} msg_len={len(user_message)}")

        await global_bus.emit("agent.turn_start", {
            "session_id": self._session_id,
            "task_id": task_id,
            "turn_id": turn_id,
        })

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

        return TurnState(
            task_id=task_id,
            turn_id=turn_id,
            messages=llm_messages,
            user_message=user_message,
            memory_blocks=memory_blocks,
            skill_blocks=skill_blocks,
            system_prompt=system_prompt,
            start_time=start_time,
        )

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

    # ── Phase 2-3: Think + Tools loop ─────────────────────────────────

    async def _think_and_execute(self, state: TurnState) -> str:
        messages = state.messages
        router = self._provider or global_router

        while state.iterations < self.config.max_iterations:
            state.iterations += 1

            # Phase 2: Think — call LLM
            response = await router.chat(
                messages=messages,
                model=self.config.model,
            )

            if not response.choices or not response.choices[0].message:
                error_msg = "No response from LLM"
                logger.error(error_msg)
                return error_msg

            msg = response.choices[0].message

            # Phase 3: Tools — execute any tool calls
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

                    await global_bus.emit("tool.call", {
                        "tool": func_name,
                        "args": func_args,
                        "turn_id": state.turn_id,
                    })

                    result = registry.execute(func_name, func_args)
                    self.add_tool_result(func_name, result)
                    messages.append(
                        ChatMessage(role="tool", content=result, tool_call_id=tc.get("id", ""), name=func_name)
                    )
                continue

            # Phase 5: Output — final content from LLM
            final_content = msg.content or ""

            # Phase 4: Context — compress if needed
            if self.config.compression_enabled:
                messages = self._maybe_compress(messages)

            # Phase 6: Epilogue
            self.add_assistant_message(final_content)
            await self._epilogue(state, final_content)

            return final_content

        return "Max iterations reached without final response."

    # ── Phase 4: Context compression ──────────────────────────────────

    def _maybe_compress(self, messages: list[ChatMessage]) -> list[ChatMessage]:
        total_chars = sum(len(m.content or "") for m in messages)
        if total_chars > self.config.context_window * self.config.compression_threshold:
            logger.info(f"Compressing context ({total_chars} chars)")
            self.context.compact()
            messages_data = self.context.to_messages()
            return [ChatMessage(role=m["role"], content=m["content"]) for m in messages_data]
        return messages

    # ── Phase 6: Epilogue ─────────────────────────────────────────────

    async def _epilogue(self, state: TurnState, final_content: str):
        elapsed = time.time() - state.start_time
        logger.info(f"Epilogue: turn={state.turn_id} iterations={state.iterations} elapsed={elapsed:.2f}s")

        await self._store_conversation(state.user_message, final_content, state.iterations)

        await global_bus.emit("agent.turn_complete", {
            "session_id": self._session_id,
            "task_id": state.task_id,
            "turn_id": state.turn_id,
            "iterations": state.iterations,
            "elapsed": elapsed,
            "response_length": len(final_content),
        })

        if self.config.skill_learning_enabled and self.skill_curator:
            try:
                self.skill_curator.record_interaction(
                    state.user_message,
                    final_content,
                    tools_used=[],
                    model=self.config.model,
                )
            except Exception as e:
                logger.warning(f"Skill learning failed: {e}")

    # ── Public API ────────────────────────────────────────────────────

    async def run(self, user_message: str) -> str:
        state = await self._prologue(user_message)
        return await self._think_and_execute(state)

    def run_sync(self, user_message: str) -> str:
        import asyncio
        try:
            loop = asyncio.get_event_loop()
        except RuntimeError:
            loop = asyncio.new_event_loop()
            asyncio.set_event_loop(loop)
        return loop.run_until_complete(self.run(user_message))
