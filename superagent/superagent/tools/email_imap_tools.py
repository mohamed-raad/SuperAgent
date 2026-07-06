"""Enhanced email tools — full IMAP fetch, search, parse with multi-account support (odysseus)."""

from __future__ import annotations

import email
import imaplib
import json
import os
import re
from email.header import decode_header
from email.utils import parsedate_to_datetime

from superagent.core.tool_registry import ToolDef, registry


def _get_imap_config(account: str = "default") -> dict:
    prefix = f"IMAP_{account.upper()}_"
    host = os.getenv(f"{prefix}HOST") or os.getenv("IMAP_HOST", "")
    port = int(os.getenv(f"{prefix}PORT", os.getenv("IMAP_PORT", "993")))
    user = os.getenv(f"{prefix}USER") or os.getenv("IMAP_USER", "")
    password = os.getenv(f"{prefix}PASS") or os.getenv("IMAP_PASS", "")
    return {"host": host, "port": port, "user": user, "password": password}


def _decode_mime_header(value: str | None) -> str:
    if not value:
        return ""
    parts = decode_header(value)
    return "".join(
        part.decode(charset or "utf-8", errors="replace") if isinstance(part, bytes) else part
        for part, charset in parts
    )


def _parse_email(raw_email: bytes) -> dict:
    msg = email.message_from_bytes(raw_email)
    subject = _decode_mime_header(msg.get("Subject"))
    sender = _decode_mime_header(msg.get("From"))
    date_str = msg.get("Date", "")
    body = ""
    if msg.is_multipart():
        for part in msg.walk():
            if part.get_content_type() == "text/plain":
                payload = part.get_payload(decode=True)
                if payload:
                    body = payload.decode("utf-8", errors="replace")
                break
    else:
        payload = msg.get_payload(decode=True)
        if payload:
            body = payload.decode("utf-8", errors="replace")
    try:
        date = parsedate_to_datetime(date_str).isoformat() if date_str else ""
    except Exception:
        date = ""
    return {
        "subject": subject,
        "from": sender,
        "date": date,
        "body": body[:2000],
        "body_truncated": len(body) > 2000,
    }


async def fetch_emails(folder: str = "INBOX", limit: int = 10,
                       account: str = "default", mark_seen: bool = False) -> str:
    """Fetch recent emails from IMAP folder."""
    config = _get_imap_config(account)
    if not config["host"] or not config["user"]:
        return json.dumps({"error": "IMAP not configured"})

    try:
        imap = imaplib.IMAP4_SSL(config["host"], config["port"])
        imap.login(config["user"], config["password"])
        imap.select(folder)

        _, data = imap.search(None, "ALL")
        msg_ids = data[0].split() if data[0] else []
        recent = msg_ids[-limit:] if msg_ids else []

        emails = []
        for mid in recent:
            _, msg_data = imap.fetch(mid, "(RFC822)")
            if msg_data and msg_data[0]:
                raw = msg_data[0][1]
                if isinstance(raw, bytes):
                    parsed = _parse_email(raw)
                    parsed["uid"] = mid.decode()
                    emails.append(parsed)
            if not mark_seen:
                imap.store(mid, "-FLAGS", "\\Seen")

        imap.logout()
        return json.dumps({"emails": emails, "count": len(emails)}, indent=2)

    except Exception as e:
        return json.dumps({"error": f"IMAP fetch failed: {e}"})


async def search_emails(query: str, folder: str = "INBOX", limit: int = 20,
                        account: str = "default") -> str:
    """Search emails in IMAP folder using text search."""
    config = _get_imap_config(account)
    if not config["host"] or not config["user"]:
        return json.dumps({"error": "IMAP not configured"})

    try:
        imap = imaplib.IMAP4_SSL(config["host"], config["port"])
        imap.login(config["user"], config["password"])
        imap.select(folder)

        _, data = imap.search(None, f'TEXT "{query}"')
        msg_ids = data[0].split() if data[0] else []
        recent = msg_ids[-limit:] if msg_ids else []

        emails = []
        for mid in recent:
            _, msg_data = imap.fetch(mid, "(RFC822)")
            if msg_data and msg_data[0]:
                raw = msg_data[0][1]
                if isinstance(raw, bytes):
                    parsed = _parse_email(raw)
                    parsed["uid"] = mid.decode()
                    emails.append(parsed)

        imap.logout()
        return json.dumps({"emails": emails, "count": len(emails)}, indent=2)

    except Exception as e:
        return json.dumps({"error": f"IMAP search failed: {e}"})


def _is_configured() -> bool:
    return bool(os.getenv("IMAP_HOST") or os.getenv("SMTP_HOST"))


registry.register(ToolDef(
    name="fetch_emails",
    description="Fetch recent emails from IMAP inbox",
    schema={
        "function": {
            "name": "fetch_emails",
            "description": "Fetch recent emails from an IMAP folder",
            "parameters": {
                "type": "object",
                "properties": {
                    "folder": {"type": "string", "description": "IMAP folder (default: INBOX)"},
                    "limit": {"type": "integer", "description": "Max emails to fetch (default: 10)"},
                    "account": {"type": "string", "description": "Email account label (default: default)"},
                },
            },
        }
    },
    handler=fetch_emails,
    toolset="email",
    check_fn=_is_configured,
    requires_env=["IMAP_HOST", "IMAP_USER", "IMAP_PASS"],
    is_async=True,
))

registry.register(ToolDef(
    name="search_emails",
    description="Search emails in IMAP folder",
    schema={
        "function": {
            "name": "search_emails",
            "description": "Search for emails matching a text query",
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {"type": "string", "description": "Search text"},
                    "folder": {"type": "string", "description": "IMAP folder (default: INBOX)"},
                    "limit": {"type": "integer", "description": "Max results (default: 20)"},
                },
                "required": ["query"],
            },
        }
    },
    handler=search_emails,
    toolset="email",
    check_fn=_is_configured,
    requires_env=["IMAP_HOST", "IMAP_USER", "IMAP_PASS"],
    is_async=True,
))
