"""Calendar tools — CalDAV-based event management (odysseus integration)."""

from __future__ import annotations

import json
import os
from datetime import datetime, timedelta

from superagent.core.tool_registry import ToolDef, registry


async def list_events(calendar: str = "personal", days: int = 7) -> str:
    """List upcoming calendar events via CalDAV."""
    caldav_url = os.getenv("CALDAV_URL", "")
    caldav_user = os.getenv("CALDAV_USER", "")
    caldav_pass = os.getenv("CALDAV_PASS", "")

    if not caldav_url or not caldav_user:
        return json.dumps({"error": "CalDAV not configured"})

    try:
        import caldav
        client = caldav.DAVClient(url=caldav_url, username=caldav_user, password=caldav_pass)
        principal = client.principal()
        cal = None
        for c in principal.calendars():
            if calendar.lower() in c.name.lower():
                cal = c
                break
        if not cal:
            for c in principal.calendars():
                cal = c
                break
        if not cal:
            return json.dumps({"error": "No calendars found"})

        now = datetime.now()
        end = now + timedelta(days=days)
        results = cal.date_search(start=now, end=end)
        events = []
        for r in results:
            data = r.data
            vevent = _parse_ical_event(data)
            if vevent:
                events.append(vevent)
        return json.dumps({"success": True, "events": events, "count": len(events)})
    except Exception as e:
        return json.dumps({"error": f"CalDAV error: {str(e)}"})


async def create_event(summary: str, dtstart: str, dtend: str, description: str = "", calendar: str = "personal") -> str:
    """Create a calendar event via CalDAV."""
    caldav_url = os.getenv("CALDAV_URL", "")
    caldav_user = os.getenv("CALDAV_USER", "")
    caldav_pass = os.getenv("CALDAV_PASS", "")

    if not caldav_url or not caldav_user:
        return json.dumps({"error": "CalDAV not configured"})

    try:
        import caldav
        from caldav.elements import dav
        client = caldav.DAVClient(url=caldav_url, username=caldav_user, password=caldav_pass)
        principal = client.principal()
        cal = None
        for c in principal.calendars():
            if calendar.lower() in c.name.lower():
                cal = c
                break
        if not cal:
            for c in principal.calendars():
                cal = c
                break
        if not cal:
            return json.dumps({"error": "No calendars found"})

        cal.save_event(
            dtstart=dtstart,
            dtend=dtend,
            summary=summary,
            description=description,
        )
        return json.dumps({"success": True, "summary": summary, "start": dtstart, "end": dtend})
    except Exception as e:
        return json.dumps({"error": f"Failed to create event: {str(e)}"})


def _parse_ical_event(data: str) -> dict | None:
    try:
        from icalendar import Calendar
        cal = Calendar.from_ical(data.encode("utf-8") if isinstance(data, str) else data)
        for component in cal.walk():
            if component.name == "VEVENT":
                return {
                    "summary": str(component.get("summary", "")),
                    "start": str(component.get("dtstart", "")),
                    "end": str(component.get("dtend", "")),
                    "location": str(component.get("location", "")),
                    "description": str(component.get("description", ""))[:200],
                }
    except Exception:
        pass
    return None


registry.register(ToolDef(
    name="list_events",
    description="List upcoming calendar events via CalDAV",
    toolset="core",
    is_async=True,
    handler=lambda calendar="personal", days=7, **kw: list_events(calendar, int(days or 7)),
    requires_env=["CALDAV_URL", "CALDAV_USER", "CALDAV_PASS"],
    schema={
        "type": "function",
        "function": {
            "name": "list_events",
            "description": "List upcoming calendar events",
            "parameters": {
                "type": "object",
                "properties": {
                    "calendar": {"type": "string", "description": "Calendar name filter", "default": "personal"},
                    "days": {"type": "integer", "description": "Number of days to look ahead", "default": 7},
                },
                "required": [],
            },
        },
    },
))

registry.register(ToolDef(
    name="create_event",
    description="Create a calendar event via CalDAV",
    toolset="core",
    is_async=True,
    handler=lambda summary, dtstart, dtend, description="", calendar="personal", **kw: create_event(summary, dtstart, dtend, description, calendar),
    requires_env=["CALDAV_URL", "CALDAV_USER", "CALDAV_PASS"],
    schema={
        "type": "function",
        "function": {
            "name": "create_event",
            "description": "Add an event to your calendar",
            "parameters": {
                "type": "object",
                "properties": {
                    "summary": {"type": "string", "description": "Event title"},
                    "dtstart": {"type": "string", "description": "Start datetime (ISO 8601)"},
                    "dtend": {"type": "string", "description": "End datetime (ISO 8601)"},
                    "description": {"type": "string", "description": "Event description"},
                    "calendar": {"type": "string", "description": "Calendar name", "default": "personal"},
                },
                "required": ["summary", "dtstart", "dtend"],
            },
        },
    },
))
