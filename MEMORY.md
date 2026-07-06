# SuperAgent — Unified Memory System

Six layers composed from 4 inspirations + 2 existing stores, orchestrated into one coherent memory stack.

## Architecture

```
User Request
     ↓
MiMo-Code Memory Orchestrator
     ├─ ranks memory layers by relevance
     ├─ merges context from active layers
     └─ injects into system prompt
          │
          ├── Graphify (knowledge graph)
          ├── Obsidian Wiki Vault (structured wiki)
          ├── LLM Wiki Cache (prior-knowledge)
          ├── hermes SQLite FTS5 (session search)
          └── odysseus ChromaDB (vector similarity)
```

## Memory Layers

| Layer | Source | Storage | Role |
|-------|--------|---------|------|
| **Graph Store** | [Graphify](https://github.com/Graphify-Labs/graphify) | JSON graph (406-node) | Codebase entity graph, semantic relationships |
| **Wiki Vault** | [Obsidian Wiki](https://github.com/ar9av/obsidian-wiki) | Markdown vault (`memory/wiki/`) | Structured wiki with claims, evidence, dashboards |
| **LLM Wiki** | [LLM Wiki](https://github.com/nashsu/llm_wiki) | Markdown (`data/wiki/`) | Cached routing decisions, prior work lookup |
| **Session Search** | hermes-agent | SQLite FTS5 (`state.db`) | Full-text search across all past conversations |
| **Vector Store** | odysseus | ChromaDB | Semantic similarity search for documents + facts |
| **Memory Orchestrator** | [MiMo-Code](https://github.com/XiaomiMiMo/MiMo-Code) | Python orchestrator | Ranks, merges, and injects memory layers per request |

## How It Works

### 1. Orchestrator (MiMo-Code pattern)
- On each request, evaluates which memory layers are relevant
- Runs sub-queries against active layers in parallel
- Merges results, deduplicates, ranks by relevance score
- Injects compact summaries into the system prompt (frozen snapshot pattern)

### 2. Graph Store (Graphify)
- Parses codebase into a knowledge graph on startup + cron refresh
- Nodes: files, functions, classes, imports, config keys, API endpoints
- Edges: calls, extends, imports, configures, defines
- Per-request entity extraction enriches the graph lookup

### 3. Wiki Vault (Obsidian Wiki)
- Curated wiki pages with structured frontmatter
- Claims: fact statements with source attribution
- Evidence: supporting references per claim
- Dashboards: auto-generated aggregate views
- Contradiction and freshness tracking built-in

### 4. LLM Wiki Cache
- Prior-knowledge entries from past routing decisions
- Domain-specific knowledge (coding patterns, reasoning strategies)
- Markdown files organized by profile (coding, reasoning, research, etc.)

### 5. Session Search (hermes SQLite FTS5)
- All CLI and gateway sessions stored in SQLite with FULLTEXT search
- Queries return actual messages — no LLM summarization
- Instant scroll forward/backward inside past sessions

### 6. Vector Store (odysseus ChromaDB)
- Document embeddings for RAG
- Email index, calendar entries, project documents
- Hybrid search: vector similarity + keyword matching

## Integration Points

| System | Integrates With | Method |
|--------|----------------|--------|
| AGK BrainRouter | Graph Store + LLM Wiki | Pre-processing pipeline before routing decision |
| AGK Training | All layers | Execution history feeds GRPO optimization |
| Agent System Prompt | Memory Orchestrator | Frozen snapshot injection at session start |
| Tool Execution | Session Search + Vector Store | On-demand queries during agent tool calls |
| Web Dashboard | All layers | Memory viewer, graph visualization, wiki editor |

## Layer Priority (Orchestrator Default)

1. Session Search — most recent, highest precision
2. Vector Store — semantic matches for current context
3. Graph Store — entity relationships for codebase work
4. Wiki Vault — curated knowledge for common tasks
5. LLM Wiki — prior routing decisions (only for AGK routing)

Priority is configurable per agent profile.

## Capacity Management

| Layer | Default Budget | Notes |
|-------|---------------|-------|
| Session Search | Unlimited (on-demand) | FTS5 queries, ~20ms |
| Vector Store | Unlimited (on-demand) | ChromaDB queries |
| Graph Store | ~500 nodes (in-memory) | Cached for request lifecycle |
| Wiki Vault | 12,000 chars injected | Truncated per-file; remainder on-demand |
| LLM Wiki | 8,000 chars injected | Prioritized by domain relevance |
| System Prompt Injection | ~3,000 chars total | Compact summaries from orchestrator |
