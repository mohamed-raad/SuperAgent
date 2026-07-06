"""LLM provider abstraction layer — talks to AGK (primary) or falls back to direct providers."""

from __future__ import annotations

import json
import os
from dataclasses import dataclass, field
from typing import AsyncIterator


@dataclass
class ChatMessage:
    role: str  # system, user, assistant, tool
    content: str = ""
    tool_calls: list | None = None
    tool_call_id: str | None = None
    name: str | None = None


@dataclass
class ChatChoice:
    index: int = 0
    message: ChatMessage | None = None
    finish_reason: str = "stop"


@dataclass
class Usage:
    prompt_tokens: int = 0
    completion_tokens: int = 0
    total_tokens: int = 0


@dataclass
class ChatResponse:
    id: str = ""
    model: str = ""
    choices: list[ChatChoice] = field(default_factory=list)
    usage: Usage = field(default_factory=Usage)
    provider: str = ""


@dataclass
class StreamChunk:
    id: str = ""
    model: str = ""
    choices: list = field(default_factory=list)


class AGKClient:
    """HTTP client for AGK's OpenAI-compatible API when AGK is running."""

    def __init__(self, base_url: str | None = None):
        self.base_url = (base_url or os.getenv("AGK_BASE_URL", "http://localhost:8080")).rstrip("/")

    async def chat(self, messages: list[ChatMessage], model: str = "AGK", stream: bool = False, **kwargs) -> ChatResponse | AsyncIterator[StreamChunk]:
        import httpx
        payload = {
            "model": model,
            "messages": [{"role": m.role, "content": m.content} for m in messages],
            "stream": stream,
            **kwargs,
        }
        async with httpx.AsyncClient(timeout=120) as client:
            resp = await client.post(f"{self.base_url}/v1/chat/completions", json=payload)
            resp.raise_for_status()
            data = resp.json()
            choice = data["choices"][0]
            return ChatResponse(
                id=data["id"],
                model=data.get("model", model),
                choices=[ChatChoice(
                    index=choice["index"],
                    message=ChatMessage(
                        role=choice["message"]["role"],
                        content=choice["message"].get("content", ""),
                    ) if "message" in choice else None,
                    finish_reason=choice.get("finish_reason", "stop"),
                )],
                usage=Usage(**data.get("usage", {})),
                provider="agk",
            )

    async def list_models(self) -> list[dict]:
        import httpx
        async with httpx.AsyncClient(timeout=10) as client:
            resp = await client.get(f"{self.base_url}/v1/models")
            resp.raise_for_status()
            return resp.json().get("data", [])

    async def health(self) -> dict:
        import httpx
        async with httpx.AsyncClient(timeout=5) as client:
            resp = await client.get(f"{self.base_url}/health")
            return {"ok": resp.status_code == 200, "status": resp.status_code}

    async def health_providers(self) -> dict:
        import httpx
        async with httpx.AsyncClient(timeout=5) as client:
            resp = await client.get(f"{self.base_url}/health/providers")
            resp.raise_for_status()
            return resp.json()

    async def datasets(self) -> dict:
        import httpx
        async with httpx.AsyncClient(timeout=5) as client:
            resp = await client.get(f"{self.base_url}/datasets")
            resp.raise_for_status()
            return resp.json()

    async def dataset_rankings(self) -> list[dict]:
        import httpx
        async with httpx.AsyncClient(timeout=5) as client:
            resp = await client.get(f"{self.base_url}/datasets/rankings")
            resp.raise_for_status()
            return resp.json()


class DirectProvider:
    """Fallback when AGK is not available — calls a single provider directly."""

    def __init__(self, base_url: str | None = None, api_key: str | None = None, model: str = "gpt-4o"):
        self.base_url = (base_url or os.getenv("LLM_BASE_URL", "https://api.openai.com/v1")).rstrip("/")
        self.api_key = api_key or os.getenv("LLM_API_KEY", "")
        self.model = os.getenv("LLM_MODEL", model)

    async def chat(self, messages: list[ChatMessage], stream: bool = False, **kwargs) -> ChatResponse:
        import httpx
        payload = {
            "model": self.model,
            "messages": [{"role": m.role, "content": m.content} for m in messages],
            **kwargs,
        }
        headers = {"Content-Type": "application/json"}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        async with httpx.AsyncClient(timeout=120) as client:
            resp = await client.post(f"{self.base_url}/chat/completions", json=payload, headers=headers)
            resp.raise_for_status()
            data = resp.json()
            choice = data["choices"][0]
            return ChatResponse(
                id=data["id"],
                model=data.get("model", self.model),
                choices=[ChatChoice(
                    index=choice["index"],
                    message=ChatMessage(
                        role=choice["message"]["role"],
                        content=choice["message"].get("content", ""),
                    ) if "message" in choice else None,
                    finish_reason=choice.get("finish_reason", "stop"),
                )],
                usage=Usage(**data.get("usage", {})),
                provider="direct",
            )


class ProviderRouter:
    """Routes requests to AGK if available, falls back to direct provider."""

    def __init__(self):
        self.agk = AGKClient()
        self.direct = DirectProvider()
        self._agk_healthy: bool | None = None

    async def check_agk_health(self) -> bool:
        try:
            health = await self.agk.health()
            self._agk_healthy = health["ok"]
        except Exception:
            self._agk_healthy = False
        return self._agk_healthy

    async def chat(self, messages: list[ChatMessage], stream: bool = False, **kwargs) -> ChatResponse:
        if self._agk_healthy or await self.check_agk_health():
            return await self.agk.chat(messages, stream=stream, **kwargs)
        return await self.direct.chat(messages, stream=stream, **kwargs)

    async def list_models(self) -> list[dict]:
        if await self.check_agk_health():
            return await self.agk.list_models()
        return [{"id": self.direct.model, "provider": "direct"}]


global_router = ProviderRouter()
