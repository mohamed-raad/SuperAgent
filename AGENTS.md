# SuperAgent — Unified AI Agent

**Mission:** Build one unified Python agent from everything — hermes-agent's agent loop + skill learning, odysseus's email/calendar/RAG, openclaw's channel ecosystem (ported to Python), and AGK's multi-model orchestration. No more fragmented multi-project overhead.

## Strategy

- **Python-first, no translation waste.** hermes-agent and odysseus are already Python — absorb them directly. openclaw's channel adapters and plugin SDK get ported to Python (single translation cost, maximum reuse).
- **AGK is the brains of model orchestration.** It replaces single-LLM overhead with intelligent multi-model routing (BrainRouter, 7 execution strategies, tiered failover, GRPO self-optimization). It spawns kanban sub-agents with per-task model selection.
- **Memory is composed from 4 inspirations** — Graphify knowledge graph, Obsidian Wiki vault, LLM Wiki prior-knowledge cache, MiMo-Code orchestrator — on top of hermes SQLite FTS5 and odysseus ChromaDB vector search.
- **NVIDIA NIM** provides image gen, video gen, OCR, TTS, and heavy reasoning through AGK's provider layer.
- **AGK control panel** — web UI for managing model lists, priority, domain assignments, job queue, live monitoring.

## Project Map (existing — preserved until migration)

These 4 projects are the source material. They are read-only references during the build phase; do NOT modify them for the unified agent.

## Project Map

| Project | Lang | Package Manager | Entry Point | Test Command |
|---------|------|-----------------|-------------|--------------|
| `hermes-agent/` | Python 3.11-3.13 | uv | `hermes_cli.main:main` | `scripts/run_tests.sh` |
| `openclaw/` | TypeScript (ESM, strict) | pnpm | `pnpm openclaw ...` | `pnpm test <path>` |
| `odysseus/` | Python 3.14+ | pip/uv | `docker compose up` or `python launcher.py` | `pytest` |
| `AGK/` | TypeScript (ESM) | npm | `node dist/main.js` | `npm test` |

## Project Boundaries — What Each Does

- **hermes-agent** — Self-improving personal AI agent (Nous Research). CLI + TUI + Electron + 20+ messaging platforms. Creates skills from experience. Python core, TypeScript TUI/Electron.
- **openclaw** — Multi-channel AI gateway with 148+ extensions (plugins). TypeScript monorepo with 21 internal packages. Channels: WhatsApp, Telegram, Discord, Slack, Signal, 30+ more.
- **odysseus** — Self-hosted AI workspace. Email (IMAP/SMTP), CalDAV calendar, document RAG (ChromaDB), web dashboard (SPA). Simpler, email-focused.
- **AGK** — Autonomous Gateway Kernel. Multi-provider LLM orchestration with BrainRouter, 7 execution strategies, GRPO training pipeline. Providers: Cerebras, Gemini, Mistral, NVIDIA NIM (image gen, video gen, OCR, TTS, heavy reasoning).

## Critical Rules Per Project

### hermes-agent
- **Prompt caching is sacred.** Never mutate past context mid-conversation. The only exception is context compression.
- **Core is a narrow waist.** New model tools are expensive (sent every API call). Prefer: extend existing → CLI+skill → service-gated tool → plugin → MCP server → new core tool (last resort). See "The Footprint Ladder" in its AGENTS.md.
- **Use `scripts/run_tests.sh`**, never raw `pytest`. The script enforces CI-parity (unsets credentials, TZ=UTC, locale C.UTF-8, subprocess isolation).
- **Profile-safe paths:** Use `get_hermes_home()` from `hermes_constants`, never hardcode `~/.hermes`.
- **`.env` is for secrets only.** Behavioral settings go in `config.yaml`.
- **Dependencies are exact-pinned** (`==X.Y.Z`) in `pyproject.toml`. Bump pin + regenerate `uv.lock` with `uv lock`.
- **Plugins MUST NOT modify core files.** Expand the generic plugin surface instead.

### openclaw
- **Node 22.19+ required; Node 24 recommended.** Keep both Node + Bun paths working.
- **Install:** `pnpm install`. **Build:** `pnpm build`. **CLI:** `pnpm openclaw ...` or `pnpm dev`.
- **Tests:** `pnpm test <path>` (Vitest). Never raw `vitest` (starts watch mode). Extension tests: `pnpm test extensions/<id>`.
- **Typecheck:** `tsgo` lanes only (`pnpm tsgo*`). Never add `tsc --noEmit`.
- **Formatter:** `oxfmt`, not Prettier. Use `pnpm format:*` wrappers.
- **Lint:** `pnpm lint:*` or `scripts/run-oxlint.mjs`.
- **Commit:** `scripts/committer "<msg>" <file...>`.
- **SQLite only** for runtime state. No JSON/JSONL sidecar files for app state.
- **Plugin prod code:** no core `src/**`, no other plugin `src/**`. Use `openclaw/plugin-sdk/*` barrels.
- **Config/env bar is high.** Prove existing behavior can't solve it before adding new config options.
- **Storage:** shared state DB (`state/openclaw.sqlite`), per-agent DB (`agents/<id>/agent/openclaw-agent.sqlite`).
- **`main`: no merge commits.** Rebase on latest `origin/main` before push.

### odysseus
- **Docker-first:** `docker compose up -d --build` starts all 4 services (odysseus, chromadb, searxng, ntfy).
- **First admin password** is printed in `docker compose logs odysseus`.
- **Dev branch is `dev`** (gets changes first); `main` is curated.
- **Python 3.14+** — check `pyproject.toml` for current version.
- **PyInstaller bundling:** `Odysseus.spec` bundles the app for standalone distribution.
- **Test markers:** `area_security`, `area_routes`, `area_services`, `area_cli`, `area_js`, `area_helpers`, `area_unit`, `slow`.
- **AGPL-3.0 license** (different from the MIT-licensed hermes-agent and openclaw).

### AGK
- **BrainRouter** uses Gemini 3.1 Flash-Lite to analyze every prompt and pick the optimal provider + model + strategy.
- **7 execution strategies:** single, parallel, consensus, debate, planner→workers, reviewer, tree-of-thought.
- **Tiered failover:** primary → parallel → fallback provider per profile.
- **Cerebras clause** — Cerebras used ONLY for coding (5 RPM budget).
- **NVIDIA NIM** handles image gen, video gen, OCR, TTS, and heavy reasoning.
- **GRPO training pipeline** self-optimizes routing decisions from execution history.
- **Preprocessing:** Graphify knowledge graph (406 nodes), per-request entity parsing, LLM-Wiki prior-work lookup.
- **Deterministic router** — never let an LLM make infrastructure decisions.
- **No hardcoded model lists** — `ModelDiscoveryScheduler` calls provider `models()` on startup + cron.
- **Single public API** — `POST /v1/chat/completions`, model must be `"Autonomous-Gateway-Kernel"`.

## Cross-Project Relationships

All four implement the same agent loop pattern: `User → System Prompt → LLM Call → Tool Calls → Execute → Loop`. They share:
- **SQLite** as primary persistence
- **OpenAI-compatible** LLM API format
- **Docker** deployment support
- **Streaming** responses

They do NOT currently share code, dependencies, or build artifacts — the unified agent will change this.

## When Working Across Projects

- Read the project-specific `AGENTS.md` before editing that project (each has one with detailed rules).
- Never run hermes-agent tests from the openclaw directory or vice versa.
- The `docs/` folder at the root contains Obsidian-compatible analysis docs, not project docs.
- Each project's `README.md` is the source of truth for setup instructions.
- **Build phase rule:** Do NOT modify any source file in `hermes-agent/`, `odysseus/`, `openclaw/`, or `AGK/` — these are source material, read-only during migration.

## Reference Docs

Detailed per-project analysis lives in `docs/`:
- `docs/00-SuperAgent-Master-Index.md` — Overview and comparison
- `docs/01-Hermes-Agent.md` — Hermes file map, routes, IPC, behaviours
- `docs/02-Odysseus.md` — Odysseus file map, routes, IPC, behaviours
- `docs/03-OpenClaw.md` — OpenClaw file map, routes, IPC, behaviours
- `docs/04-Cross-Project-Analysis.md` — Architecture comparison
- `docs/05-Unified-Design-Opportunities.md` — Combined project ideas
