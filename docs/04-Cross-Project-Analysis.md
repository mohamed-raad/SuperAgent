# Cross-Project Analysis

> **Projects:** [[01-Hermes-Agent]] | [[02-Odysseus]] | [[03-OpenClaw]]
> **Purpose:** Compare architectures, identify patterns, and find opportunities

---

## Architectural Comparison

### Agent Core Pattern

All three implement the same fundamental agent loop:

```
┌─────────────────────────────────────────────────────────┐
│                    AGENT LOOP                           │
│                                                         │
│  User Input → System Prompt → LLM Call → Tool Dispatch  │
│       ↑                                        │        │
│       └────────── Result ← Execute ←───────────┘        │
│                                                         │
└─────────────────────────────────────────────────────────┘
```

| Aspect | Hermes | Odysseus | OpenClaw |
|--------|--------|----------|----------|
| Loop impl | `run_agent.py` | `web_server.py` | `agent-core` package |
| Max iterations | 90 (configurable) | Unlimited | Configurable |
| Streaming | Yes | Yes | Yes |
| Context compression | Auto at 50% | None | Via plugins |
| Budget tracking | Yes | No | Yes |

### Tool System Comparison

| Aspect | Hermes | Odysseus | OpenClaw |
|--------|--------|----------|----------|
| Registration | Auto-discovery (`registry.py`) | Manual | Plugin SDK |
| Count | 95 files, 30+ toolsets | ~15 tools | 148 extensions |
| Format | Python functions | Python functions | TypeScript plugins |
| Extensibility | Skills + plugins | MCP servers | Extension SDK |
| Approval workflow | Yes (human-in-loop) | No | Yes (approval workflow) |

### Memory & Persistence

| Aspect | Hermes | Odysseus | OpenClaw |
|--------|--------|----------|----------|
| Primary DB | SQLite WAL + FTS5 | SQLite (SQLAlchemy) | SQLite (better-sqlite3) |
| Vector store | None built-in | ChromaDB | sqlite-vec + LanceDB |
| Full-text search | FTS5 | FTS5 | SQLite FTS |
| Embeddings | None | fastembed (ONNX) | Via memory plugins |
| Personality | SOUL.md | Config-based | SOUL.md |
| Cross-session | Yes | Yes | Yes |

### Messaging / Channels

| Aspect | Hermes | Odysseus | OpenClaw |
|--------|--------|----------|----------|
| Platforms | 20+ | Email (IMAP/SMTP) | 30+ |
| Protocol | Platform-specific adapters | IMAP/SMTP/CalDAV | Plugin-based adapters |
| Session mgmt | Per-user, per-channel | Per-user | Per-conversation |
| Streaming | Platform-dependent | WebSocket | Progressive delivery |
| Group chat | Yes (mention gating) | N/A | Yes (mention gating) |

### Plugin / Extension System

| Aspect | Hermes | Odysseus | OpenClaw |
|--------|--------|----------|----------|
| Architecture | Directory-based plugins | MCP servers | npm packages |
| Discovery | `PluginManager` class | Manual registration | Extension registry |
| Hook points | 10+ lifecycle hooks | MCP tool protocol | Plugin SDK hooks |
| Count | 20 plugin dirs | 4 MCP servers | 148 extensions |
| Hot reload | No | No | Config-driven |

---

## Common Patterns

### 1. SQLite as Universal Store
All three use SQLite as their primary persistence layer:
- **Hermes:** WAL mode + FTS5 for session search
- **Odysseus:** SQLAlchemy ORM for structured queries
- **OpenClaw:** better-sqlite3 + Kysely query builder

### 2. OpenAI-Compatible API
All three target OpenAI's chat completions format:
- **Hermes:** `openai` Python SDK directly
- **Odysseus:** `httpx` raw HTTP calls
- **OpenClaw:** Provider abstraction with OpenAI as one of 28 providers

### 3. Docker Deployment
All three support containerized deployment:
- **Hermes:** Dockerfile + docker-compose + s6-overlay
- **Odysseus:** Docker Compose (4 services)
- **OpenClaw:** 4-stage Dockerfile + Fly.io + Render

### 4. Streaming Responses
All three support streaming LLM responses:
- **Hermes:** SSE via `run_agent.py`
- **Odysseus:** WebSocket via FastAPI
- **OpenClaw:** Progressive draft streaming

### 5. Slash Commands
Both Hermes and OpenClaw implement slash command systems:
- **Hermes:** 60+ commands in `commands.py`
- **OpenClaw:** Plugin-based command registration

---

## Unique Capabilities

### Hermes Only
- **Skill self-improvement** — Creates skills from experience, auto-archives stale ones
- **Trajectory compression** — Compresses conversations for model training data
- **Batch runner** — Parallel prompt processing for data generation
- **ACP adapter** — VS Code/Zed/JetBrains integration
- **Electron desktop app** — Cross-platform desktop client
- **Credential pool** — Multi-key load balancing for API providers

### Odysseus Only
- **Email automation** — IMAP/SMTP with intelligent routing
- **Living document editor** — Real-time collaborative editing
- **CalDAV calendar** — Full calendar integration
- **CalDAV sync** — External calendar server sync
- **2FA authentication** — TOTP two-factor auth
- **SearXNG integration** — Self-hosted search engine
- **ntfy push notifications** — Self-hosted push service

### OpenClaw Only
- **28 LLM providers** — Broadest provider support
- **30+ channel plugins** — Most messaging platform support
- **Plugin SDK** — Type-safe extension API
- **Agent SDK** — Programmatic agent creation
- **WebSocket RPC gateway** — Real-time gateway protocol
- **macOS auto-update** — Sparkle appcast
- **Fly.io / Render deployment** — One-click cloud deploy
- **OpenTelemetry** — Distributed tracing
- **Prometheus metrics** — Monitoring integration

---

## Synergy Opportunities

### 1. Hermes + OpenClaw: Best-of-Both Agent Platform
```
Hermes: Skill self-improvement + Trajectory compression
    ↓
OpenClaw: Plugin SDK + Multi-provider + Multi-channel
    ↓
Result: Self-improving agent with 28 providers and 30+ channels
```

### 2. Odysseus + OpenClaw: Productivity Gateway
```
Odysseus: Email + Calendar + Document RAG
    ↓
OpenClaw: Gateway + Plugins + Deployment
    ↓
Result: Productivity-focused agent gateway with email/calendar
```

### 3. All Three: Enterprise Agent Orchestrator
```
Hermes: Agent core + Skill learning + Batch processing
Odysseus: Email + Calendar + RAG + Dashboard
OpenClaw: Plugin SDK + Multi-channel + Type safety + Deployment
    ↓
Result: Enterprise-grade agent platform with all capabilities
```

### 4. Training Pipeline
```
Hermes: Trajectory compression + Batch runner
    ↓
Generate training data from agent interactions
    ↓
Fine-tune models for specific use cases
    ↓
Deploy via OpenClaw's provider abstraction
```

### 5. Self-Improving Email Agent
```
Odysseus: Email tools + RAG
    ↓
Hermes: Skill learning from email patterns
    ↓
OpenClaw: Deploy as multi-channel agent
    ↓
Result: Email agent that improves its own automation
```

---

## Technology Stack Overlap

| Technology | Hermes | Odysseus | OpenClaw |
|------------|--------|----------|----------|
| Python | Yes | Yes | No |
| TypeScript | Yes (UI) | No | Yes (core) |
| SQLite | Yes | Yes | Yes |
| FastAPI | Yes | Yes | No |
| Docker | Yes | Yes | Yes |
| OpenAI SDK | Yes | No (httpx) | Yes |
| ChromaDB | No | Yes | No |
| Playwright | Yes | No | Yes |
| Zod | No | No | Yes |
| Vitest | No | No | Yes |
| pytest | Yes | Yes | No |

---

#tags #cross-project #analysis #architecture #patterns #synergy #comparison
