"""AGK Control Panel routes — model list, priority, assignments, jobs, domains."""

from __future__ import annotations

import json
import logging

from fastapi import APIRouter, HTTPException
from fastapi.responses import HTMLResponse
from pydantic import BaseModel

from superagent.agk_bridge.client import global_agk
from superagent.agk_bridge.models import ModelAssignment, global_model_config

logger = logging.getLogger(__name__)
router = APIRouter()


class ModelPriorityUpdate(BaseModel):
    model_id: str
    priority: int


class DomainAssignmentUpdate(BaseModel):
    domain: str
    primary: str = ""
    parallel: str = ""
    fallback: str = ""
    strategy: str = "single"


def _page(title: str, body: str) -> str:
    return f"""<div class="card"><h2>{title}</h2>{body}</div>"""


def _table(headers: list[str], rows: list[list[str]]) -> str:
    html = "<table><tr>" + "".join(f"<th>{h}</th>" for h in headers) + "</tr>"
    for row in rows:
        html += "<tr>" + "".join(f"<td>{c}</td>" for c in row) + "</tr>"
    html += "</table>"
    return html


# --- Dashboard ---

@router.get("/dashboard", response_class=HTMLResponse)
async def dashboard():
    health = await global_agk.health()
    models = await global_agk.fetch_models()
    providers = await global_agk.health_providers()

    models_html = _table(
        ["Model ID", "Provider", "Status"],
        [[m.id, m.provider, '<span class="badge badge-green">active</span>'] for m in models[:10]],
    )

    provider_rows = []
    if isinstance(providers, list):
        for p in providers:
            name = p.get("name", p.get("provider", "?"))
            status = p.get("status", p.get("healthy", False))
            badge_cls = "green" if status else "red"
            badge_text = "healthy" if status else "down"
            badge = f"<span class=\"badge badge-{badge_cls}\">{badge_text}</span>"
            provider_rows.append([name, badge])

    provider_html = _table(["Provider", "Status"], provider_rows) if provider_rows else "<p>No provider data</p>"

    health_badge = '<span class="badge badge-' + ("green" if health["ok"] else "red") + '">' + ("Online" if health["ok"] else "Offline") + "</span>"

    return f"""
    <h1>AGK Dashboard</h1>
    <div class="grid-2">
        <div class="card">
            <h2>AGK Status</h2>
            <p>Status: {health_badge}</p>
            <p>Models: {len(models)}</p>
            <p>Endpoint: {global_agk.base_url}</p>
        </div>
        <div class="card">
            <h2>Quick Actions</h2>
            <div class="flex">
                <button hx-get="/api/agk/models" hx-target="main">View Models</button>
                <button hx-get="/api/agk/domains" hx-target="main">Domain Routing</button>
            </div>
        </div>
    </div>
    <div class="grid-2">
        <div class="card"><h2>Models ({len(models)})</h2>{models_html}</div>
        <div class="card"><h2>Providers</h2>{provider_html}</div>
    </div>
    """


# --- Models ---

@router.get("/models", response_class=HTMLResponse)
async def list_models():
    models = await global_agk.fetch_models()
    assignments = global_model_config.get_assignments()
    tags = global_model_config.get_tags()

    rows = []
    for m in models:
        tag = tags.get(m.id, "")
        domain_tag = f'<span class="badge badge-blue">{tag}</span>' if tag else ""
        priority = "-"
        for a in assignments:
            if a.get("domain") == tag:
                priority = str(a.get("priority", "-"))
        rows.append([m.id, m.provider, domain_tag, priority])

    html = _table(["Model", "Provider", "Domain", "Priority"], rows)
    return _page(f"Models ({len(models)})", html)


@router.post("/models/priority")
async def set_model_priority(update: ModelPriorityUpdate):
    global_model_config.update_model_priority(update.model_id, update.priority)
    return {"ok": True}


# --- Domain Routing ---

@router.get("/domains", response_class=HTMLResponse)
async def list_domains():
    assignments = global_model_config.get_assignments()
    models = await global_agk.fetch_models()
    model_ids = [m.id for m in models]

    if not assignments:
        assignments = [a.__dict__ for a in ModelAssignment.DEFAULT_DOMAIN_ASSIGNMENTS]
        global_model_config.set_assignments(assignments)

    rows = []
    for a in assignments:
        strategy = a.get("strategy", "single")
        strategy_badge = f'<span class="badge badge-blue">{strategy}</span>'
        rows.append([
            a.get("domain", "?"),
            a.get("primary", "auto") or "auto",
            a.get("parallel", "-") or "-",
            a.get("fallback", "-") or "-",
            strategy_badge,
            f'<button class="small" hx-get="/api/agk/domains/{a["domain"]}/edit" hx-target="#edit-area">Edit</button>',
        ])

    html = _table(["Domain", "Primary", "Parallel", "Fallback", "Strategy", ""], rows)
    html += '<div id="edit-area"></div>'
    return _page("Domain Routing", html)


@router.post("/domains")
async def update_domain(update: DomainAssignmentUpdate):
    global_model_config.update_assignment(
        domain=update.domain,
        primary=update.primary,
        parallel=update.parallel,
        fallback=update.fallback,
        strategy=update.strategy,
    )
    return {"ok": True}


# --- Jobs ---

@router.get("/jobs", response_class=HTMLResponse)
async def list_jobs():
    from superagent.agk_bridge.kanban import global_kanban

    try:
        datasets = await global_agk.get_datasets()
        rankings = await global_agk.get_rankings()
    except Exception:
        datasets = {"message": "Not available"}
        rankings = []

    html = "<div class='card'><h2>Execution Datasets</h2>"
    html += f"<pre>{json.dumps(datasets, indent=2)}</pre></div>"

    if rankings:
        rows = []
        for r in rankings:
            rows.append([
                r.get("profile", r.get("provider", "?")),
                r.get("rank", str(r.get("score", "-"))),
                r.get("count", "-"),
            ])
        html += _page("Provider Rankings", _table(["Profile/Provider", "Score", "Count"], rows))

    summary = global_kanban.task_summary()
    if summary["total"] > 0:
        task_rows = []
        for t in summary["recent"]:
            status_color = "green" if t["status"] == "completed" else "red" if t["status"] == "failed" else "blue"
            badge = '<span class="badge badge-' + status_color + '">' + t["status"] + "</span>"
            task_rows.append([
                t["id"][:16],
                t["goal"][:50],
                badge,
                t["domain"],
            ])
        html += _page(f"Kanban Tasks ({summary['total']})", _table(["ID", "Goal", "Status", "Domain"], task_rows))

    html += """
    <div class="card">
        <h2>New Task</h2>
        <form hx-post="/api/agk/tasks" hx-target="main">
            <div class="flex">
                <input name="goal" placeholder="Task description" style="flex:1">
                <input name="domain" placeholder="domain" value="general" style="width:120px">
                <button type="submit">Submit</button>
            </div>
        </form>
    </div>"""

    return html


@router.post("/tasks")
async def create_kanban_task(goal: str = "", domain: str = "general"):
    from superagent.agk_bridge.kanban import global_kanban

    if not goal.strip():
        return HTMLResponse('<div class="card"><h2>Error</h2><p>Goal is required</p></div>')

    task_id = global_kanban.create_task("web-ui", goal, domain=domain)

    import asyncio
    asyncio.create_task(global_kanban.run_task(task_id))

    return HTMLResponse(f"""<div class="card"><h2>Task Created</h2>
<p>Task <strong>{task_id}</strong> submitted for domain <strong>{domain}</strong>.</p>
<a href="/jobs" hx-get="/api/agk/jobs" hx-target="main">Back to jobs</a></div>""")


# --- GRPO Training ---

@router.get("/training", response_class=HTMLResponse)
async def training_dashboard():
    from superagent.agk_bridge.training import global_trainer

    runs = await global_trainer.list_runs(limit=20)
    if runs:
        rows = []
        for r in runs:
            status_cls = "green" if r["status"] == "completed" else "red" if r["status"] == "failed" else "blue"
            badge = '<span class="badge badge-' + status_cls + '">' + r["status"] + "</span>"
            rows.append([r["id"][:18], str(r["dataset"]), badge, f"{r['duration']:.1f}s"])
        html = _page("Training Runs", _table(["Run ID", "Dataset", "Status", "Duration"], rows))
    else:
        html = "<div class='card'><h2>Training Runs</h2><p>No runs yet.</p></div>"

    html += """
    <div class="card">
        <h2>Start New Training</h2>
        <form hx-post="/api/agk/training/start" hx-target="main">
            <div class="flex">
                <input name="dataset_id" placeholder="dataset id (default: latest)" style="flex:1">
                <input name="epochs" placeholder="epochs" value="5" style="width:80px">
                <button type="submit">Start GRPO Training</button>
            </div>
        </form>
    </div>"""
    return html


@router.post("/training/start")
async def start_training(dataset_id: str = "latest", epochs: str = "5"):
    from superagent.agk_bridge.training import global_trainer

    config = {"num_epochs": int(epochs or 5)}
    run_id = await global_trainer.start_training(dataset_id=dataset_id, config=config)

    return HTMLResponse(f"""<div class="card"><h2>Training Started</h2>
<p>Run <strong>{run_id}</strong> started with dataset <strong>{dataset_id}</strong>.</p>
<a href="/training" hx-get="/api/agk/training" hx-target="main">Back to training</a></div>""")


@router.get("/training/{run_id}", response_class=HTMLResponse)
async def training_status(run_id: str):
    from superagent.agk_bridge.training import global_trainer

    status = await global_trainer.check_status(run_id)
    return _page(f"Training Run: {run_id[:18]}", f"<pre>{json.dumps(status, indent=2)}</pre>")


# --- Memory ---

@router.get("/memory", response_class=HTMLResponse)
async def memory_status():
    from superagent.memory.orchestrator import global_orchestrator
    layers = global_orchestrator.list_layers()

    rows = [[l["name"], str(l["priority"])] for l in layers]
    html = _table(["Memory Layer", "Priority"], rows)
    return _page(f"Memory System ({len(layers)} layers)", html)
