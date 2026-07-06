# SuperAgent Project Ecosystem

> **Folder:** `E:\my apps\SuperAgent`
> **Projects:** 3 | **Total LOC:** ~500k+ | **Languages:** Python, TypeScript
> **Created:** 2026-07-06

---

## Overview

Three AI agent platforms living side-by-side, each taking a different architectural approach to the same goal: **autonomous AI assistants that can use tools, manage memory, connect to messaging platforms, and improve themselves**.

---

## Projects at a Glance

| Aspect | [[01-Hermes-Agent]] | [[02-Odysseus]] | [[03-OpenClaw]] |
|--------|---------------------|-----------------|-----------------|
| **Author** | Nous Research | Independent | Open-source community |
| **Language** | Python | Python | TypeScript |
| **Scale** | ~120k LOC | ~30k LOC | ~350k LOC |
| **Architecture** | Monolith | Monolith | Monorepo (21 packages + 148 plugins) |
| **License** | MIT | MIT | MIT |
| **Primary UI** | CLI/TUI + Electron + Gateway | Web Dashboard (SPA) | CLI + Gateway + Web |
| **Database** | SQLite + FTS5 | SQLite + ChromaDB | SQLite + SQLite-vec |
| **LLM Backend** | OpenAI SDK (any provider) | httpx (OpenAI-compatible) | Multi-provider SDK abstraction |
| **Plugin System** | Yes (20 dirs) | MCP Servers + Scripts | Yes (148 extensions) |
| **Messaging** | 20+ platforms | Email-focused | 30+ platforms |
| **Browser** | Playwright + Browserbase | None | Playwright |
| **Containerization** | Docker + s6-overlay | Docker Compose | Docker + Fly.io + Render |
| **Self-improving** | Yes (skill learning) | No | Yes (plugin SDK) |

---

## How They Compare

### Core Agent Loop
All three follow the same fundamental pattern:
```
User Input → System Prompt → LLM Call → Tool Calls → Execute → Loop
```
- [[01-Hermes-Agent]]: `run_agent.py` → `conversation_loop.py` → `handle_function_call()`
- [[02-Odysseus]]: `launcher.py` → `web_server.py` routes → `tools/` dispatch
- [[03-OpenClaw]]: `agent-core` package → `agent-runtime.ts` → plugin tools

### Tool Systems
- **Hermes**: Auto-discovered via `tools/registry.py`, 95 tool files, 30+ toolset compositions
- **Odysseus**: Simple `tools/` directory, ~15 built-in tools, MCP server extensibility
- **OpenClaw**: Plugin SDK, 148 extensions, TypeScript tool registration

### Memory & Persistence
- **Hermes**: SQLite WAL + FTS5, SOUL.md personality, skill learning loop
- **Odysseus**: SQLite + ChromaDB vectors, email-indexed memory
- **OpenClaw**: SQLite + SQLite-vec, memory plugins (LanceDB, Wiki, Active Memory)

### Messaging / Channels
- **Hermes**: 20+ adapters in `gateway/platforms/` (Telegram, Discord, Slack, WhatsApp, Signal...)
- **Odysseus**: Email-first (IMAP/SMTP), web dashboard as primary interface
- **OpenClaw**: 30+ channel plugins (Telegram, WhatsApp, Discord, Slack, Signal, iMessage, IRC, Teams, Matrix, Line, Nostr...)

### Unique Strengths
- **Hermes**: Skill self-improvement, trajectory compression for training, batch runner
- **Odysseus**: Email automation, CalDAV calendar, RAG documents, living document editor
- **OpenClaw**: Massive plugin ecosystem, TypeScript type safety, provider abstraction, agent SDK

---

## Cross-Project Connections

```mermaid
graph TB
    subgraph SuperAgent
        H[Hermes Agent<br/>Python]
        O[Odysseus<br/>Python]
        C[OpenClaw<br/>TypeScript]
    end
    
    H -->|Same agent loop pattern| C
    H -->|SQLite persistence| O
    O -->|MCP protocol| C
    H -->|Gateway messaging| C
    C -->|Plugin architecture| H
    O -->|Email as tool| H
    C -->|Multi-provider LLM| O
```

---

## What Can We Build From All Three?

### Composable Agent Platform
Combine the best of each:
- **From Hermes**: Self-improving skill system, trajectory compression, batch processing
- **From Odysseus**: Email automation, document RAG, calendar integration, simplicity
- **From OpenClaw**: TypeScript plugin SDK, 148+ extensions, multi-provider abstraction, type-safe tooling

### Potential Projects
1. **Unified Agent Gateway** — OpenClaw's channel plugin system + Hermes's gateway + Odysseus's email
2. **Agent Training Pipeline** — Hermes trajectory compression + batch runner for fine-tuning datasets
3. **Self-Improving Email Agent** — Odysseus email tools + Hermes skill learning + OpenClaw plugin SDK
4. **Cross-Platform Agent Marketplace** — OpenClaw plugin architecture + Hermes skills + shared MCP tools
5. **Enterprise Agent Orchestrator** — All three combined: TypeScript core (OpenClaw) + Python tools (Hermes) + Email/Calendar (Odysseus)

---

## File Navigation

### [[01-Hermes-Agent]]
- [[01-Hermes-Agent#Structure|File Structure]]
- [[01-Hermes-Agent#Routes|Routes & API]]
- [[01-Hermes-Agent#IPC|IPC Mechanisms]]
- [[01-Hermes-Agent#Behaviours|Behaviours & Flows]]
- [[01-Hermes-Agent#Key-Files|Key Files]]

### [[02-Odysseus]]
- [[02-Odysseus#Structure|File Structure]]
- [[02-Odysseus#Routes|Routes & API]]
- [[02-Odysseus#IPC|IPC Mechanisms]]
- [[02-Odysseus#Behaviours|Behaviours & Flows]]
- [[02-Odysseus#Key-Files|Key Files]]

### [[03-OpenClaw]]
- [[03-OpenClaw#Structure|File Structure]]
- [[03-OpenClaw#Routes|Routes & API]]
- [[03-OpenClaw#IPC|IPC Mechanisms]]
- [[03-OpenClaw#Behaviours|Behaviours & Flows]]
- [[03-OpenClaw#Key-Files|Key Files]]

---

#tags #superagent #agent-platform #ai-assistant #overview
