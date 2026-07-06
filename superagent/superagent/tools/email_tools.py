"""Email tools — send and manage emails (from odysseus email system)."""

from __future__ import annotations

import json
import os
from superagent.core.tool_registry import ToolDef, registry


async def send_email(to: str, subject: str, body: str, cc: str = "") -> str:
    import smtplib
    from email.mime.text import MIMEText
    from email.mime.multipart import MIMEMultipart

    smtp_host = os.getenv("SMTP_HOST", "")
    smtp_port = int(os.getenv("SMTP_PORT", "587"))
    smtp_user = os.getenv("SMTP_USER", "")
    smtp_pass = os.getenv("SMTP_PASS", "")

    if not smtp_host or not smtp_user:
        return json.dumps({"error": "SMTP not configured"})

    try:
        msg = MIMEMultipart()
        msg["From"] = smtp_user
        msg["To"] = to
        msg["Subject"] = subject
        if cc:
            msg["Cc"] = cc
        msg.attach(MIMEText(body, "plain"))

        recipients = [to] + ([cc] if cc else [])
        with smtplib.SMTP(smtp_host, smtp_port, timeout=30) as server:
            server.starttls()
            server.login(smtp_user, smtp_pass)
            server.send_message(msg, smtp_user, recipients)

        return json.dumps({"success": True, "to": to, "subject": subject})
    except Exception as e:
        return json.dumps({"error": f"Failed to send email: {str(e)}"})


async def list_emails(folder: str = "INBOX", limit: int = 10) -> str:
    import imaplib
    import email as email_lib
    from email.header import decode_header

    imap_host = os.getenv("IMAP_HOST", "")
    imap_user = os.getenv("IMAP_USER", "")
    imap_pass = os.getenv("IMAP_PASS", "")

    if not imap_host or not imap_user:
        return json.dumps({"error": "IMAP not configured"})

    try:
        mail = imaplib.IMAP4_SSL(imap_host, timeout=30)
        mail.login(imap_user, imap_pass)
        mail.select(folder)

        _, data = mail.search(None, "ALL")
        msg_ids = data[0].split()[-limit:] if data[0] else []

        emails = []
        for mid in reversed(msg_ids):
            _, msg_data = mail.fetch(mid, "(RFC822)")
            raw = email_lib.message_from_bytes(msg_data[0][1])
            subject, enc = decode_header(raw["Subject"])[0]
            if isinstance(subject, bytes):
                subject = subject.decode(enc or "utf-8")
            emails.append({
                "id": mid.decode(),
                "subject": subject or "(no subject)",
                "from": raw.get("From", ""),
                "date": raw.get("Date", ""),
            })

        mail.logout()
        return json.dumps({"success": True, "emails": emails, "count": len(emails)})
    except Exception as e:
        return json.dumps({"error": f"Failed to list emails: {str(e)}"})


registry.register(ToolDef(
    name="send_email",
    description="Send an email via SMTP",
    toolset="core",
    is_async=True,
    handler=lambda to, subject, body, cc="", **kw: send_email(to, subject, body, cc),
    requires_env=["SMTP_HOST", "SMTP_USER", "SMTP_PASS"],
    schema={
        "type": "function",
        "function": {
            "name": "send_email",
            "description": "Send an email message",
            "parameters": {
                "type": "object",
                "properties": {
                    "to": {"type": "string", "description": "Recipient email address"},
                    "subject": {"type": "string", "description": "Email subject"},
                    "body": {"type": "string", "description": "Email body text"},
                    "cc": {"type": "string", "description": "CC recipients", "default": ""},
                },
                "required": ["to", "subject", "body"],
            },
        },
    },
))

registry.register(ToolDef(
    name="list_emails",
    description="List recent emails from an IMAP folder",
    toolset="core",
    is_async=True,
    handler=lambda folder="INBOX", limit=10, **kw: list_emails(folder, int(limit or 10)),
    requires_env=["IMAP_HOST", "IMAP_USER", "IMAP_PASS"],
    schema={
        "type": "function",
        "function": {
            "name": "list_emails",
            "description": "List recent emails in a folder",
            "parameters": {
                "type": "object",
                "properties": {
                    "folder": {"type": "string", "description": "IMAP folder name", "default": "INBOX"},
                    "limit": {"type": "integer", "description": "Max emails to return", "default": 10},
                },
                "required": [],
            },
        },
    },
))
