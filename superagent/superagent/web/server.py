"""Web server — FastAPI-based dashboard with AGK control panel and memory viewer."""

from __future__ import annotations

import logging
import os
from pathlib import Path

import uvicorn
from fastapi import FastAPI, HTTPException
from fastapi.staticfiles import StaticFiles
from fastapi.responses import HTMLResponse

logger = logging.getLogger(__name__)


app = FastAPI(title="SuperAgent", version="0.1.0")


def load_agk_routes():
    from .routes import agk_control, memory_viewer, health, chat
    app.include_router(agk_control.router, prefix="/api/agk", tags=["AGK Control"])
    app.include_router(memory_viewer.router, prefix="/api/memory", tags=["Memory"])
    app.include_router(health.router, prefix="/api", tags=["Health"])
    app.include_router(chat.router, tags=["Chat"])


@app.get("/", response_class=HTMLResponse)
async def index():
    return """<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>SuperAgent</title>
<script src="https://unpkg.com/htmx.org@1.9.10"></script>
<style>
* { margin: 0; padding: 0; box-sizing: border-box; }
body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #0f0f1a; color: #e0e0e0; display: flex; min-height: 100vh; }
nav { width: 240px; background: #1a1a2e; padding: 20px 0; border-right: 1px solid #2a2a4a; }
nav h1 { padding: 0 20px 20px; font-size: 18px; color: #7c7cff; border-bottom: 1px solid #2a2a4a; margin-bottom: 10px; }
nav a { display: block; padding: 10px 20px; color: #b0b0cc; text-decoration: none; transition: 0.2s; }
nav a:hover, nav a.active { background: #252545; color: #fff; }
main { flex: 1; padding: 30px; overflow-y: auto; }
.card { background: #1a1a2e; border-radius: 8px; padding: 20px; margin-bottom: 20px; border: 1px solid #2a2a4a; }
.card h2 { color: #7c7cff; margin-bottom: 15px; font-size: 16px; }
table { width: 100%; border-collapse: collapse; }
th, td { padding: 8px 12px; text-align: left; border-bottom: 1px solid #2a2a4a; font-size: 13px; }
th { color: #8888bb; font-weight: 600; }
.badge { display: inline-block; padding: 2px 8px; border-radius: 10px; font-size: 11px; }
.badge-green { background: #1a4a2a; color: #4caf50; }
.badge-red { background: #4a1a1a; color: #f44336; }
.badge-blue { background: #1a2a4a; color: #64b5f6; }
input, select { background: #252545; border: 1px solid #3a3a5a; color: #e0e0e0; padding: 6px 10px; border-radius: 4px; font-size: 13px; }
button { background: #4a4aff; color: #fff; border: none; padding: 8px 16px; border-radius: 4px; cursor: pointer; font-size: 13px; }
button:hover { background: #5a5aff; }
.grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; }
.flex { display: flex; gap: 10px; align-items: center; }
</style>
</head>
<body>
<nav>
<h1>SuperAgent</h1>
<a href="/" class="active" hx-get="/api/agk/dashboard" hx-target="main" hx-trigger="click">Dashboard</a>
<a href="/models" hx-get="/api/agk/models" hx-target="main" hx-trigger="click">Models</a>
<a href="/domains" hx-get="/api/agk/domains" hx-target="main" hx-trigger="click">Domain Routing</a>
<a href="/jobs" hx-get="/api/agk/jobs" hx-target="main" hx-trigger="click">Job Queue</a>
            <a href="/training" hx-get="/api/agk/training" hx-target="main" hx-trigger="click">Training</a>
            <a href="/memory" hx-get="/api/memory/viewer" hx-target="main" hx-trigger="click">Memory</a>
            <a href="/health" hx-get="/api/health/info" hx-target="main" hx-trigger="click">Health</a>
</nav>
<main hx-get="/api/agk/dashboard" hx-trigger="load">
Loading...
</main>
</body>
</html>"""


def start_server(host: str = "127.0.0.1", port: int = 8080):
    load_agk_routes()
    logger.info(f"Starting web server at http://{host}:{port}")
    uvicorn.run(app, host=host, port=port, log_level="info")
