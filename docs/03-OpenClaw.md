# OpenClaw

> **Type:** AI agent gateway platform | **Language:** TypeScript
> **Path:** `openclaw/`
> **Size:** ~350k LOC | **Architecture:** Monorepo (21 packages + 148 plugins)
> **Deployment:** Fly.io, Render, Docker

---

## Purpose

A **full-featured AI agent gateway** with a massive plugin ecosystem, multi-channel messaging, model provider abstraction, and a type-safe TypeScript codebase. Designed for extensibility with 148 extensions covering LLM providers, channels, tools, media, and more.

---

## Structure

```
openclaw/
├── src/                      # Main source
│   ├── index.ts              # Entry point
│   ├── channels/             # Channel implementations
│   │   ├── registry.ts       # Channel ID → implementation mapping
│   │   ├── session.ts        # Per-conversation state
│   │   ├── streaming.ts      # Progressive reply delivery
│   │   ├── draft-stream-loop.ts  # Incremental updates
│   │   ├── typing.ts         # Typing indicators
│   │   └── mention-gating.ts # Group chat response logic
│   │
│   ├── config/               # Configuration system
│   │   ├── config.ts         # Canonical config loader
│   │   ├── schema.ts         # JSON schema (Zod)
│   │   ├── zod-schema.ts     # Zod validation
│   │   ├── io.ts             # Read/write/backup
│   │   ├── defaults.ts       # Default values
│   │   ├── types.ts          # TypeScript interfaces
│   │   └── types/*.ts        # Per-section types
│   │
│   ├── plugin-sdk/           # Public API for extensions (538 entries)
│   │   ├── index.ts          # Main entry
│   │   ├── core.ts           # Fundamental types
│   │   ├── runtime.ts        # Runtime helpers
│   │   ├── channel-runtime.ts
│   │   ├── provider-stream.ts
│   │   ├── agent-runtime.ts
│   │   └── plugin-runtime.ts
│   │
│   └── ...
│
├── packages/                 # 21 internal packages
│   ├── agent-core/           # Agent loop, LLM abstraction, harness, session storage
│   ├── ai/                   # AI provider abstraction layer
│   ├── llm-core/             # LLM types, diagnostics, event streaming
│   ├── gateway-protocol/     # WebSocket RPC schema and versioning
│   ├── gateway-client/       # Client library for gateway connection
│   ├── model-catalog-core/   # Model catalog types, provider IDs
│   ├── media-core/           # MIME types, base64, file handling
│   ├── media-generation-core/  # Image/video/music generation catalog
│   ├── media-understanding-common/  # Vision/video understanding
│   ├── markdown-core/        # Markdown parsing, rendering, code fences
│   ├── normalization-core/   # String/boolean/number coercion
│   ├── acp-core/             # Agent Client Protocol types
│   ├── terminal-core/        # CLI formatting, prompts, progress, ANSI
│   ├── net-policy/           # IP/URL policy, SSRF protection
│   ├── web-content-core/     # Web content extraction
│   ├── speech-core/          # TTS/STT API types
│   ├── memory-host-sdk/      # Memory plugin host interface
│   ├── sdk/                  # Public SDK entry point
│   ├── plugin-package-contract/  # Plugin package validation
│   └── tool-call-repair/     # Tool call format repair
│
├── extensions/               # 148 plugin extensions
│   ├── llm/                  # LLM providers (28)
│   │   ├── openai/
│   │   ├── anthropic/
│   │   ├── anthropic-vertex/
│   │   ├── google/
│   │   ├── groq/
│   │   ├── ollama/
│   │   ├── lmstudio/
│   │   ├── deepseek/
│   │   ├── mistral/
│   │   ├── fireworks/
│   │   ├── together/
│   │   ├── perplexity/
│   │   ├── openrouter/
│   │   ├── nvidia/
│   │   ├── cerebras/
│   │   ├── xai/
│   │   ├── qwen/
│   │   ├── moonshot/
│   │   ├── minimax/
│   │   ├── stepfun/
│   │   ├── novita/
│   │   ├── sglang/
│   │   ├── vllm/
│   │   ├── litellm/
│   │   ├── copilot/
│   │   ├── github-copilot/
│   │   └── codex/
│   │
│   ├── cloud/                # Cloud providers (5)
│   │   ├── amazon-bedrock/
│   │   ├── amazon-bedrock-mantle/
│   │   ├── azure-speech/
│   │   ├── cloudflare-ai-gateway/
│   │   └── vercel-ai-gateway/
│   │
│   ├── channel/              # Messaging channels (30+)
│   │   ├── telegram/
│   │   ├── whatsapp/
│   │   ├── discord/
│   │   ├── slack/
│   │   ├── signal/
│   │   ├── imessage/
│   │   ├── irc/
│   │   ├── msteams/
│   │   ├── matrix/
│   │   ├── feishu/
│   │   ├── line/
│   │   ├── mattermost/
│   │   ├── nextcloud-talk/
│   │   ├── nostr/
│   │   ├── synology-chat/
│   │   ├── tlon/
│   │   ├── twitch/
│   │   ├── zalo/
│   │   ├── qqbot/
│   │   ├── googlechat/
│   │   ├── sms/
│   │   └── google-meet/
│   │
│   ├── tool/                 # Tools & search (8)
│   │   ├── brave/
│   │   ├── exa/
│   │   ├── tavily/
│   │   ├── firecrawl/
│   │   ├── searxng/
│   │   ├── duckduckgo/
│   │   └── web-readability/
│   │
│   ├── media/                # Media extensions (7)
│   │   ├── elevenlabs/
│   │   ├── deepgram/
│   │   ├── azure-speech/
│   │   ├── senseaudio/
│   │   ├── fal/
│   │   ├── pixverse/
│   │   └── runway/
│   │
│   ├── memory/               # Memory systems (4)
│   │   ├── memory-core/
│   │   ├── memory-lancedb/
│   │   ├── memory-wiki/
│   │   └── active-memory/
│   │
│   ├── browser/              # Browser automation
│   │   └── browser/          # Playwright-based
│   │
│   ├── canvas/               # Visual workspace
│   │   └── canvas/
│   │
│   ├── voice/                # Voice extensions
│   │   ├── talk-voice/
│   │   ├── voice-call/
│   │   └── tts-local-cli/
│   │
│   ├── infra/                # Infrastructure
│   │   ├── diagnostics-otel/
│   │   ├── diagnostics-prometheus/
│   │   ├── webhooks/
│   │   ├── openshell/
│   │   ├── device-pair/
│   │   └── bonjour/
│   │
│   ├── coding/               # Coding tools
│   │   ├── codex/
│   │   ├── codex-supervisor/
│   │   ├── kilocode/
│   │   ├── opencode/
│   │   └── opencode-go/
│   │
│   └── other/                # Miscellaneous
│       ├── diffs/
│       ├── logbook/
│       ├── workboard/
│       ├── policy/
│       ├── thread-ownership/
│       ├── document-extract/
│       └── file-transfer/
│
├── skills/                   # 53 bundled skills
│   ├── 1password/
│   ├── apple-notes/
│   ├── apple-reminders/
│   ├── bear-notes/
│   ├── blogwatcher/
│   ├── camsnap/
│   ├── clawhub/
│   ├── coding-agent/
│   ├── diagram-maker/
│   ├── gemini/
│   ├── gh-issues/
│   ├── github/
│   ├── healthcheck/
│   ├── himalaya/
│   ├── imsg/
│   ├── meme-maker/
│   ├── model-usage/
│   ├── nano-pdf/
│   ├── notion/
│   ├── obsidian/
│   ├── openai-whisper/
│   ├── openhue/
│   ├── oracle/
│   ├── peekaboo/
│   ├── session-logs/
│   ├── skill-creator/
│   ├── spotify-player/
│   ├── summarize/
│   ├── taskflow/
│   ├── things-mac/
│   ├── tmux/
│   ├── trello/
│   ├── video-frames/
│   ├── weather/
│   ├── xurl/
│   └── ...
│
├── tests/                    # Vitest test suite
├── docs/                     # Documentation
├── fly.toml                  # Fly.io deployment
├── render.yaml               # Render.com deployment
├── docker-compose.yml        # Docker: gateway + CLI services
├── Dockerfile                # 4-stage build
├── tsconfig.json             # TypeScript config (200+ path aliases)
├── pnpm-workspace.yaml       # Monorepo workspace config
├── tsdown.config.ts          # Build config for packages
├── taxonomy.yaml             # QA scenario taxonomy
└── appcast.xml               # macOS Sparkle auto-update
```

---

## Routes

### Gateway WebSocket RPC (`gateway-protocol`)
- `POST /rpc` — JSON-RPC gateway protocol
- WebSocket connection for real-time agent communication
- Versioned protocol with schema validation

### Channel Endpoints (per-channel)
Each channel plugin exposes its own webhook/API endpoints:
- **Telegram:** Bot API webhooks
- **Discord:** Bot gateway + interactions endpoint
- **Slack:** Socket Mode or Events API
- **WhatsApp:** Baileys (web) or Business API
- **Signal:** signal-cli bridge
- **IRC:** Direct IRC protocol
- **Matrix:** Matrix Client-Server API
- **Teams:** Bot Framework adapter
- **Line:** Line Messaging API
- **Nostr:** WebSocket relay

### Plugin SDK Routes
- Channel setup callbacks
- Provider auth endpoints
- Tool registration APIs
- Approval workflow endpoints
- Media handling routes
- Memory CRUD endpoints

---

## IPC Mechanisms

| Mechanism | Where | Description |
|-----------|-------|-------------|
| WebSocket RPC | `gateway-protocol/` | Gateway ↔ client real-time communication |
| SQLite | `state/openclaw.sqlite` | Shared state database |
| Per-agent SQLite | `agents/<id>/agent/openclaw-agent.sqlite` | Agent-specific state |
| Plugin hooks | `plugin-sdk/` | Channel setup, provider auth, tool registration |
| HTTP webhooks | Channel plugins | Incoming message delivery |
| MCP stdio | Tool extensions | Model Context Protocol |
| ACP stdio | `acp-core/` | Agent Client Protocol for editors |
| OpenTelemetry | `diagnostics-otel/` | Distributed tracing |
| Prometheus | `diagnostics-prometheus/` | Metrics exposition |
| Bonjour/mDNS | `bonjour/` | Service discovery on local network |
| Device Pair | `device-pair/` | Cross-device pairing |

---

## Behaviours & Flows

### Core Agent Flow
```
Channel message received → Channel adapter parses
  → Session lookup/creation → Plugin hooks (on_message)
  → Agent loop (agent-core) → LLM call (provider plugin)
    → Tool calls? → Tool plugin executes → Result → Continue
  → Response → Channel adapter delivers → Streaming reply
```

### Plugin Lifecycle
```
Extension discovered → Plugin SDK initialization
  → Register capabilities (tools, channels, providers)
  → Hook into lifecycle events
  → Runtime execution on matching events
  → Cleanup on shutdown
```

### Multi-Provider Model Routing
```
Request → Model catalog lookup
  → Provider selection (auth profiles, fallbacks)
  → Provider-specific API call (28 LLM providers)
  → Response normalization → Standard format return
```

### Memory System
```
Agent interaction → Memory extraction
  → Embedding (memory-host-sdk) → Vector storage
  → Retrieval on future queries → Context injection
  → Plugins: LanceDB, Wiki, Active Memory
```

### Channel Streaming
```
Agent generates response → draft-stream-loop
  → Progressive updates → Streaming to channel
  → Typing indicators → Final delivery
  → Mention gating (group chats)
```

### Security Pipeline
```
Incoming request → SSRF protection (net-policy)
  → Path traversal guard → CSRF origin check
  → Rate limiting → Plugin approval workflow
  → Execute → Audit log
```

---

## Key Files

| File | Purpose |
|------|---------|
| `src/channels/registry.ts` | Channel ID → implementation mapping |
| `src/channels/session.ts` | Per-conversation state management |
| `src/channels/streaming.ts` | Progressive reply delivery |
| `src/channels/draft-stream-loop.ts` | Incremental update composition |
| `src/channels/mention-gating.ts` | Group chat response logic |
| `src/config/config.ts` | Canonical config loader |
| `src/config/schema.ts` | JSON schema (Zod validation) |
| `src/config/defaults.ts` | Default configuration values |
| `src/plugin-sdk/index.ts` | Plugin SDK main entry |
| `src/plugin-sdk/core.ts` | Fundamental plugin types |
| `src/plugin-sdk/runtime.ts` | Runtime helpers |
| `src/plugin-sdk/agent-runtime.ts` | Agent runtime for plugins |
| `packages/agent-core/` | Agent loop, LLM abstraction |
| `packages/ai/` | AI provider abstraction |
| `packages/llm-core/` | LLM types, diagnostics |
| `packages/gateway-protocol/` | WebSocket RPC schema |
| `packages/net-policy/` | SSRF protection, URL policy |
| `packages/memory-host-sdk/` | Memory plugin host interface |
| `tsdown.config.ts` | Build configuration |

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Language | TypeScript (strict) |
| Runtime | Node.js + Bun |
| Build | tsdown (Rolldown), Vite, esbuild |
| Type Check | @typescript/native-preview (tsgo) |
| Lint | @oxlint |
| Format | oxfmt |
| Test | Vitest + Playwright |
| HTTP | Hono (4.12.25) |
| Schema | Zod + TypeBox |
| Database | better-sqlite3, Kysely, sqlite-vec |
| AI SDKs | @anthropic-ai/sdk, @google/genai, OpenAI SDK |
| Messaging | baileys, grammy, @slack/bolt, discord.js |
| Media | sharp, jimp, playwright-core |
| CLI | commander, @clack/prompts, chalk |
| Telemetry | @opentelemetry/* |
| AWS | Bedrock, S3, Cognito (3.974.27) |
| Deployment | Docker, Fly.io, Render |
| Monorepo | pnpm workspaces |

---

## Config

| File | Purpose |
|------|---------|
| `~/.openclaw/openclaw.json` | Primary runtime config |
| `~/.openclaw/.env` | Environment variables |
| `.env.example` | Env var template |
| `~/.openclaw/workspace/` | Agent workspace (AGENTS.md, SOUL.md, skills/) |
| `state/openclaw.sqlite` | Shared state database |
| `tsconfig.json` | TypeScript (200+ path aliases) |
| `pnpm-workspace.yaml` | Monorepo workspace |
| `tsdown.config.ts` | Build config |
| `fly.toml` | Fly.io deployment |
| `render.yaml` | Render.com deployment |
| `docker-compose.yml` | Docker services |
| `Dockerfile` | 4-stage build |
| `taxonomy.yaml` | QA scenario definitions |
| `appcast.xml` | macOS auto-update feed |

---

#tags #openclaw #typescript #ai-gateway #plugin-ecosystem #multi-channel #monorepo
