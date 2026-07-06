"""Channel adapter base class — openclaw-inspired messaging channel abstraction."""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any, Callable


@dataclass
class IncomingMessage:
    text: str
    sender_id: str
    sender_name: str = ""
    channel_name: str = ""
    attachments: list[dict] = field(default_factory=list)
    raw: dict = field(default_factory=dict)


@dataclass
class OutgoingMessage:
    text: str
    attachments: list[dict] = field(default_factory=list)
    buttons: list[dict] = field(default_factory=list)


class ChannelAdapter(ABC):
    """Base class for all messaging channel adapters."""

    def __init__(self):
        self.name = self.__class__.__name__.lower()
        self._message_handler: Callable[[IncomingMessage], str | None] | None = None
        self._running = False

    def on_message(self, handler: Callable[[IncomingMessage], str | None]):
        self._message_handler = handler

    @abstractmethod
    async def start(self):
        ...

    @abstractmethod
    async def stop(self):
        ...

    @abstractmethod
    async def send(self, recipient_id: str, message: OutgoingMessage):
        ...

    async def _handle_message(self, msg: IncomingMessage) -> str | None:
        if self._message_handler:
            return self._message_handler(msg)
        return None

    @property
    def is_running(self) -> bool:
        return self._running


class ChannelManager:
    """Manages all active channel adapters."""

    def __init__(self):
        self._channels: dict[str, ChannelAdapter] = {}

    def register(self, channel: ChannelAdapter):
        self._channels[channel.name] = channel

    def get(self, name: str) -> ChannelAdapter | None:
        return self._channels.get(name)

    def list(self) -> list[ChannelAdapter]:
        return list(self._channels.values())

    async def start_all(self):
        for channel in self._channels.values():
            try:
                await channel.start()
            except Exception as e:
                import logging
                logging.getLogger(__name__).warning(f"Failed to start channel '{channel.name}': {e}")

    async def stop_all(self):
        for channel in self._channels.values():
            try:
                await channel.stop()
            except Exception:
                pass

    def count(self) -> int:
        return len(self._channels)


global_channel_manager = ChannelManager()
