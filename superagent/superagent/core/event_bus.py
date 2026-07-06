"""Event bus — lightweight async pub/sub for decoupled components (odysseus-inspired).

Enables internal pub/sub between agent components: memory, skills, channels,
tools, and the web server can emit and listen for events without direct imports.
"""

from __future__ import annotations

import asyncio
import inspect
import logging
import time
from dataclasses import dataclass, field
from typing import Any, Callable, Coroutine

logger = logging.getLogger(__name__)

EventHandler = Callable[..., Coroutine[Any, Any, None] | None]


@dataclass
class Event:
    topic: str
    data: dict[str, Any] = field(default_factory=dict)
    source: str = ""
    ts: float = field(default_factory=time.time)
    event_id: str = ""


class EventBus:
    def __init__(self):
        self._subscribers: dict[str, list[EventHandler]] = {}
        self._history: list[Event] = []
        self._max_history = 100
        self._metrics: dict[str, int] = {}

    def subscribe(self, topic: str, handler: EventHandler):
        if topic not in self._subscribers:
            self._subscribers[topic] = []
        self._subscribers[topic].append(handler)
        logger.debug(f"Subscribed {handler.__name__} to '{topic}'")

    def unsubscribe(self, topic: str, handler: EventHandler):
        handlers = self._subscribers.get(topic, [])
        if handler in handlers:
            handlers.remove(handler)
            logger.debug(f"Unsubscribed {handler.__name__} from '{topic}'")

    def once(self, topic: str, handler: EventHandler):
        async def wrapper(*args: Any, **kwargs: Any):
            self.unsubscribe(topic, wrapper)
            result = handler(*args, **kwargs)
            if inspect.iscoroutine(result):
                await result

        self.subscribe(topic, wrapper)

    async def emit(self, topic: str, data: dict[str, Any] | None = None, source: str = ""):
        event = Event(topic=topic, data=data or {}, source=source)
        self._history.append(event)
        if len(self._history) > self._max_history:
            self._history.pop(0)
        self._metrics[topic] = self._metrics.get(topic, 0) + 1

        handlers = self._subscribers.get(topic, [])
        if not handlers:
            return

        for handler in handlers:
            try:
                result = handler(event)
                if inspect.iscoroutine(result):
                    await result
            except Exception as e:
                logger.error(f"Event handler '{handler.__name__}' failed for '{topic}': {e}")

    def history(self, topic: str | None = None, limit: int = 10) -> list[Event]:
        if topic:
            filtered = [e for e in self._history if e.topic == topic]
            return filtered[-limit:]
        return self._history[-limit:]

    def metrics(self) -> dict[str, int]:
        return dict(self._metrics)

    def subscriber_count(self, topic: str) -> int:
        return len(self._subscribers.get(topic, []))

    def clear(self):
        self._subscribers.clear()
        self._history.clear()
        self._metrics.clear()


global_bus = EventBus()
