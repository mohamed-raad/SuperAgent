"""Calendar tools — CalDAV-based event management with batch and timezone support (odysseus)."""

from __future__ import annotations

import json
import os
from datetime import datetime, timedelta, timezone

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
        cal = _find_calendar(principal, calendar)
        if not cal:
            return json.dumps({"error": "No calendars found"})

        now = datetime.now(timezone.utc)
        end = now + timedelta(days=days)
        results = cal.date_search(start=now, end=end)
        events = []
        for r in results:
            vevent = _parse_ical_event(r.data)
            if vevent:
                events.append(vevent)
        return json.dumps({"success": True, "events": events, "count": len(events)})
    except Exception as e:
        return json.dumps({"error": f"CalDAV error: {str(e)}"})


async def create_event(summary: str, dtstart: str, dtend: str,
                       description: str = "", calendar: str = "personal",
                       location: str = "") -> str:
    """Create a calendar event via CalDAV."""
    caldav_url = os.getenv("CALDAV_URL", "")
    caldav_user = os.getenv("CALDAV_USER", "")
    caldav_pass = os.getenv("CALDAV_PASS", "")

    if not caldav_url or not caldav_user:
        return json.dumps({"error": "CalDAV not configured"})

    try:
        import caldav
        client = caldav.DAVClient(url=caldav_url, username=caldav_user, password=caldav_pass)
        principal = client.principal()
        cal = _find_calendar(principal, calendar)
        if not cal:
            return json.dumps({"error": "No calendars found"})

        cal.save_event(
            dtstart=dtstart,
            dtend=dtend,
            summary=summary,
            description=description,
            location=location,
        )
        return json.dumps({"success": True, "summary": summary, "start": dtstart, "end": dtend})
    except Exception as e:
        return json.dumps({"error": f"Failed to create event: {str(e)}"})


async def update_event(event_url: str, summary: str | None = None,
                       dtstart: str | None = None, dtend: str | None = None,
                       description: str | None = None) -> str:
    """Update an existing calendar event."""
    caldav_url = os.getenv("CALDAV_URL", "")
    caldav_user = os.getenv("CALDAV_USER", "")
    caldav_pass = os.getenv("CALDAV_PASS", "")

    if not caldav_url or not caldav_user:
        return json.dumps({"error": "CalDAV not configured"})

    try:
        import caldav
        client = caldav.DAVClient(url=caldav_url, username=caldav_user, password=caldav_pass)
        principal = client.principal()
        event = caldav.Event(client=client, url=event_url)
        event.load()
        vtodo = None
        for component in event.icalendar_instance.walk():
            if component.name == "VEVENT":
                vtodo = component
                break
        if vtodo is None:
            return json.dumps({"error": "VEVENT not found in event"})
        if summary is not None:
            vtodo["summary"] = caldav.vcalendar.Text(summary)
        if dtstart is not None:
            vtodo["dtstart"] = caldav.vcalendar.DateTime(dtstart)
        if dtend is not None:
            vtodo["dtend"] = caldav.vcalendar.DateTime(dtend)
        if description is not None:
            vtodo["description"] = caldav.vcalendar.Text(description)
        event.save()
        return json.dumps({"success": True, "url": event_url})
    except Exception as e:
        return json.dumps({"error": f"Failed to update event: {str(e)}"})


async def delete_event(event_url: str) -> str:
    """Delete a calendar event."""
    caldav_url = os.getenv("CALDAV_URL", "")
    caldav_user = os.getenv("CALDAV_USER", "")
    caldav_pass = os.getenv("CALDAV_PASS", "")

    if not caldav_url or not caldav_user:
        return json.dumps({"error": "CalDAV not configured"})

    try:
        import caldav
        client = caldav.DAVClient(url=caldav_url, username=caldav_user, password=caldav_pass)
        event = caldav.Event(client=client, url=event_url)
        event.delete()
        return json.dumps({"success": True})
    except Exception as e:
        return json.dumps({"error": f"Failed to delete event: {str(e)}"})


async def find_free_slots(calendar: str = "personal", days: int = 7,
                          working_hours_start: str = "09:00",
                          working_hours_end: str = "17:00",
                          duration_minutes: int = 60) -> str:
    """Find free time slots in a calendar."""
    caldav_url = os.getenv("CALDAV_URL", "")
    caldav_user = os.getenv("CALDAV_USER", "")
    caldav_pass = os.getenv("CALDAV_PASS", "")

    if not caldav_url or not caldav_user:
        return json.dumps({"error": "CalDAV not configured"})

    try:
        import caldav
        client = caldav.DAVClient(url=caldav_url, username=caldav_user, password=caldav_pass)
        principal = client.principal()
        cal = _find_calendar(principal, calendar)
        if not cal:
            return json.dumps({"error": "No calendars found"})

        now = datetime.now(timezone.utc)
        end = now + timedelta(days=days)
        results = cal.date_search(start=now, end=end)
        busy_slots = []
        for r in results:
            vevent = _parse_ical_event(r.data)
            if vevent and vevent.get("start"):
                busy_slots.append((vevent["start"], vevent.get("end", "")))

        start_h, start_m = map(int, working_hours_start.split(":"))
        end_h, end_m = map(int, working_hours_end.split(":"))

        free_slots = []
        current = now.replace(hour=start_h, minute=start_m, second=0, microsecond=0)
        if current < now:
            current = current + timedelta(days=1)
        day_end = now.replace(hour=end_h, minute=end_m, second=0, microsecond=0)

        while current < end:
            if current.weekday() >= 5:
                current += timedelta(days=1)
                continue
            slot_end = current + timedelta(minutes=duration_minutes)
            if slot_end > day_end:
                current = current.replace(hour=start_h, minute=start_m, second=0) + timedelta(days=1)
                day_end = current.replace(hour=end_h, minute=end_m, second=0)
                continue
            conflict = False
            for b_start, b_end in busy_slots:
                if isinstance(b_start, str) and isinstance(b_end, str):
                    try:
                        b_start_dt = datetime.fromisoformat(b_start.replace("Z", "+00:00"))
                        b_end_dt = datetime.fromisoformat(b_end.replace("Z", "+00:00"))
                        if current < b_end_dt and slot_end > b_start_dt:
                            conflict = True
                            break
                    except (ValueError, TypeError):
                        pass
            if not conflict:
                free_slots.append({
                    "start": current.isoformat(),
                    "end": slot_end.isoformat(),
                })
            current += timedelta(minutes=30)

        return json.dumps({"success": True, "slots": free_slots, "count": len(free_slots)})
    except Exception as e:
        return json.dumps({"error": f"Free slots search failed: {str(e)}"})


def _find_calendar(principal, name_filter: str):
    for c in principal.calendars():
        if name_filter.lower() in c.name.lower():
            return c
    for c in principal.calendars():
        return c
    return None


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


def _is_configured() -> bool:
    return bool(os.getenv("CALDAV_URL"))


registry.register(ToolDef(
    name="list_events",
    description="List upcoming calendar events via CalDAV",
    toolset="core",
    is_async=True,
    handler=lambda calendar="personal", days=7, **kw: list_events(calendar, int(days or 7)),
    requires_env=["CALDAV_URL", "CALDAV_USER", "CALDAV_PASS"],
    check_fn=_is_configured,
    schema={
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
    handler=lambda summary, dtstart, dtend, description="", calendar="personal", location="", **kw: create_event(summary, dtstart, dtend, description, calendar, location),
    requires_env=["CALDAV_URL", "CALDAV_USER", "CALDAV_PASS"],
    check_fn=_is_configured,
    schema={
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
                    "location": {"type": "string", "description": "Event location"},
                },
                "required": ["summary", "dtstart", "dtend"],
            },
        },
    },
))

registry.register(ToolDef(
    name="update_event",
    description="Update an existing calendar event",
    toolset="core",
    is_async=True,
    handler=lambda event_url, summary=None, dtstart=None, dtend=None, description=None, **kw: update_event(event_url, summary, dtstart, dtend, description),
    requires_env=["CALDAV_URL", "CALDAV_USER", "CALDAV_PASS"],
    check_fn=_is_configured,
    schema={
        "function": {
            "name": "update_event",
            "description": "Modify an existing calendar event by URL",
            "parameters": {
                "type": "object",
                "properties": {
                    "event_url": {"type": "string", "description": "URL of the event to update"},
                    "summary": {"type": "string", "description": "New event title"},
                    "dtstart": {"type": "string", "description": "New start datetime (ISO 8601)"},
                    "dtend": {"type": "string", "description": "New end datetime (ISO 8601)"},
                    "description": {"type": "string", "description": "New event description"},
                },
                "required": ["event_url"],
            },
        },
    },
))

registry.register(ToolDef(
    name="delete_event",
    description="Delete a calendar event",
    toolset="core",
    is_async=True,
    handler=lambda event_url, **kw: delete_event(event_url),
    requires_env=["CALDAV_URL", "CALDAV_USER", "CALDAV_PASS"],
    check_fn=_is_configured,
    schema={
        "function": {
            "name": "delete_event",
            "description": "Remove an event from the calendar",
            "parameters": {
                "type": "object",
                "properties": {
                    "event_url": {"type": "string", "description": "URL of the event to delete"},
                },
                "required": ["event_url"],
            },
        },
    },
))

registry.register(ToolDef(
    name="find_free_slots",
    description="Find free calendar slots for scheduling",
    toolset="core",
    is_async=True,
    handler=lambda calendar="personal", days=7, working_hours_start="09:00", working_hours_end="17:00", duration_minutes=60, **kw: find_free_slots(calendar, int(days or 7), working_hours_start, working_hours_end, int(duration_minutes or 60)),
    requires_env=["CALDAV_URL", "CALDAV_USER", "CALDAV_PASS"],
    check_fn=_is_configured,
    schema={
        "function": {
            "name": "find_free_slots",
            "description": "Find available time slots in the calendar",
            "parameters": {
                "type": "object",
                "properties": {
                    "calendar": {"type": "string", "description": "Calendar name", "default": "personal"},
                    "days": {"type": "integer", "description": "Days to look ahead", "default": 7},
                    "working_hours_start": {"type": "string", "description": "Day start (HH:MM)", "default": "09:00"},
                    "working_hours_end": {"type": "string", "description": "Day end (HH:MM)", "default": "17:00"},
                    "duration_minutes": {"type": "integer", "description": "Slot duration in minutes", "default": 60},
                },
                "required": [],
            },
        },
    },
))
