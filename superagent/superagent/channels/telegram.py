"""Telegram channel adapter — ported from openclaw/hermes Telegram platforms."""

from __future__ import annotations

import asyncio
import logging
import os

from .base import ChannelAdapter, IncomingMessage, OutgoingMessage

logger = logging.getLogger(__name__)


class TelegramChannel(ChannelAdapter):
    def __init__(self, token: str | None = None):
        super().__init__()
        self.name = "telegram"
        self.token = token or os.getenv("TELEGRAM_BOT_TOKEN", "")
        self._updater = None
        self._last_update_id = 0

    async def start(self):
        if not self.token:
            logger.warning("Telegram: no token configured")
            return
        logger.info("Telegram: listening...")
        self._running = True

    async def stop(self):
        self._running = False
        logger.info("Telegram: stopped")

    async def _poll_updates(self):
        import httpx
        base = f"https://api.telegram.org/bot{self.token}"
        async with httpx.AsyncClient() as client:
            while self._running:
                try:
                    resp = await client.get(f"{base}/getUpdates", params={
                        "offset": self._last_update_id + 1,
                        "timeout": 30,
                    })
                    data = resp.json()
                    if not data.get("ok"):
                        continue
                    for update in data.get("result", []):
                        self._last_update_id = max(self._last_update_id, update.get("update_id", 0))
                        msg = update.get("message")
                        if not msg:
                            continue
                        text = msg.get("text", "")
                        chat_id = str(msg["chat"]["id"])
                        incoming = IncomingMessage(
                            text=text,
                            sender_id=chat_id,
                            sender_name=msg["chat"].get("first_name", "") or msg["chat"].get("username", ""),
                            channel_name="telegram",
                            raw=update,
                        )
                        await self._handle_message(incoming)
                except Exception as e:
                    logger.warning(f"Telegram poll error: {e}")
                    await asyncio.sleep(5)

    async def send(self, recipient_id: str, message: OutgoingMessage):
        import httpx
        base = f"https://api.telegram.org/bot{self.token}"
        async with httpx.AsyncClient() as client:
            await client.post(f"{base}/sendMessage", json={
                "chat_id": recipient_id,
                "text": message.text,
                "parse_mode": "HTML",
            })
