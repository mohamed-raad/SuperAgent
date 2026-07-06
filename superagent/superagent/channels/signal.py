"""Signal channel adapter — ported from openclaw Signal extension."""

from __future__ import annotations

import json
import logging
import os

from .base import ChannelAdapter, IncomingMessage, OutgoingMessage

logger = logging.getLogger(__name__)


class SignalChannel(ChannelAdapter):
    def __init__(self, signal_cli_path: str | None = None, phone_number: str | None = None):
        super().__init__()
        self.name = "signal"
        self.signal_cli = signal_cli_path or os.getenv("SIGNAL_CLI_PATH", "signal-cli")
        self.phone_number = phone_number or os.getenv("SIGNAL_PHONE_NUMBER", "")
        self._webhook_port = int(os.getenv("SIGNAL_WEBHOOK_PORT", "0"))

    async def start(self):
        if not self.phone_number:
            logger.warning("Signal: no phone number configured")
            return
        if not os.getenv("SIGNAL_DBUS") and self.signal_cli == "signal-cli":
            logger.warning("Signal: dbus not configured, using CLI mode")
        self._running = True
        logger.info(f"Signal channel ready (number: {self.phone_number})")

    async def stop(self):
        self._running = False
        logger.info("Signal: stopped")

    async def _run_cli_receive(self):
        import asyncio
        while self._running:
            try:
                proc = await asyncio.create_subprocess_exec(
                    self.signal_cli, "-u", self.phone_number, "receive",
                    stdout=asyncio.subprocess.PIPE,
                    stderr=asyncio.subprocess.PIPE,
                )
                stdout, _ = await asyncio.wait_for(proc.communicate(), timeout=30)
                for line in stdout.decode("utf-8", errors="replace").strip().split("\n"):
                    if not line.strip():
                        continue
                    try:
                        data = json.loads(line)
                    except json.JSONDecodeError:
                        continue
                    envelope = data.get("envelope", data)
                    sync = envelope.get("syncMessage", {})
                    sent = sync.get("sentMessage", {})
                    msg_body = sent.get("message", envelope.get("dataMessage", {}).get("message", ""))
                    source = sent.get("destination", envelope.get("source", ""))
                    if msg_body and source:
                        incoming = IncomingMessage(
                            text=msg_body,
                            sender_id=source,
                            channel_name="signal",
                            raw=envelope,
                        )
                        await self._handle_message(incoming)
            except asyncio.TimeoutError:
                pass
            except Exception as e:
                logger.warning(f"Signal receive error: {e}")

    async def send(self, recipient_id: str, message: OutgoingMessage):
        try:
            import asyncio
            proc = await asyncio.create_subprocess_exec(
                self.signal_cli, "-u", self.phone_number, "send",
                "-m", message.text, recipient_id,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
            )
            await proc.communicate()
        except Exception as e:
            logger.warning(f"Signal send error: {e}")

    @property
    def is_configured(self) -> bool:
        return bool(self.phone_number)

    @property
    def use_dbus(self) -> bool:
        return bool(os.getenv("SIGNAL_DBUS"))
