"""Skill learner — self-evolving skill creation from conversation patterns (hermes-agent /learn + Curator).

The learner monitors agent interactions, detects recurring patterns (tool usage,
question formats, task types), and generates skill templates. Skills are stored
as SKILL.md files in the skills directory and injected into future prompts.
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import re
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from superagent.core.event_bus import global_bus

logger = logging.getLogger(__name__)


@dataclass
class InteractionRecord:
    user_message: str
    agent_response: str
    tools_used: list[str]
    model: str
    timestamp: float = field(default_factory=time.time)
    success: bool = True
    category: str = "general"
    tags: list[str] = field(default_factory=list)


@dataclass
class SkillTemplate:
    name: str
    description: str
    instructions: str
    category: str = "general"
    trigger_pattern: str = ""
    tags: list[str] = field(default_factory=list)
    confidence: float = 0.0


PATTERN_TO_CATEGORY: list[tuple[re.Pattern, str]] = [
    (re.compile(r"\b(code|function|script|program|implement)\b", re.I), "coding"),
    (re.compile(r"\b(email|send|inbox|message)\b", re.I), "communication"),
    (re.compile(r"\b(search|find|lookup|research)\b", re.I), "research"),
    (re.compile(r"\b(write|compose|draft|document)\b", re.I), "writing"),
    (re.compile(r"\b(analyze|analyze|compare|evaluate)\b", re.I), "analysis"),
    (re.compile(r"\b(schedule|calendar|meeting|appointment)\b", re.I), "scheduling"),
    (re.compile(r"\b(translate|language)\b", re.I), "translation"),
    (re.compile(r"\b(summarize|summary|tl;dr)\b", re.I), "summarization"),
]


def categorize_message(text: str) -> str:
    for pattern, category in PATTERN_TO_CATEGORY:
        if pattern.search(text):
            return category
    return "general"


def extract_tags(text: str) -> list[str]:
    words = set(re.findall(r"\b[a-z]{4,}\b", text.lower()))
    stopwords = {"this", "that", "with", "from", "have", "been", "what",
                 "when", "where", "which", "their", "there", "about", "would",
                 "could", "should"}
    return sorted(words - stopwords)[:5]


class InteractionStore:
    def __init__(self, store_dir: str | Path | None = None):
        root = store_dir or Path(__file__).resolve().parent.parent / "data"
        self._dir = Path(root) / "interactions"
        self._dir.mkdir(parents=True, exist_ok=True)
        self._records: list[InteractionRecord] = []
        self._load()

    def _load(self):
        store_file = self._dir / "interactions.jsonl"
        if store_file.exists():
            try:
                with open(store_file) as f:
                    for line in f:
                        data = json.loads(line)
                        self._records.append(InteractionRecord(**data))
            except Exception as e:
                logger.warning(f"Failed to load interactions: {e}")

    def _save(self, record: InteractionRecord):
        store_file = self._dir / "interactions.jsonl"
        try:
            with open(store_file, "a") as f:
                f.write(json.dumps({
                    "user_message": record.user_message,
                    "agent_response": record.agent_response,
                    "tools_used": record.tools_used,
                    "model": record.model,
                    "timestamp": record.timestamp,
                    "success": record.success,
                    "category": record.category,
                    "tags": record.tags,
                }) + "\n")
        except Exception as e:
            logger.warning(f"Failed to save interaction: {e}")

    def add(self, record: InteractionRecord):
        self._records.append(record)
        if len(self._records) > 1000:
            self._records = self._records[-500:]
        self._save(record)

    def recent(self, limit: int = 20) -> list[InteractionRecord]:
        return self._records[-limit:]

    def by_category(self, category: str) -> list[InteractionRecord]:
        return [r for r in self._records if r.category == category]

    def by_tool(self, tool_name: str) -> list[InteractionRecord]:
        return [r for r in self._records if tool_name in r.tools_used]

    def count(self) -> int:
        return len(self._records)


class SkillCurator:
    def __init__(self, skills_dir: str | Path | None = None, store_dir: str | Path | None = None):
        if skills_dir is None:
            skills_dir = Path(__file__).resolve().parent.parent / "skills" / "learned"
        self._skills_dir = Path(skills_dir)
        self._skills_dir.mkdir(parents=True, exist_ok=True)
        if store_dir is None:
            store_dir = self._skills_dir.parent.parent / "data"
        self._store = InteractionStore(store_dir=store_dir)
        self._min_observations = 3
        self._min_confidence = 0.4

    def record_interaction(self, user_msg: str, agent_response: str,
                           tools_used: list[str] | None = None,
                           model: str = "", success: bool = True):
        record = InteractionRecord(
            user_message=user_msg[:500],
            agent_response=agent_response[:500],
            tools_used=tools_used or [],
            model=model,
            category=categorize_message(user_msg),
            tags=extract_tags(user_msg),
            success=success,
        )
        self._store.add(record)
        candidates = self._detect_skill_candidates()
        for candidate in candidates:
            self._curate_skill(candidate)

    def _detect_skill_candidates(self) -> list[SkillTemplate]:
        candidates: list[SkillTemplate] = []
        categories_seen: dict[str, list[InteractionRecord]] = {}
        for record in self._store.recent(50):
            cat = record.category
            if cat not in categories_seen:
                categories_seen[cat] = []
            categories_seen[cat].append(record)

        for category, records in categories_seen.items():
            if len(records) < self._min_observations:
                continue
            common_tags = self._find_common_tags(records)
            confidence = min(0.95, len(records) / 20)
            if confidence < self._min_confidence:
                continue
            template = self._generate_skill_template(category, records, common_tags, confidence)
            if template:
                candidates.append(template)
        return candidates

    def _find_common_tags(self, records: list[InteractionRecord]) -> list[str]:
        tag_counts: dict[str, int] = {}
        for r in records:
            for t in r.tags:
                tag_counts[t] = tag_counts.get(t, 0) + 1
        threshold = max(2, len(records) // 3)
        return sorted(t for t, c in tag_counts.items() if c >= threshold)[:5]

    def _generate_skill_template(self, category: str, records: list[InteractionRecord],
                                  tags: list[str], confidence: float) -> SkillTemplate | None:
        examples = "\n".join(
            f"- {r.user_message[:200]}" for r in records[-3:]
        )
        tools_used = set()
        for r in records:
            tools_used.update(r.tools_used)
        tool_list = ", ".join(sorted(tools_used)) if tools_used else "chat, reasoning"

        instructions = (
            f"## {category.title()} Skill\n\n"
            f"When the user asks about {category}, follow this approach:\n\n"
            f"1. Identify the specific {category} request\n"
            f"2. Use available tools: {tool_list}\n"
            f"3. Structure responses clearly\n\n"
            f"### Example patterns\n{examples}\n"
        )

        name = f"{category}-helper"
        description = f"Assist with {category} tasks using learned patterns."
        trigger = f"\\b({'|'.join(tags[:3])})\\b" if tags else ""

        return SkillTemplate(
            name=name,
            description=description,
            instructions=instructions,
            category=category,
            trigger_pattern=trigger,
            tags=tags,
            confidence=confidence,
        )

    def _curate_skill(self, template: SkillTemplate):
        existing = self._load_skill(template.name)
        if existing and existing.confidence >= template.confidence:
            return
        if existing and existing.confidence >= template.confidence * 0.8:
            merged = self._merge_skills(existing, template)
            self._save_skill(merged)
            logger.info(f"Updated skill '{template.name}' (confidence {template.confidence:.2f})")
            return
        self._save_skill(template)
        logger.info(f"Created skill '{template.name}' (confidence {template.confidence:.2f})")
        try:
            loop = asyncio.get_event_loop()
            if loop.is_running():
                loop.create_task(global_bus.emit("skill.created", {
                    "name": template.name,
                    "category": template.category,
                    "confidence": template.confidence,
                }))
            else:
                asyncio.run(global_bus.emit("skill.created", {
                    "name": template.name,
                    "category": template.category,
                    "confidence": template.confidence,
                }))
        except RuntimeError:
            pass

    def _load_skill(self, name: str) -> SkillTemplate | None:
        skill_file = self._skills_dir / name / "SKILL.md"
        if not skill_file.exists():
            return None
        try:
            content = skill_file.read_text(encoding="utf-8")
            desc = ""
            for line in content.split("\n"):
                if line.startswith("description:"):
                    desc = line.split(":", 1)[1].strip()
                    break
            return SkillTemplate(
                name=name,
                description=desc or name,
                instructions=content,
            )
        except Exception:
            return None

    def _merge_skills(self, existing: SkillTemplate, new: SkillTemplate) -> SkillTemplate:
        merged_instructions = (
            existing.instructions + "\n\n### Additional patterns\n" +
            "\n".join(new.instructions.split("\n")[-5:])
        )
        return SkillTemplate(
            name=existing.name,
            description=existing.description,
            instructions=merged_instructions,
            category=existing.category or new.category,
            tags=list(set(existing.tags + new.tags)),
            confidence=max(existing.confidence, new.confidence),
        )

    def _save_skill(self, template: SkillTemplate):
        skill_dir = self._skills_dir / template.name
        skill_dir.mkdir(parents=True, exist_ok=True)
        skill_path = skill_dir / "SKILL.md"
        header = (
            f"description: {template.description}\n"
            f"category: {template.category}\n"
            f"tags: {', '.join(template.tags)}\n"
            f"confidence: {template.confidence:.2f}\n"
            f"trigger: {template.trigger_pattern}\n"
            f"---\n\n"
        )
        skill_path.write_text(header + template.instructions, encoding="utf-8")

    def list_skills(self) -> list[dict]:
        skills = []
        for skill_dir in self._skills_dir.iterdir():
            if not skill_dir.is_dir():
                continue
            skill_file = skill_dir / "SKILL.md"
            if not skill_file.exists():
                continue
            try:
                content = skill_file.read_text(encoding="utf-8")
                skills.append({
                    "name": skill_dir.name,
                    "path": str(skill_file),
                    "size": len(content),
                })
            except Exception:
                continue
        return skills

    def get_instructions_block(self) -> str:
        skills = self.list_skills()
        if not skills:
            return ""
        parts = []
        for s in skills:
            try:
                content = Path(s["path"]).read_text(encoding="utf-8")
                parts.append(f"### {s['name']}\n{content[:300]}")
            except Exception:
                continue
        return "## Learned Skills\n" + "\n\n".join(parts)


global_curator = SkillCurator(
    store_dir=Path(__file__).resolve().parent.parent / "data"
)
