"""CLI channel — local terminal interface for the agent."""

from __future__ import annotations

import asyncio
import logging
from .base import ChannelAdapter, IncomingMessage, OutgoingMessage

logger = logging.getLogger(__name__)


class CLIChannel(ChannelAdapter):
    def __init__(self):
        super().__init__()
        self.name = "cli"

    async def start(self):
        self._running = True
        logger.info("CLI channel ready")

    async def stop(self):
        self._running = False

    async def send(self, recipient_id: str, message: OutgoingMessage):
        print(f"\n{message.text}")
        if message.attachments:
            for att in message.attachments:
                print(f"[Attachment: {att.get('name', 'file')}]")

    async def interactive_loop(self):
        print("Teletype interactive mode. /exit to quit.")
        while self._running:
            try:
                line = await asyncio.get_event_loop().run_in_executor(None, lambda: input("> ").strip())
            except (EOFError, KeyboardInterrupt):
                print()
                break
            if not line:
                continue
            if line.startswith("/"):
                cmd = line[1:].lower()
                if cmd in ("exit", "quit"):
                    break
                if cmd == "help":
                    print("Commands: /exit, /quit, /help")
                    continue
                continue
            msg = IncomingMessage(text=line, sender_id="cli", sender_name="user", channel_name="cli")
            response = await self._handle_message(msg)
            if response:
                await self.send("cli", OutgoingMessage(text=response))
