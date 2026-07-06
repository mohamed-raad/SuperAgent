"""Tests for core/event_bus.py"""

import pytest
from superagent.core.event_bus import EventBus, Event


@pytest.fixture
def bus():
    return EventBus()


class TestEventBus:
    def test_emit_and_subscribe(self, bus):
        received = []
        async def handler(event):
            received.append(event)
        bus.subscribe("test.topic", handler)
        import asyncio
        asyncio.run(bus.emit("test.topic", {"key": "value"}, source="test"))
        assert len(received) == 1
        assert received[0].topic == "test.topic"
        assert received[0].data == {"key": "value"}
        assert received[0].source == "test"

    def test_subscriber_count(self, bus):
        async def h1(e): pass
        async def h2(e): pass
        bus.subscribe("t", h1)
        bus.subscribe("t", h2)
        assert bus.subscriber_count("t") == 2

    def test_unsubscribe(self, bus):
        received = []
        async def handler(event):
            received.append(event)
        bus.subscribe("t", handler)
        bus.unsubscribe("t", handler)
        import asyncio
        asyncio.run(bus.emit("t"))
        assert len(received) == 0

    def test_once(self, bus):
        count = 0
        async def handler(event):
            nonlocal count
            count += 1
        bus.once("t", handler)
        import asyncio
        asyncio.run(bus.emit("t"))
        asyncio.run(bus.emit("t"))
        assert count == 1

    def test_history(self, bus):
        import asyncio
        asyncio.run(bus.emit("a", {"n": 1}))
        asyncio.run(bus.emit("b", {"n": 2}))
        asyncio.run(bus.emit("a", {"n": 3}))
        hist = bus.history("a")
        assert len(hist) == 2
        assert hist[-1].data == {"n": 3}

    def test_metrics(self, bus):
        import asyncio
        asyncio.run(bus.emit("x"))
        asyncio.run(bus.emit("x"))
        asyncio.run(bus.emit("y"))
        assert bus.metrics() == {"x": 2, "y": 1}

    def test_clear(self, bus):
        import asyncio
        asyncio.run(bus.emit("t"))
        bus.clear()
        assert len(bus.history()) == 0
        assert bus.metrics() == {}

    def test_sync_handler(self, bus):
        received = []
        def handler(event):
            received.append(event)
        bus.subscribe("t", handler)
        import asyncio
        asyncio.run(bus.emit("t"))
        assert len(received) == 1

    def test_handler_error_does_not_block(self, bus):
        received = []
        async def failing(e):
            raise ValueError("oops")
        async def good(e):
            received.append(e)
        bus.subscribe("t", failing)
        bus.subscribe("t", good)
        import asyncio
        asyncio.run(bus.emit("t"))
        assert len(received) == 1
