# Autonomous Gateway Kernel (AGK)

A deterministic, multi-provider LLM router that intelligently coordinates Cerebras, Gemini, Mistral, and Nvidia NIM to outperform monolithic frontier models.

---

## What AGK Does

Instead of sending every request to one expensive model, AGK:

1. **Analyzes** each prompt with Gemini 3.1 Flash-Lite (the routing brain)
2. **Selects** the optimal provider, model, and execution strategy
3. **Routes** to the best provider for each subtask
4. **Falls back** automatically if a provider fails
5. **Learns** from execution history via GRPO training pipeline

---

## Providers & Models

| Provider | Speed | Use Case |
|----------|-------|----------|
| **Cerebras** | ~3000 tok/s | Ultra-fast coding (5 RPM only) |
| **Gemini** | Fast | Routing brain, reasoning, agent tasks |
| **Mistral** | Fast | Writing, coding, multimodal |
| **Nvidia NIM** | Varies | Heavy reasoning, tool calling, code |

### Models by Domain

**Coding (generation, validation, debugging):**
- `z-ai/glm-5.2` — primary generator
- `minimaxai/minimax-m3` — secondary generator
- `gpt-oss-120b` (Cerebras) — ultra-speed fallback
- `qwen/qwen3-coder-480b-a35b-instruct` — code specialist
- `codestral-latest` (Mistral) — code validator
- `gemma-4-31b` (Gemini) — code validator

**Reasoning:**
- `gemini-3.1-flash-lite` — primary
- `nvidia/nemotron-3-ultra-550b-a55b` — heavy reasoning
- `mistral-medium-latest` — general reasoning

**Research:**
- `gemini-3.1-flash-lite` — primary
- `mistral-medium-latest` — parallel
- `deepseek-ai/deepseek-v4-pro` — fallback

**Writing:**
- `mistral-medium-latest` — primary
- `gemini-3.1-flash-lite` — parallel

**Agent / Tool Calling:**
- `gemini-3.1-flash-lite` — primary planner
- `nvidia/nemotron-3-ultra-550b-a55b` — heavy agent
- `gemma-4-31b` — validator

**Architecture / Planning:**
- `gemini-3.1-flash-lite` — primary
- `mistral-medium-latest` — parallel
- `nvidia/nemotron-3-ultra-550b-a55b` — fallback

---

## API Endpoints

### OpenAI Format (OpenClaw, Hermes, Cursor, etc.)

```
POST /v1/chat/completions
POST /chat/completions
```

```json
{
  "model": "AGK",
  "messages": [{"role": "user", "content": "Hello"}],
  "stream": false
}
```

### Anthropic Format (Claude Code)

```
POST /v1/messages
POST /messages
```

```json
{
  "model": "agk",
  "max_tokens": 1024,
  "messages": [{"role": "user", "content": "Hello"}],
  "stream": false
}
```

### Streaming (SSE)

Set `"stream": true` in either format for Server-Sent Events.

### Other Endpoints

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/health` | GET | Server health check |
| `/health/providers` | GET | Provider status and token usage |
| `/v1/models` | GET | List available models |
| `/datasets` | GET | Execution dataset stats |
| `/datasets/export` | GET | Export dataset as JSONL |
| `/datasets/rankings` | GET | Provider rankings by profile |

---

## Client Configuration

### Claude Code

```bash
claude --settings '{"env":{"ANTHROPIC_BASE_URL":"http://localhost:8080","ANTHROPIC_AUTH_TOKEN":"agk","ANTHROPIC_API_KEY":"","CLAUDE_CODE_ATTRIBUTION_HEADER":"0","CLAUDE_CODE_ENABLE_TELEMETRY":"0"}}' --model agk/agk --bare --exclude-dynamic-system-prompt-sections
```

Or use the batch script: `start-agk-claude.bat`

### OpenClaw / Hermes / Other OpenAI-compatible clients

Set base URL to `http://localhost:8080`, model to `AGK`.

---

## Execution Strategies

| Strategy | When Used | How It Works |
|----------|-----------|--------------|
| **Single** | Simple requests | One provider handles everything |
| **Parallel** | Multiple perspectives | Multiple providers run simultaneously |
| **Consensus** | High-stakes output | Two providers run, outputs merged |
| **Debate** | Refinement | Generate → critique → revise loop |
| **Planner→Workers** | Complex multi-step | Planner breaks task, workers execute |
| **Reviewer** | Code review | Generate → validate → correct |
| **Tree of Thought** | Deep reasoning | Three reasoning branches, merged |

---

## Architecture

```
User Request
    ↓
BrainRouter (Gemini 3.1 Flash-Lite)
    ├── Graphify knowledge graph (406 nodes, 989 edges)
    ├── Per-request entity parsing
    └── LLM-Wiki prior work lookup
    ↓
BrainRoutingDecision {profile, strategy, providers}
    ↓
ExecutionEngine (dispatches strategy)
    ↓
RouterEngine.routeWithTiers()
    ├── Tier 0: Primary provider
    ├── Tier 1: Parallel provider
    └── Tier 2: Fallback provider
    ↓
Provider Adapter (validates model, truncates messages, sends to API)
    ↓
Response (OpenAI or Anthropic format)
```

---

## Configuration (.env)

Models are organized by domain with priority numbering. Lower number = higher priority. Reorder lines to change priority.

```
# Coding models (generation, validation, debugging)
CODING_1_PROVIDER=nvidia
CODING_1_MODEL=z-ai/glm-5.2
CODING_2_PROVIDER=nvidia
CODING_2_MODEL=minimaxai/minimax-m3

# Reasoning models
REASONING_1_PROVIDER=gemini
REASONING_1_MODEL=gemini-3.1-flash-lite
...
```

---

## Setup

```bash
npm install
npm run build
```

### Environment Variables (.env)

```
GEMINI_API_KEY=your_key
NVIDIA_API_KEY=your_key
MISTRAL_API_KEY=your_key
CEREBRAS_API_KEY=your_key
PORT=8080
```

### Run

```bash
npm start          # Production
npm run dev        # Development (watch mode)
```

### Build Knowledge Graph

```bash
graphify . --backend gemini
```

---

## Key Features

- **BrainRouter**: Gemini analyzes every prompt, picks optimal routing
- **Graphify**: 406-node knowledge graph of your codebase
- **Per-request parsing**: Entity extraction from individual prompts
- **LLM-Wiki**: Caches successful routing decisions
- **Role prompts**: Each pipeline stage gets its own system prompt
- **Message truncation**: Prevents token limit overflows
- **Model validation**: Adapters validate model names against known lists
- **Gateway model stripping**: "AGK" never reaches provider APIs
- **SSE streaming**: Both OpenAI and Anthropic formats
- **Token usage display**: Real-time progress bars in console
- **Training pipeline**: GRPO + NES for self-optimizing routing

---

## Testing

```bash
npm test                                          # Unit tests (22 passing)
npx vitest run src/__tests__/server.test.ts        # Server integration (21 tests)
```

---

## File Structure

```
src/
├── api/
│   ├── HTTPServer.ts          # HTTP server with OpenAI + Anthropic + SSE endpoints
│   └── OpenAICompatibleAPI.ts # OpenAI format handler
├── engine/
│   ├── ExecutionEngine.ts     # Strategy dispatch with role prompts
│   ├── CodingPipeline.ts      # Generation → Validation → Optimization
│   └── RolePrompts.ts         # System prompts per role
├── router/
│   ├── BrainRouter.ts         # Gemini routing intelligence
│   ├── RouterEngine.ts        # Tiered provider routing
│   ├── LoadBalancer.ts        # Cost-based provider selection
│   └── RetryPolicy.ts         # Exponential backoff
├── preprocessing/
│   ├── GraphifyClient.ts      # System-wide knowledge graph reader
│   ├── GraphifyParser.ts      # Per-request entity extraction
│   └── LLMWiki.ts             # Markdown knowledge base
├── training/
│   ├── MutationEngine.ts      # Hard-prompt generation
│   ├── RewardScorer.ts        # R_func, R_eff, R_sync
│   ├── GRPOUpdater.ts         # Relative advantage scoring
│   ├── NESOptimizer.ts        # Parameter evolution
│   └── TrainingOrchestrator.ts # Full training cycle
├── providers/
│   ├── cerebras/              # Cerebras adapter
│   ├── gemini/                # Gemini adapter
│   ├── mistral/               # Mistral adapter
│   ├── nvidia/                # Nvidia NIM adapter
│   └── truncateMessages.ts    # Message size limiter
├── state/
│   ├── StateTracker.ts        # Provider health tracking
│   ├── TelemetryLedger.ts     # Execution history
│   ├── CacheService.ts        # TTL cache
│   └── TokenDisplay.ts        # Real-time token usage display
├── confidence/
│   └── ConfidenceEngine.ts    # S_conf scoring
├── consensus/
│   ├── ConsensusEngine.ts     # Output merging
│   └── DualBrainController.ts # Gemini + Gemma negotiation
├── profiles/
│   └── PipelineProfiles.ts    # 6 configurable profiles
├── registry/
│   ├── CapabilityRegistry.ts  # Model capability scores
│   └── ModelDiscoveryScheduler.ts # Dynamic model discovery
├── events/
│   └── EventBus.ts            # Decoupled event emitter
├── dataset/
│   ├── DatasetRecorder.ts     # Execution recording
│   └── DatasetService.ts      # Dataset queries
└── types/
    ├── chat.ts                # ChatInput, ChatOutput
    ├── router.ts              # RouterRequest, TaskGraph, BrainRoutingDecision
    └── provider.ts            # ProviderAdapter interface
```
