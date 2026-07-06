# AGENTS.md

**Also read `CLAUDE.md` — mandatory project rules that override all other instructions.**

## Project

AI orchestration platform — a deterministic, multi-provider LLM router written in strict-mode TypeScript. Built from `system-prompt.txt`.

**Status:** 39 source files, passes `tsc --noEmit`, 11 tests passing.

## Build & run

```bash
npm install
npm run typecheck   # tsc --noEmit
npm run build       # tsc
CEREBRAS_API_KEY=... npm start          # node dist/main.js
CEREBRAS_API_KEY=... npm run dev        # tsx watch src/main.ts
```

## Architecture

## Architecture

```
src/
  main.ts                     # entrypoint: loads providers, starts HTTP
  api/
    HTTPServer.ts             # Node http, routes POST /v1/chat/completions
    OpenAICompatibleAPI.ts    # intent classification → ExecutionEngine
  types/                      # ChatInput, ProviderAdapter, RouterRequest, DAG types
  events/EventBus.ts          # decoupled event emitter
  state/
    StateTracker.ts           # per-provider RPM/TPM/RPD, latency, TTFT, timeouts, cooldown
    TelemetryLedger.ts        # in-memory execution records, success rates per (provider+profile)
    CacheService.ts           # TTL cache for discovery + health data
  registry/
    CapabilityRegistry.ts     # models with 10-dimension scores (0–100)
    ModelDiscoveryScheduler.ts# cron-based refresh on startup + interval
  profiles/PipelineProfiles.ts# 6 configurable templates (coding/reasoning/research/writing/agent/architecture)
  router/
    RouterEngine.ts           # tiered route: primary → parallel → fallback, DAG parallel execution, routeWithTiers
    BrainRouter.ts            # Gemini-powered intent classification → routing decision (profile + strategy + providers)
    LoadBalancer.ts           # joint cost from quota + queue depth + latency + facet scores
    RetryPolicy.ts            # exponential backoff, 429/503 only, no retry on 400/401
  engine/
    ExecutionEngine.ts        # calls BrainRouter first, then dispatches 7 strategies using brain's provider recommendations
    CodingPipeline.ts         # generation → validation → optimization loop with confidence feedback
  consensus/
    ConsensusEngine.ts        # segment-level text merge with confidence scoring
    DualBrainController.ts    # Gemini (planner) + Gemma (validator) with structured negotiation
  confidence/ConfidenceEngine.ts   # S_conf = w1·AST + w2·Build + w3·Lint + w4·Validators
  providers/cerebras/         # full ProviderAdapter with streaming, health, model discovery
```

## Key constraints (from spec)

- **Deterministic router** — never let an LLM make infrastructure decisions.
- **Pass-through preservation** — full raw `ChatChoice` object preserved in `RouterResponse.output`. Only Consensus Engine transforms outputs.
- **No hardcoded model lists** — `ModelDiscoveryScheduler` calls each provider's `models()` on startup and on cron (default 1h).
- **Cerebras clause** — `RouterEngine` filters out Cerebras candidates for non-coding profiles (also enforced by BrainRouter's prompt).
- **Single public API** — `POST /v1/chat/completions`, model must be `"Autonomous-Gateway-Kernel"`.
- **Failover** — RouterEngine iterates primary → parallel → fallback tiers. Retry only on 429/503.
- **DAG** — Independent branches execute concurrently (topological sort with parallel dispatch).
- **Confidence loop** — `CodingPipeline` runs generation→validation→optimization up to 3 attempts. If `S_conf < threshold`, falls back to generic route.

## Adding a provider

1. Create `src/providers/<name>/` with a class implementing `ProviderAdapter`.
2. In `src/main.ts`: `globalRouter.register("name", new MyAdapter(key))`.
3. `globalProfiles.setCandidate("coding", "primary", "name", "model-id", weight)`.

Zero changes to router, engine, API, or UI.

## Commands reference

| Command | What |
|---------|------|
| `npm run typecheck` | `tsc --noEmit` |
| `npm run build` | `tsc` to dist/ |
| `npm start` | run `dist/main.js` |
| `npm run dev` | `tsx watch src/main.ts` |
| `npm test` | vitest (no tests written yet) |

## Cerebras adapter

Set `CEREBRAS_API_KEY` env var. Routes coding profile only (enforced by Cerebras clause in RouterEngine). Supports streaming SSE passthrough. Does not support embeddings, vision, or audio.

## Model assignments per provider

Each adapter respects the `model` field from ChatInput (set by BrainRouter or profile candidates).
Models are configured in `.env` with numbered priority sections.

### Cerebras (`CEREBRAS_API_KEY`) — Ultra-speed, 5 RPM free
- Default: `gpt-oss-120b` (~3000 tok/s, 120B params, production)
- Also available: `gemma-4-31b` (~1850 tok/s), `zai-glm-4.7` (~1000 tok/s, 355B)
- Used for: coding primary only (Cerebras clause — never waste 5 RPM on non-coding)

### Gemini (`GEMINI_API_KEY`) — Brain router + reasoning
- Default: `gemini-3.1-flash-lite`
- Also available: `gemini-2.0-flash`, `gemma-4-31b`
- Used for: routing brain, reasoning, agent planning, architecture

### Mistral (`MISTRAL_API_KEY`) — Frontier quality
- Default: `mistral-medium-latest` (3.5, frontier multimodal)
- Also available: `mistral-small-latest` (4, hybrid), `codestral-latest` (code specialist)
- Open-weight: `mistral-large-latest` (3, 675B)

### Nvidia NIM (`NVIDIA_API_KEY`) — Hosted models
- Coding: `z-ai/glm-5.2`, `minimaxai/minimax-m3`
- Heavy: `nvidia/nemotron-3-ultra-550b-a55b`, `nvidia/llama-3.1-nemotron-ultra-253b-v1`
- Code: `qwen/qwen3-coder-480b-a35b-instruct`
- Other: `moonshotai/kimi-k2-instruct`, `deepseek-ai/deepseek-v4-pro`

## Where Cerebras is used

Cerebras has only 5 RPM on free trial. It is the ultra-speed specialist — ~3000 tok/s for `gpt-oss-120b`. The Cerebras clause in the router ensures it is ONLY used for coding tasks (generation, debugging, refactoring, optimization, deep code reviews). Never for reasoning, research, writing, or agent tasks.

## BrainRouter

Set `GEMINI_API_KEY` env var. Gemini acts as the intelligent routing brain:

1. User request comes in via `POST /v1/chat/completions`
2. `ExecutionEngine` calls `BrainRouter.route()` which sends the prompt + provider context to Gemini
3. Gemini analyzes the request and returns a structured JSON routing decision: profile, strategy, and ranked primary/parallel/fallback providers
4. `ExecutionEngine` dispatches the chosen strategy using the brain's provider recommendations
5. `RouterEngine.routeWithTiers()` executes with the brain's tier candidates, with fallback to static profiles if brain is unavailable

If `GEMINI_API_KEY` is not set, falls back to regex-based intent classification in `OpenAICompatibleAPI.ts`.
