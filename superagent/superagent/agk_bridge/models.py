"""Data models for AGK model management, priority, assignments, and domain routing."""

from __future__ import annotations

import json
import os
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Any


@dataclass
class ModelAssignment:
    domain: str
    primary: str = ""
    parallel: str = ""
    fallback: str = ""
    strategy: str = "single"


DEFAULT_DOMAIN_ASSIGNMENTS = [
    ModelAssignment(domain="coding", strategy="single"),
    ModelAssignment(domain="reasoning", strategy="tree_of_thought"),
    ModelAssignment(domain="research", strategy="parallel"),
    ModelAssignment(domain="writing", strategy="single"),
    ModelAssignment(domain="productivity", strategy="planner_workers"),
    ModelAssignment(domain="agent_tool_calling", strategy="planner_workers"),
    ModelAssignment(domain="architecture_planning", strategy="debate"),
]


class ModelConfigStore:
    """Persists model configuration (priority, assignments, domain rules) as JSON."""

    def __init__(self, config_path: str | Path | None = None):
        self.config_path = Path(config_path) if config_path else Path.home() / ".superagent" / "model_config.json"
        self.config_path.parent.mkdir(parents=True, exist_ok=True)
        self._data: dict = self._load()

    def _load(self) -> dict:
        if self.config_path.exists():
            try:
                return json.loads(self.config_path.read_text(encoding="utf-8"))
            except Exception:
                pass
        return {"assignments": [], "models": [], "tags": {}}

    def _save(self):
        self.config_path.write_text(json.dumps(self._data, indent=2), encoding="utf-8")

    def get_assignments(self) -> list[dict]:
        return self._data.get("assignments", [])

    def set_assignments(self, assignments: list[dict]):
        self._data["assignments"] = assignments
        self._save()

    def update_assignment(self, domain: str, **kwargs):
        for a in self._data["assignments"]:
            if a.get("domain") == domain:
                a.update(kwargs)
                self._save()
                return
        entry = {"domain": domain, **kwargs}
        self._data["assignments"].append(entry)
        self._save()

    def get_models(self) -> list[dict]:
        return self._data.get("models", [])

    def set_models(self, models: list[dict]):
        self._data["models"] = models
        self._save()

    def update_model_priority(self, model_id: str, priority: int):
        for m in self._data["models"]:
            if m.get("id") == model_id:
                m["priority"] = priority
                self._save()
                return
        self._data["models"].append({"id": model_id, "priority": priority})
        self._save()

    def get_tags(self) -> dict:
        return self._data.get("tags", {})

    def set_tag(self, model_id: str, tag: str):
        tags = self._data.setdefault("tags", {})
        tags[model_id] = tag
        self._save()

    def delete_tag(self, model_id: str):
        self._data.get("tags", {}).pop(model_id, None)
        self._save()


global_model_config = ModelConfigStore()
