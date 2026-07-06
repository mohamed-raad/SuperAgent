"""Tests for tools/calendar_tools.py — without CalDAV dependency."""

import json
import os

import pytest
from superagent.tools.calendar_tools import _is_configured


class TestCalendarConfigured:
    def test_not_configured(self):
        assert _is_configured() is False

    def test_configured(self, monkeypatch):
        monkeypatch.setenv("CALDAV_URL", "https://caldav.example.com")
        assert _is_configured() is True

    def test_configured_after_clear(self, monkeypatch):
        monkeypatch.delenv("CALDAV_URL", raising=False)
        assert _is_configured() is False
