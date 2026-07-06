# Odysseus

> **Type:** Self-hosted AI assistant | **Language:** Python
> **Path:** `odysseus/`
> **Size:** ~30k LOC | **Architecture:** Monolith

---

## Purpose

A **self-hosted AI assistant** with strong email automation, document RAG, calendar integration, and a polished web dashboard. Focused on personal productivity rather than multi-platform messaging.

---

## Structure

```
odysseus/
├── launcher.py               # Main entry point
├── requirements.txt          # Python dependencies
├── requirements-optional.txt # Optional dependencies
├── pyproject.toml            # Pytest config
├── package.json              # npm devDependency (bombadil)
│
├── web_server.py             # FastAPI web server + all routes
├── tools/                    # Tool implementations
│   ├── email_tool.py         # IMAP/SMTP email operations
│   ├── calendar_tool.py      # CalDAV calendar integration
│   ├── document_tool.py      # Document RAG (ChromaDB)
│   ├── note_tool.py          # Notes and todo management
│   ├── web_search.py         # Web search (SearXNG)
│   ├── browser_tool.py       # Web page fetching
│   ├── image_gen.py          # Image generation
│   ├── memory_tool.py        # Memory operations
│   └── ...
│
├── mcp_servers/              # MCP server implementations
│   ├── email_server.py       # Email as MCP tools (~2,197 lines)
│   ├── memory_server.py      # Memory CRUD as MCP tools
│   ├── rag_server.py         # Document RAG as MCP tools
│   └── image_gen_server.py   # Image generation as MCP tool
│
├── static/                   # SPA frontend
│   ├── index.html            # SPA shell
│   ├── login.html            # Authentication
│   ├── style.css             # ~36,653 lines of CSS
│   ├── app.js                # Main bootstrap (~4,090 lines)
│   └── js/
│       ├── chat.js           # Chat panel (~4,985 lines)
│       ├── document.js       # Living document editor (~9,776 lines)
│       ├── notes.js          # Notes and todo (~5,124 lines)
│       ├── emailInbox.js     # Email inbox panel
│       ├── calendar.js       # Calendar view
│       ├── gallery.js        # Image gallery
│       ├── cookbook.js        # Model management dashboard
│       ├── settings.js       # Admin and user settings (~5,266 lines)
│       ├── tasks.js          # Scheduled task management
│       └── slashCommands.js  # In-chat slash command palette (~6,498 lines)
│
├── scripts/                  # CLI utilities
│   ├── odysseus              # Master CLI dispatcher
│   ├── odysseus-mail         # Email operations
│   ├── odysseus-cookbook      # Model download/serve
│   ├── odysseus-backup       # Export/import data
│   ├── odysseus-memory       # Memory management
│   ├── odysseus-notes        # Notes operations
│   └── diffusion_server.py   # Standalone image diffusion server
│
├── config/
│   └── searxng/settings.yml  # SearXNG search engine config
│
├── docker/                   # Docker support
│   ├── entrypoint.sh         # PUID/PGID drop, CUDA_HOME setup
│   ├── gpu.nvidia.yml        # NVIDIA device overlay
│   ├── gpu.amd.yml           # AMD ROCm device overlay
│   └── host-docker.yml       # Docker socket mount
│
├── docker-compose.yml        # 4 services: odysseus, chromadb, searxng, ntfy
├── Dockerfile                # Multi-stage build
├── Odysseus.spec             # PyInstaller bundle config
├── odysseus-ui.service       # systemd unit file
│
├── tests/                    # Pytest suite
└── .github/workflows/        # CI pipelines
```

---

## Routes

### Web Dashboard (FastAPI — `web_server.py`)

#### Chat
- `POST /api/chat` — Send message, get streaming response
- `GET /api/chat/history` — Message history
- `DELETE /api/chat/history` — Clear history

#### Email
- `GET /api/email/inbox` — List inbox messages
- `GET /api/email/message/<id>` — Read specific email
- `POST /api/email/send` — Send email
- `POST /api/email/search` — Search emails
- `GET /api/email/folders` — List email folders
- `POST /api/email/move` — Move email between folders
- `POST /api/email/delete` — Delete email
- `POST /api/email/mark-read` — Mark as read/unread

#### Documents
- `POST /api/documents/upload` — Upload document for RAG
- `GET /api/documents/list` — List uploaded documents
- `DELETE /api/documents/<id>` — Delete document
- `POST /api/documents/query` — Query document context

#### Notes
- `GET /api/notes` — List all notes
- `POST /api/notes` — Create note
- `PUT /api/notes/<id>` — Update note
- `DELETE /api/notes/<id>` — Delete note

#### Calendar
- `GET /api/calendar/events` — List events
- `POST /api/calendar/events` — Create event
- `PUT /api/calendar/events/<id>` — Update event
- `DELETE /api/calendar/events/<id>` — Delete event

#### Settings
- `GET /api/settings` — Get settings
- `PUT /api/settings` — Update settings
- `GET /api/models` — List available models
- `POST /api/models/download` — Download model

#### Tasks
- `GET /api/tasks` — List scheduled tasks
- `POST /api/tasks` — Create task
- `PUT /api/tasks/<id>` — Update task
- `DELETE /api/tasks/<id>` — Delete task

#### Gallery
- `GET /api/gallery` — List generated images
- `GET /api/gallery/<id>` — Get specific image
- `POST /api/generate` — Generate image

#### Auth
- `POST /api/auth/login` — Login (bcrypt)
- `POST /api/auth/setup-2fa` — Setup TOTP 2FA
- `POST /api/auth/verify-2fa` — Verify TOTP code
- `GET /api/auth/status` — Auth status

---

## IPC Mechanisms

| Mechanism | Where | Description |
|-----------|-------|-------------|
| HTTP (FastAPI) | `web_server.py` | All client-server communication |
| ChromaDB HTTP | `requirements.txt` | Vector database client-server |
| IMAP/SMTP | `email_tool.py` | Email protocol connections |
| CalDAV | `calendar_tool.py` | Calendar protocol connections |
| MCP stdio | `mcp_servers/` | Model Context Protocol servers |
| SearXNG HTTP | `web_search.py` | Search engine API |
| ntfy HTTP | `docker-compose.yml` | Push notification service |
| WebSocket | `web_server.py` | Streaming chat responses |

---

## Behaviours & Flows

### Core Chat Flow
```
User input (web dashboard) → POST /api/chat
  → LLM API call (streaming) → Tool calls?
    → Execute tool → Append result → Continue streaming
  → No tool calls? → Stream response to client
```

### Email Automation Flow
```
Email arrives (IMAP polling) → Parse message
  → Extract intent → Route to appropriate tool
  → Execute action (reply, forward, schedule, etc.)
  → Update email status
```

### Document RAG Flow
```
Document upload → Extract text (PDF, DOCX, etc.)
  → Chunk text → Embed (fastembed ONNX)
  → Store in ChromaDB → Queryable by agent
```

### Calendar Integration Flow
```
Create/update event → CalDAV protocol
  → Sync with external calendar server
  → Recurrence expansion (python-dateutil)
  → Notify via ntfy push
```

### Image Generation Flow
```
User request → POST /api/generate
  → Diffusion server (diffusion_server.py)
  → Generate image → Store in gallery
  → Return to user
```

### Memory Flow
```
Agent interaction → Extract facts
  → Store in memory (SQLite + ChromaDB vectors)
  → Retrieve relevant context on future queries
  → FTS5 full-text search
```

---

## Key Files

| File | Purpose |
|------|---------|
| `launcher.py` | Main entry point — starts web server |
| `web_server.py` | **All routes** — FastAPI app, API endpoints, static file serving |
| `tools/email_tool.py` | IMAP/SMTP email operations |
| `tools/calendar_tool.py` | CalDAV calendar integration |
| `tools/document_tool.py` | Document upload, chunking, RAG queries |
| `tools/note_tool.py` | Notes and todo management |
| `tools/web_search.py` | SearXNG web search |
| `tools/browser_tool.py` | Web page fetching |
| `tools/image_gen.py` | Image generation |
| `tools/memory_tool.py` | Memory operations |
| `mcp_servers/email_server.py` | Email as MCP tools (~2,197 lines) |
| `mcp_servers/memory_server.py` | Memory CRUD as MCP tools |
| `mcp_servers/rag_server.py` | Document RAG as MCP tools |
| `static/app.js` | Main SPA bootstrap |
| `static/js/chat.js` | Chat panel UI |
| `static/js/document.js` | Living document editor |
| `static/js/emailInbox.js` | Email inbox panel |
| `scripts/odysseus` | Master CLI dispatcher |

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Language | Python 3.14+ |
| Web Framework | FastAPI + Uvicorn |
| Database | SQLite (SQLAlchemy) + ChromaDB |
| Embeddings | fastembed (ONNX, local) |
| LLM | httpx (OpenAI-compatible API) |
| Email | IMAP/SMTP (built-in) |
| Calendar | CalDAV protocol |
| Search | SearXNG |
| PDF | PyMuPDF, pypdf |
| Office | markitdown (DOCX, PPTX, XLSX) |
| Auth | bcrypt + TOTP 2FA |
| Encryption | Fernet (cryptography) |
| PDF Generation | PyInstaller (Odysseus.spec) |
| Container | Docker Compose (4 services) |
| Frontend | Vanilla JS SPA |

---

## Config

| File | Purpose |
|------|---------|
| `.env.example` | 50+ env vars (LLM hosts, API keys, SearXNG, ChromaDB, auth, GPU) |
| `pyproject.toml` | Pytest config |
| `package.json` | npm devDependency (bombadil) |
| `config/searxng/settings.yml` | Search engine config |
| `docker-compose.yml` | 4 services: odysseus, chromadb, searxng, ntfy |
| `Dockerfile` | Multi-stage: realesrgan wheel + python:3.14-slim |
| `Odysseus.spec` | PyInstaller bundle config |
| `odysseus-ui.service` | systemd unit file |

---

#tags #odysseus #python #ai-assistant #email-automation #rag #calendav #self-hosted
