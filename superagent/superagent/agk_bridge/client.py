"""AGK HTTP client — manages model discovery, health checks, and execution routing to AGK."""

from __future__ import annotations

import asyncio
import json
import logging
import os
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

logger = logging.getLogger(__name__)


@dataclass
class ModelInfo:
    id: str
    provider: str = ""
    capabilities: list[str] = field(default_factory=list)
    priority: int = 100
    domain: str = "general"


@dataclass
class RoutingRule:
    domain: str
    primary_model: str = ""
    parallel_model: str = ""
    fallback_model: str = ""
    priority: int = 50


class AGKBridge:
    """Full-featured client for the AGK server."""

    def __init__(self, base_url: str | None = None):
        self.base_url = (base_url or os.getenv("AGK_BASE_URL", "http://localhost:8080")).rstrip("/")
        self._models: list[ModelInfo] = []
        self._routing_rules: list[RoutingRule] = []
        self._healthy: bool | None = None
        self._last_check: float = 0

    async def _request(self, method: str, path: str, **kwargs) -> dict | list:
        import httpx
        url = f"{self.base_url}{path}"
        async with httpx.AsyncClient(timeout=kwargs.pop("timeout", 30)) as client:
            resp = await getattr(client, method.lower())(url, **kwargs)
            resp.raise_for_status()
            return resp.json()

    async def health(self) -> dict:
        try:
            result = await self._request("GET", "/health")
            self._healthy = True
            return {"ok": True, "data": result}
        except Exception as e:
            self._healthy = False
            return {"ok": False, "error": str(e)}

    async def health_providers(self) -> list[dict]:
        try:
            result = await self._request("GET", "/health/providers")
            return result if isinstance(result, list) else result.get("providers", [])
        except Exception as e:
            logger.warning(f"Failed to get provider health: {e}")
            return []

    async def fetch_models(self) -> list[ModelInfo]:
        try:
            result = await self._request("GET", "/v1/models")
            raw = result.get("data", result) if isinstance(result, dict) else result
            models = []
            for m in raw:
                if isinstance(m, dict):
                    models.append(ModelInfo(
                        id=m.get("id", "unknown"),
                        provider=m.get("provider", m.get("owned_by", "")),
                        capabilities=m.get("capabilities", []),
                    ))
            self._models = models
            return models
        except Exception as e:
            logger.warning(f"Failed to fetch models: {e}")
            return self._models

    async def submit_chat(self, messages: list[dict], model: str = "AGK", **kwargs) -> dict:
        payload = {"model": model, "messages": messages, **kwargs}
        return await self._request("POST", "/v1/chat/completions", json=payload)

    async def get_datasets(self) -> dict:
        return await self._request("GET", "/datasets")

    async def get_rankings(self) -> list[dict]:
        result = await self._request("GET", "/datasets/rankings")
        return result if isinstance(result, list) else []

    async def export_datasets(self) -> str:
        result = await self._request("GET", "/datasets/export")
        if isinstance(result, dict):
            return json.dumps(result, indent=2)
        return str(result)

    @property
    def is_healthy(self) -> bool:
        return bool(self._healthy)

    @property
    def models(self) -> list[ModelInfo]:
        return self._models

    def get_models_by_provider(self) -> dict[str, list[ModelInfo]]:
        grouped: dict[str, list[ModelInfo]] = {}
        for m in self._models:
            provider = m.provider or "unknown"
            if provider not in grouped:
                grouped[provider] = []
            grouped[provider].append(m)
        return grouped

    def get_models_by_domain(self) -> dict[str, list[ModelInfo]]:
        grouped: dict[str, list[ModelInfo]] = {}
        for m in self._models:
            domain = m.domain or "general"
            if domain not in grouped:
                grouped[domain] = []
            grouped[domain].append(m)
        return grouped


global_agk = AGKBridge()
