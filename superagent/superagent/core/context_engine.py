"""Context engine — manages conversation history, compaction, and token budgets."""

from __future__ import annotations

from dataclasses import dataclass, field


@dataclass
class ContextEntry:
    role: str
    content: str
    token_count: int = 0


class ConversationContext:
    def __init__(self, max_tokens: int = 32000):
        self.max_tokens = max_tokens
        self.system_prompt: str = ""
        self.entries: list[ContextEntry] = []

    def add_entry(self, role: str, content: str):
        approximate_tokens = len(content) // 4
        self.entries.append(ContextEntry(role=role, content=content, token_count=approximate_tokens))

    def total_tokens(self) -> int:
        system_tokens = len(self.system_prompt) // 4
        entry_tokens = sum(e.token_count for e in self.entries)
        return system_tokens + entry_tokens

    def is_near_limit(self, threshold: float = 0.8) -> bool:
        return self.total_tokens() > self.max_tokens * threshold

    def to_messages(self) -> list[dict]:
        messages = []
        if self.system_prompt:
            messages.append({"role": "system", "content": self.system_prompt})
        for e in self.entries:
            messages.append({"role": e.role, "content": e.content})
        return messages

    def compact(self, keep_last: int = 5):
        if not self.is_near_limit():
            return
        if len(self.entries) <= keep_last:
            return
        summary_parts = []
        for entry in self.entries[:-keep_last]:
            summary_parts.append(f"[{entry.role}]: {entry.content[:200]}")
        summary = "Previous conversation summary:\n" + "\n".join(summary_parts)
        self.entries = [ContextEntry(role="system", content=summary, token_count=len(summary) // 4)]
        self.entries.extend(self.entries[-keep_last:] if hasattr(self, 'entries') else [])
