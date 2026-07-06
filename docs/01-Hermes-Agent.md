# Hermes Agent

> **Author:** Nous Research | **Version:** 0.18.0 | **License:** MIT
> **Language:** Python 3.11-3.13 + TypeScript (TUI/Electron)
> **Path:** `hermes-agent/`
> **Size:** ~120k LOC | **Tests:** ~17k tests in ~900 files

---

## Purpose

A **self-improving personal AI agent** that runs the same core across CLI, TUI, Electron desktop, web dashboard, and 20+ messaging platforms. It creates skills from experience and improves them during use.

---

## Structure

```
hermes-agent/
├── run_agent.py              # AIAgent class - core conversation loop
├── model_tools.py            # Tool orchestration, handle_function_call()
├── toolsets.py               # Toolset definitions, _HERMES_CORE_TOOLS
├── cli.py                    # HermesCLI class - interactive CLI
├── hermes                    # CLI launcher script (entry point)
├── hermes_bootstrap.py       # Windows UTF-8 bootstrap
├── hermes_constants.py       # get_hermes_home(), path helpers
├── hermes_state.py           # SessionDB - SQLite (FTS5 search)
├── hermes_logging.py         # Centralized logging
├── hermes_time.py            # Timezone-aware clock
├── utils.py                  # Atomic JSON/YAML writes
├── batch_runner.py           # Parallel batch processing
├── trajectory_compressor.py  # Trajectory compression for training
├── mcp_serve.py              # MCP server (stdio)
│
├── agent/                    # Agent internals (114 files)
│   ├── conversation_loop.py  # Core API call loop
│   ├── prompt_builder.py     # System prompt construction
│   ├── memory_manager.py     # Memory orchestration
│   ├── context_compressor.py # Context window management
│   ├── skill_commands.py     # Slash commands from skills
│   ├── curator.py            # Background skill maintenance
│   ├── credential_pool.py    # Multi-key credential management
│   ├── transports/           # API wire format adapters
│   └── ... (100+ modules)
│
├── hermes_cli/               # CLI infrastructure (142 files)
│   ├── main.py               # Entry point
│   ├── commands.py           # Slash-command registry
│   ├── config.py             # DEFAULT_CONFIG, loading
│   ├── plugins.py            # PluginManager discovery
│   ├── skin_engine.py        # CLI theming
│   ├── web_server.py         # Dashboard (FastAPI)
│   └── ... (130+ modules)
│
├── tools/                    # Tool implementations (95 files)
│   ├── registry.py           # Auto-discovery & dispatch
│   ├── terminal_tool.py      # Command execution
│   ├── browser_tool.py       # Browser automation
│   ├── file_tools.py         # File read/write/search
│   ├── delegate_tool.py      # Subagent spawning
│   ├── memory_tool.py        # Persistent memory
│   └── environments/         # Terminal backends (local, docker, ssh, modal...)
│
├── gateway/                  # Messaging gateway (41 files)
│   ├── run.py                # Gateway runner
│   ├── session.py            # Session management
│   └── platforms/            # Platform adapters
│
├── plugins/                  # Plugin system (20 dirs)
│   ├── memory/               # Memory providers
│   ├── model-providers/      # Inference backends
│   ├── kanban/               # Multi-agent board
│   └── image_gen/            # Image generation
│
├── skills/                   # Built-in skills (18 categories)
├── ui-tui/                   # Ink (React) terminal UI
├── tui_gateway/              # Python JSON-RPC backend for TUI
├── acp_adapter/              # ACP server for editors
├── cron/                     # Scheduler
├── tests/                    # Pytest suite
└── docker/                   # Docker support files
```

---

## Routes

### Web Dashboard (FastAPI)
- `GET /api/pty` — WebSocket PTY for embedded TUI
- REST endpoints for sessions, config, tools

### API Server (OpenAI-compatible)
- `POST /v1/chat/completions` — OpenAI-compatible chat endpoint
- `GET /v1/models` — List available models

### Gateway Slash Commands (~60+ commands)
| Command | Description |
|---------|-------------|
| `/new`, `/reset` | Start fresh conversation |
| `/model [provider:model]` | Change model |
| `/personality [name]` | Set personality |
| `/retry`, `/undo` | Retry/undo last turn |
| `/compress`, `/usage` | Context management |
| `/skills`, `/<skill>` | Load/browse skills |
| `/cron` | Manage scheduled tasks |
| `/history`, `/resume` | Session management |
| `/delegate` | Spawn subagent |
| `/stop` | Interrupt current work |

---

## IPC Mechanisms

| Mechanism | Where | Description |
|-----------|-------|-------------|
| JSON-RPC over stdio | `tui_gateway/server.py` | TUI backend-frontend communication |
| SQLite WAL | `hermes_state.py` | Cross-process session/message persistence |
| WebSocket | `tui_gateway/ws.py` | Desktop/web transport |
| PTY pipes | `hermes_cli/pty_bridge.py` | Dashboard embedded TUI |
| MCP stdio | `mcp_serve.py` | MCP server protocol |
| ACP stdio | `acp_adapter/server.py` | Agent Client Protocol for editors |
| Plugin hooks | `hermes_cli/plugins.py` | `pre_tool_call`, `post_tool_call`, `on_session_start` |
| Event callbacks | `run_agent.py` | Stream deltas, tool progress, status, approval |

---

## Behaviours & Flows

### Core Agent Loop
```
User input → System prompt construction → API call (streaming)
  → Tool calls? → handle_function_call() → Execute tool → Append result → Loop
  → No tool calls? → Return response to user
```

### Conversation Lifecycle
1. **Session creation** — UUID-based session IDs, SQLite persistence
2. **Context loading** — System prompt + SOUL.md + skills + memory + context files
3. **Tool loop** — Up to 90 iterations (configurable), budget tracking
4. **Compression** — Auto-compresses at 50% context limit
5. **Session save** — Full message history persisted to SQLite

### Delegation Flow
1. Parent calls `delegate_task` tool
2. Child subagent spawned with isolated context + terminal
3. Child executes independently, returns summary
4. Parent receives result and continues

### Gateway Flow
1. Platform adapter receives message
2. Session routing (per-user, per-channel)
3. Slash command dispatch OR agent prompt
4. Agent processes and responds
5. Message delivered back to platform

### Skill Learning Flow
1. Agent completes complex task
2. Nudge reminder to create skill (every 15 tool iterations)
3. Agent writes SKILL.md + scripts
4. Curator monitors usage, auto-archives stale skills

### Cron Flow
1. `cronjob` tool or `hermes cron add` creates schedule
2. Scheduler fires at configured interval
3. Cron session spawned (isolated, skip_memory=True)
4. Result delivered to configured platform/channel

---

## Key Files

| File | Purpose |
|------|---------|
| `run_agent.py` | **AIAgent class** — core conversation loop, tool dispatch, API calls |
| `model_tools.py` | Tool orchestration — `handle_function_call()`, `get_tool_definitions()` |
| `toolsets.py` | Toolset compositions — 30+ presets for different platforms |
| `cli.py` | Interactive CLI — prompt_toolkit TUI, slash command dispatch |
| `hermes_constants.py` | Path helpers — `get_hermes_home()`, profile support |
| `hermes_state.py` | SQLite store — SessionDB, FTS5 search, WAL mode |
| `agent/conversation_loop.py` | Core API call loop with streaming |
| `agent/prompt_builder.py` | System prompt assembly |
| `agent/memory_manager.py` | Memory read/write orchestration |
| `agent/context_compressor.py` | Context window auto-compression |
| `hermes_cli/commands.py` | Central slash-command registry |
| `hermes_cli/config.py` | DEFAULT_CONFIG, config loading/saving |
| `hermes_cli/plugins.py` | PluginManager discovery |
| `gateway/run.py` | Gateway runner — platform dispatch |
| `tools/registry.py` | Tool registration, auto-discovery |
| `tools/terminal_tool.py` | Command execution (local, docker, ssh, modal) |
| `tools/delegate_tool.py` | Subagent spawning |

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Primary | Python 3.11-3.13 |
| TypeScript | UI TUI (Ink/React), Electron, web dashboard |
| LLM SDK | OpenAI Python SDK (OpenAI-compatible) |
| CLI | prompt_toolkit + Rich |
| Desktop | Electron + React + @assistant-ui/react |
| Web | FastAPI + Docusaurus |
| Database | SQLite WAL + FTS5 |
| Browser | Playwright + Browserbase + Camofox |
| TTS/STT | Edge TTS, ElevenLabs, faster-whisper |
| MCP | mcp Python package |
| Docker | Debian trixie + uv + Node 22 + s6-overlay |

---

## Config

| File | Purpose |
|------|---------|
| `pyproject.toml` | Python project metadata, dependencies |
| `package.json` | Node.js workspace root |
| `Dockerfile` | Multi-stage Docker build |
| `.env.example` | Environment variable template (476 lines) |
| `cli-config.yaml.example` | CLI config template (1000+ lines) |
| `.github/workflows/*.yml` | 17 CI workflow files |

---

#tags #hermes-agent #python #ai-agent #nous-research #self-improving #messaging-gateway
