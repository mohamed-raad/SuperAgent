"""NVIDIA NIM provider — image generation, OCR, TTS, and heavy reasoning via NIM."""

from __future__ import annotations

import json
import logging
import os
from dataclasses import dataclass
from typing import Any

logger = logging.getLogger(__name__)


@dataclass
class NIMResult:
    success: bool
    data: Any = None
    error: str = ""
    content_type: str = "text"


class NIMClient:
    def __init__(self, base_url: str | None = None, api_key: str | None = None):
        self.base_url = (base_url or os.getenv("NIM_BASE_URL", "https://ai.api.nvidia.com/v1")).rstrip("/")
        self.api_key = api_key or os.getenv("NVIDIA_API_KEY", "")
        self._headers = {"Authorization": f"Bearer {self.api_key}"}

    async def _post(self, path: str, payload: dict, timeout: int = 120) -> dict:
        import httpx
        async with httpx.AsyncClient(timeout=timeout) as client:
            resp = await client.post(f"{self.base_url}{path}", json=payload, headers=self._headers)
            resp.raise_for_status()
            return resp.json()

    async def _get(self, path: str, timeout: int = 30) -> dict:
        import httpx
        async with httpx.AsyncClient(timeout=timeout) as client:
            resp = await client.get(f"{self.base_url}{path}", headers=self._headers)
            resp.raise_for_status()
            return resp.json()

    async def image_gen(self, prompt: str, width: int = 1024, height: int = 1024, model: str = "sdxl") -> NIMResult:
        try:
            result = await self._post(f"/{model}/imagegen", {
                "prompt": prompt,
                "width": width,
                "height": height,
            })
            return NIMResult(success=True, data=result, content_type="image")
        except Exception as e:
            return NIMResult(success=False, error=str(e))

    async def ocr(self, image_url: str, model: str = "ocr") -> NIMResult:
        try:
            result = await self._post(f"/{model}/ocr", {
                "image": {"url": image_url},
            })
            return NIMResult(success=True, data=result, content_type="text")
        except Exception as e:
            return NIMResult(success=False, error=str(e))

    async def tts(self, text: str, voice: str = "default", model: str = "tts") -> NIMResult:
        try:
            result = await self._post(f"/{model}/tts", {
                "text": text,
                "voice": voice,
            })
            return NIMResult(success=True, data=result, content_type="audio")
        except Exception as e:
            return NIMResult(success=False, error=str(e))

    async def video_gen(self, prompt: str, model: str = "cogvideo") -> NIMResult:
        try:
            result = await self._post(f"/{model}/video", {
                "prompt": prompt,
            })
            return NIMResult(success=True, data=result, content_type="video")
        except Exception as e:
            return NIMResult(success=False, error=str(e))

    async def chat(self, messages: list[dict], model: str = "nim-llm", **kwargs) -> NIMResult:
        try:
            result = await self._post("/chat/completions", {
                "model": model,
                "messages": messages,
                **kwargs,
            })
            return NIMResult(success=True, data=result, content_type="text")
        except Exception as e:
            return NIMResult(success=False, error=str(e))

    @property
    def is_configured(self) -> bool:
        return bool(self.api_key)


global_nim = NIMClient()
