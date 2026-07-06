"""Skill manager — load, discover, and manage agent skills (hermes-inspired)."""

from __future__ import annotations

import logging
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable

logger = logging.getLogger(__name__)


@dataclass
class Skill:
    name: str
    description: str
    instructions: str
    path: str = ""
    category: str = "general"
    tags: list[str] = field(default_factory=list)


class SkillManager:
    def __init__(self, skills_dir: str | Path | None = None):
        self.skills_dir = Path(skills_dir) if skills_dir else None
        self._skills: dict[str, Skill] = {}

    def discover(self):
        if not self.skills_dir or not self.skills_dir.exists():
            return
        for skill_dir in self.skills_dir.iterdir():
            if not skill_dir.is_dir():
                continue
            skill_file = skill_dir / "SKILL.md"
            if not skill_file.exists():
                continue
            try:
                content = skill_file.read_text(encoding="utf-8")
                name = skill_dir.name
                description = ""

                lines = content.split("\n")
                for line in lines:
                    if line.startswith("description:"):
                        description = line.split(":", 1)[1].strip()
                        break

                self._skills[name] = Skill(
                    name=name,
                    description=description or f"Skill: {name}",
                    instructions=content,
                    path=str(skill_file),
                    category=skill_dir.parent.name if skill_dir.parent != self.skills_dir else "general",
                )
            except Exception as e:
                logger.warning(f"Failed to load skill '{skill_dir.name}': {e}")

        logger.info(f"Discovered {len(self._skills)} skills")

    def get(self, name: str) -> Skill | None:
        return self._skills.get(name)

    def list(self, category: str | None = None) -> list[Skill]:
        if category:
            return [s for s in self._skills.values() if s.category == category]
        return list(self._skills.values())

    def get_instructions_block(self, skill_names: list[str] | None = None) -> str:
        skills = self.list()
        if skill_names:
            skills = [s for s in skills if s.name in skill_names]
        if not skills:
            return ""
        parts = []
        for s in skills:
            parts.append(f"### {s.name}\n{s.description}\n")
        return "## Loaded Skills\n" + "\n".join(parts)

    def count(self) -> int:
        return len(self._skills)


global_skill_manager = SkillManager()
