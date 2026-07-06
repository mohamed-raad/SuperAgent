"""Chat completions route — OpenAI-compatible SSE streaming, proxied through AGK."""

from __future__ import annotations

import json
import logging
from typing import Any

from fastapi import APIRouter
from pydantic import BaseModel
from starlette.responses import StreamingResponse

from superagent.agk_bridge.client import global_agk

logger = logging.getLogger(__name__)
router = APIRouter()


class ChatMessage(BaseModel):
    role: str
    content: str | list[dict[str, Any]] | None = None


class ChatRequest(BaseModel):
    model: str = "superagent"
    messages: list[ChatMessage]
    stream: bool = True
    session_id: str | None = None
    reasoning_effort: str | None = None


async def _stream_from_agk(messages: list[dict], model: str):
    """Stream chat completions from AGK as SSE."""
    import httpx
    payload = {"model": model, "messages": messages, "stream": True}
    async with httpx.AsyncClient(timeout=120) as client:
        async with client.stream("POST", f"{global_agk.base_url}/v1/chat/completions", json=payload) as resp:
            if resp.status_code != 200:
                error_body = await resp.aread()
                yield f"data: {json.dumps({'error': {'message': error_body.decode()[:500]}})}\n\n"
                yield "data: [DONE]\n\n"
                return
            async for line in resp.aiter_lines():
                if line.startswith("data: "):
                    yield line + "\n"
                elif line.startswith("event: "):
                    yield line + "\n"
                elif line.strip():
                    pass


def _build_messages(request: ChatRequest) -> list[dict]:
    messages = []
    for m in request.messages:
        if isinstance(m.content, str):
            messages.append({"role": m.role, "content": m.content})
        elif isinstance(m.content, list):
            parts = []
            for part in m.content:
                if isinstance(part, dict):
                    parts.append(part)
            messages.append({"role": m.role, "content": parts})
    return messages


@router.post("/v1/chat/completions")
async def chat_completions(request: ChatRequest):
    """OpenAI-compatible chat completions endpoint with SSE streaming."""
    messages = _build_messages(request)
    model = request.model or "superagent"

    if request.stream:
        return StreamingResponse(
            _stream_from_agk(messages, model),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "Connection": "keep-alive",
                "X-Accel-Buffering": "no",
            },
        )

    result = await global_agk.submit_chat(messages, model=model, stream=False)
    return result
