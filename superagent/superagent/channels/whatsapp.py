"""WhatsApp channel adapter — ported from openclaw WhatsApp extension."""

from __future__ import annotations

import logging
import os

from .base import ChannelAdapter, IncomingMessage, OutgoingMessage

logger = logging.getLogger(__name__)


class WhatsAppChannel(ChannelAdapter):
    def __init__(self, account_sid: str | None = None, auth_token: str | None = None, from_number: str | None = None):
        super().__init__()
        self.name = "whatsapp"
        self.account_sid = account_sid or os.getenv("TWILIO_ACCOUNT_SID", "")
        self.auth_token = auth_token or os.getenv("TWILIO_AUTH_TOKEN", "")
        self.from_number = from_number or os.getenv("WHATSAPP_FROM_NUMBER", "")
        self._webhook_path = os.getenv("WHATSAPP_WEBHOOK_PATH", "/webhook/whatsapp")

    async def start(self):
        if not all([self.account_sid, self.auth_token, self.from_number]):
            logger.warning("WhatsApp: missing Twilio credentials")
            return
        self._running = True
        logger.info("WhatsApp channel ready (webhook-based)")

    async def stop(self):
        self._running = False
        logger.info("WhatsApp: stopped")

    async def send(self, recipient_id: str, message: OutgoingMessage):
        try:
            from twilio.rest import Client
            client = Client(self.account_sid, self.auth_token)
            to_number = f"whatsapp:{recipient_id}" if not recipient_id.startswith("whatsapp:") else recipient_id
            client.messages.create(
                body=message.text,
                from_=f"whatsapp:{self.from_number}",
                to=to_number,
            )
        except Exception as e:
            logger.warning(f"WhatsApp send error: {e}")

    def parse_webhook(self, form_data: dict) -> IncomingMessage | None:
        body = form_data.get("Body", "")
        wa_id = form_data.get("WaId", form_data.get("From", ""))
        if wa_id.startswith("whatsapp:"):
            wa_id = wa_id[9:]
        if not body or not wa_id:
            return None
        return IncomingMessage(
            text=body,
            sender_id=wa_id,
            channel_name="whatsapp",
            raw=form_data,
        )

    @property
    def is_configured(self) -> bool:
        return bool(self.account_sid and self.auth_token and self.from_number)
