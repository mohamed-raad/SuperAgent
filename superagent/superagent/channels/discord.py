"""Discord channel adapter — ported from openclaw Discord extension."""

from __future__ import annotations

import logging
import os

from .base import ChannelAdapter, IncomingMessage, OutgoingMessage

logger = logging.getLogger(__name__)


class DiscordChannel(ChannelAdapter):
    def __init__(self, token: str | None = None):
        super().__init__()
        self.name = "discord"
        self.token = token or os.getenv("DISCORD_BOT_TOKEN", "")
        self._client = None

    async def start(self):
        if not self.token:
            logger.warning("Discord: no token configured")
            return
        try:
            import discord
        except ImportError:
            logger.warning("Discord: discord.py not installed")
            return

        intents = discord.Intents.default()
        intents.message_content = True

        class DiscordHandler(discord.Client):
            def __init__(self, adapter):
                super().__init__(intents=intents)
                self.adapter = adapter

            async def on_ready(self):
                logger.info(f"Discord: logged in as {self.user}")

            async def on_message(self, message):
                if message.author == self.user:
                    return
                incoming = IncomingMessage(
                    text=message.content,
                    sender_id=str(message.author.id),
                    sender_name=message.author.name,
                    channel_name="discord",
                    raw={"channel_id": str(message.channel.id), "guild_id": str(message.guild.id) if message.guild else ""},
                )
                await self.adapter._handle_message(incoming)

        self._client = DiscordHandler(self)
        self._running = True
        import asyncio
        asyncio.create_task(self._client.start(self.token))

    async def stop(self):
        self._running = False
        if self._client:
            await self._client.close()

    async def send(self, recipient_id: str, message: OutgoingMessage):
        try:
            import discord
            channel = self._client.get_channel(int(recipient_id))
            if channel:
                await channel.send(message.text)
        except Exception as e:
            logger.warning(f"Discord send error: {e}")

    @property
    def is_configured(self) -> bool:
        return bool(self.token)
