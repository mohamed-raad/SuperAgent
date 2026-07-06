"""Slack channel adapter — ported from openclaw Slack extension."""

from __future__ import annotations

import logging
import os

from .base import ChannelAdapter, IncomingMessage, OutgoingMessage

logger = logging.getLogger(__name__)


class SlackChannel(ChannelAdapter):
    def __init__(self, bot_token: str | None = None, signing_secret: str | None = None):
        super().__init__()
        self.name = "slack"
        self.bot_token = bot_token or os.getenv("SLACK_BOT_TOKEN", "")
        self.signing_secret = signing_secret or os.getenv("SLACK_SIGNING_SECRET", "")
        self._app = None

    async def start(self):
        if not self.bot_token:
            logger.warning("Slack: no bot token configured")
            return
        try:
            from slack_sdk import WebClient
            from slack_sdk.socket_mode import SocketModeClient
            from slack_sdk.socket_mode.request import SocketModeRequest
        except ImportError:
            logger.warning("Slack: slack-sdk not installed")
            return

        client = WebClient(token=self.bot_token)

        if os.getenv("SLACK_APP_TOKEN"):
            socket_client = SocketModeClient(
                app_token=os.getenv("SLACK_APP_TOKEN", ""),
                web_client=client,
            )

            async def handle_events(req: SocketModeRequest):
                if req.type == "events_api":
                    payload = req.payload
                    event = payload.get("event", {})
                    if event.get("type") == "message" and "subtype" not in event:
                        incoming = IncomingMessage(
                            text=event.get("text", ""),
                            sender_id=event.get("user", event.get("channel", "")),
                            sender_name=event.get("user", ""),
                            channel_name="slack",
                            raw=payload,
                        )
                        await self._handle_message(incoming)

            socket_client.socket_mode_request_listeners.append(handle_events)
            import asyncio
            asyncio.create_task(self._run_socket(socket_client))

        self._running = True
        logger.info("Slack channel ready")

    async def _run_socket(self, client):
        try:
            await client.connect()
        except Exception as e:
            logger.warning(f"Slack socket error: {e}")

    async def stop(self):
        self._running = False
        logger.info("Slack: stopped")

    async def send(self, recipient_id: str, message: OutgoingMessage):
        try:
            from slack_sdk import WebClient
            client = WebClient(token=self.bot_token)
            channel = recipient_id
            if recipient_id.startswith("U") or recipient_id.startswith("W"):
                resp = client.conversations_open(users=[recipient_id])
                channel = resp["channel"]["id"]
            client.chat_postMessage(channel=channel, text=message.text)
        except Exception as e:
            logger.warning(f"Slack send error: {e}")

    @property
    def is_configured(self) -> bool:
        return bool(self.bot_token)
