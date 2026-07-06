"""Kanban sub-agent system — spawns sub-agents with per-task model selection via AGK."""

from __future__ import annotations

import asyncio
import json
import logging
import time
import uuid
from dataclasses import dataclass, field
from enum import Enum
from typing import Any

from .client import global_agk, ModelInfo

logger = logging.getLogger(__name__)


class TaskStatus(Enum):
    PENDING = "pending"
    RUNNING = "running"
    COMPLETED = "completed"
    FAILED = "failed"


@dataclass
class SubAgentConfig:
    agent_id: str
    role: str = "worker"
    model: str = ""
    strategy: str = "single"
    domain: str = "general"
    instructions: str = ""
    max_iterations: int = 10
    priority: int = 50


@dataclass
class KanbanTask:
    id: str
    parent_session: str
    goal: str
    status: TaskStatus = TaskStatus.PENDING
    config: SubAgentConfig | None = None
    result: str = ""
    error: str = ""
    created_at: float = 0.0
    started_at: float = 0.0
    completed_at: float = 0.0


class KanbanOrchestrator:
    def __init__(self):
        self._tasks: dict[str, KanbanTask] = {}
        self._agents: dict[str, SubAgentConfig] = {}
        self._model_pool: dict[str, list[ModelInfo]] = {}

    def register_agent(self, config: SubAgentConfig):
        self._agents[config.agent_id] = config
        logger.info(f"Registered sub-agent: {config.agent_id} ({config.role})")

    def get_agent(self, agent_id: str) -> SubAgentConfig | None:
        return self._agents.get(agent_id)

    def list_agents(self) -> list[SubAgentConfig]:
        return list(self._agents.values())

    def create_task(self, session_id: str, goal: str, domain: str = "general", model: str = "") -> str:
        task_id = f"task-{uuid.uuid4().hex[:12]}"
        config = SubAgentConfig(
            agent_id=f"kanban-{task_id}",
            model=model,
            domain=domain,
        )

        domain_agent = self._select_agent_for_domain(domain)
        if domain_agent:
            config.model = domain_agent.model or config.model
            config.strategy = domain_agent.strategy or config.strategy
            config.instructions = domain_agent.instructions or config.instructions

        task = KanbanTask(
            id=task_id,
            parent_session=session_id,
            goal=goal,
            config=config,
            created_at=time.time(),
        )
        self._tasks[task_id] = task
        logger.info(f"Created task {task_id} for session {session_id}: {goal[:60]}")
        return task_id

    def _select_agent_for_domain(self, domain: str) -> SubAgentConfig | None:
        exact = [a for a in self._agents.values() if a.domain == domain]
        if exact:
            return max(exact, key=lambda a: a.priority)
        general = [a for a in self._agents.values() if a.domain == "general"]
        return max(general, key=lambda a: a.priority) if general else None

    def get_task(self, task_id: str) -> KanbanTask | None:
        return self._tasks.get(task_id)

    def list_tasks(self, status: TaskStatus | None = None) -> list[KanbanTask]:
        tasks = list(self._tasks.values())
        if status:
            tasks = [t for t in tasks if t.status == status]
        return sorted(tasks, key=lambda t: t.created_at, reverse=True)

    async def run_task(self, task_id: str) -> str:
        task = self._tasks.get(task_id)
        if not task:
            return "Task not found"

        task.status = TaskStatus.RUNNING
        task.started_at = time.time()

        try:
            messages = [
                {"role": "system", "content": self._build_system_prompt(task)},
                {"role": "user", "content": task.goal},
            ]
            model = task.config.model or ""
            result = await global_agk.submit_chat(messages, model=model)

            choices = result.get("choices", [])
            if choices and choices[0].get("message"):
                task.result = choices[0]["message"].get("content", "")
            else:
                task.result = json.dumps(result)

            task.status = TaskStatus.COMPLETED
        except Exception as e:
            task.status = TaskStatus.FAILED
            task.error = str(e)
            logger.error(f"Task {task_id} failed: {e}")

        task.completed_at = time.time()
        return task.result or task.error

    def _build_system_prompt(self, task: KanbanTask) -> str:
        cfg = task.config
        parts = [
            "You are a focused sub-agent operating within a larger AI system.",
            f"Role: {cfg.role}",
            f"Domain: {cfg.domain}",
            f"Strategy: {cfg.strategy}",
        ]
        if cfg.instructions:
            parts.append(f"\nInstructions:\n{cfg.instructions}")
        parts.append("\nComplete the assigned goal precisely. Respond only with the required output.")
        return "\n".join(parts)

    def task_summary(self) -> dict:
        by_status = {}
        for t in self._tasks.values():
            s = t.status.value
            by_status[s] = by_status.get(s, 0) + 1
        recent = sorted(self._tasks.values(), key=lambda t: t.created_at, reverse=True)[:20]
        return {
            "total": len(self._tasks),
            "by_status": by_status,
            "recent": [
                {
                    "id": t.id,
                    "goal": t.goal[:80],
                    "status": t.status.value,
                    "domain": t.config.domain if t.config else "",
                    "created": t.created_at,
                }
                for t in recent
            ],
        }


global_kanban = KanbanOrchestrator()
