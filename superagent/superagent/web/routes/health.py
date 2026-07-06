"""Health check routes."""

from __future__ import annotations

from fastapi import APIRouter
from fastapi.responses import HTMLResponse

from superagent.agk_bridge.client import global_agk

router = APIRouter()


@router.get("/health/ping")
async def ping():
    return {"ok": True, "service": "superagent"}


@router.get("/health/info", response_class=HTMLResponse)
async def health_info():
    agk_health = await global_agk.health()

    agk_badge = '<span class="badge badge-' + ("green" if agk_health["ok"] else "red") + '">' + ("online" if agk_health["ok"] else "offline") + "</span>"

    html = f"""
    <h1>System Health</h1>
    <div class="grid-2">
        <div class="card">
            <h2>SuperAgent</h2>
            <p>Status: <span class="badge badge-green">running</span></p>
        </div>
        <div class="card">
            <h2>AGK Router</h2>
            <p>Status: {agk_badge}</p>
            <p>Endpoint: {global_agk.base_url}</p>
        </div>
    """

    if agk_health.get("ok") and agk_health.get("data"):
        html += '<div class="card"><h2>AGK Details</h2><pre>' + str(agk_health["data"])[:500] + "</pre></div>"

    providers = await global_agk.health_providers()
    if providers:
        rows = []
        for p in providers:
            name = p.get("name", p.get("provider", "?"))
            st = p.get("status", p.get("healthy", False))
            badge = '<span class="badge badge-' + ("green" if st else "red") + '">' + ("healthy" if st else "down") + "</span>"
            rows.append(badge)
        html += '<div class="card"><h2>Providers</h2><p>' + ", ".join(rows) + "</p></div>"

    html += "</div>"
    return html
