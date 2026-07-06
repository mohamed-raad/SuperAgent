"""Direct routing fallback — used when AGK is unavailable."""

from __future__ import annotations

import json
import logging
import os
import re
from typing import Any

logger = logging.getLogger(__name__)


def classify_intent(message: str) -> str:
    content = message.lower()
    if re.search(r"\b(code|function|implement|refactor|debug|fix|build|write a\s*\w+\s*(function|class|program|script))\b", content):
        return "coding"
    if re.search(r"\b(reason|logic|math|prove|derive|explain why|think step|chain of thought)\b", content):
        return "reasoning"
    if re.search(r"\b(research|search|find|analyze|compare|summarize|investigate)\b", content):
        return "research"
    if re.search(r"\b(translate|write|draft|compose|rewrite|ocr|text to speech|tts|image.*gen|generate.*image|video.*gen)\b", content):
        return "writing"
    if re.search(r"\b(email|send.*mail|calendar|schedule|meeting|appointment)\b", content):
        return "productivity"
    return "general"


def suggest_strategy(intent: str) -> str:
    strategy_map = {
        "coding": "single",
        "reasoning": "tree_of_thought",
        "research": "parallel",
        "writing": "single",
        "productivity": "planner_workers",
        "general": "single",
    }
    return strategy_map.get(intent, "single")
