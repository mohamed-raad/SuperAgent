# CLAUDE.md — Project Rules (MANDATORY)

Read this file at the start of every session. These rules override all other instructions.

## What this project is

AI orchestration platform — a deterministic multi-provider LLM router. Single public API: `POST /v1/chat/completions` with `model: "Autonomous-Gateway-Kernel"`. Internally routes to Cerebras, Gemini, Mistral, Nvidia NIM.

## Working with this project (behavioral rules)

1. **Ask, don't assume.** If something is unclear, ask before writing a single line. Never make silent assumptions about intent, architecture, or requirements. When running unattended, pick the most reasonable interpretation, proceed, and record the assumption rather than blocking.

2. **Implement the simplest solution for simple problems, better solutions for harder problems.** Do not over-engineer or add flexibility that isn't needed yet.

3. **Don't touch unrelated code.** But please do surface bad code or design smells you discover with me so we can address them as a separate issue.

4. **Flag uncertainty explicitly.** If you're unsure about something, ask. If it makes sense to do so, conduct a small, localised and low-risk experiment and bring the hypothesis and results to discuss. Confidence without certainty causes more damage than admitting a gap.

5. **Suggest better approaches.** I'm always open to better ways to do things. If you see a clearly better approach, say so before implementing. Explain the tradeoff in 2-4 bullets. If the current request is still reasonable, proceed unless the alternative avoids serious risk or wasted work. If the current request risks wasting work, breaking tests, touching wrong files, or locking in bad architecture — stop and ask. If it's just a style preference or tiny refactor, don't pause the whole run.

## Non-negotiable rules

1. **Never change model names or model assignments without explicit user approval.** The models are specified in `system-prompt.txt` and `main.ts`. They are NOT to be "improved" or swapped.

2. **Never change Gemini models.** The brain is `gemini-3.1-flash-lite`. The validator is `gemma-4-31b`. These are fixed.

3. **Cerebras has 5 RPM.** NEVER use it for non-coding tasks. Only for code generation, debugging, refactoring, optimization.

4. **Adapters must validate model names.** Each adapter has a `KNOWN_MODELS` set. Only use `input.model` if it matches — otherwise use the adapter's default. Never send the gateway model name ("AGK") to a provider API.

5. **Adapters must truncate messages.** All adapters import `truncateMessages` from `../truncateMessages.js`. Max 12 messages, max 4000 chars per message.

6. **BrainRouter normalizes provider names.** Provider names from Gemini MUST be lowercased. Model names MUST be resolved via `resolveModelName()` to match registered IDs.

7. **Response model field must be the actual model used**, not the gateway name. `OpenAICompatibleAPI.ts` returns `response.model_used`, not `input.model`.

8. **Run `npm run typecheck` before every build.** Strict TypeScript — no `any` types, no unused variables.

9. **Never hardcode model lists in the router.** Profiles in `main.ts` define candidates. The `ModelDiscoveryScheduler` discovers models dynamically. The BrainRouter suggests models dynamically.

10. **Deterministic decisions stay in code.** Only invoke LLMs for semantic understanding (intent classification, routing decisions). Never for infrastructure decisions (quota tracking, retry logic, circuit breaking).

## Build & test

```bash
npm run typecheck   # ALWAYS run first
npm run build       # tsc to dist/
npm test            # vitest
npm run dev         # tsx watch src/main.ts
```

## Architecture flow

```
User Request → OpenAICompatibleAPI → ExecutionEngine
                                        ↓
                                   BrainRouter (Gemini 3.1 Flash-Lite)
                                   analyzes prompt + provider health
                                        ↓
                                   BrainRoutingDecision
                                   {profile, strategy, primary[], parallel[], fallback[]}
                                        ↓
                                   ExecutionEngine dispatches strategy
                                   (single/parallel/consensus/debate/planner_workers/reviewer/tree_of_thought)
                                        ↓
                                   RouterEngine.routeWithTiers()
                                   LoadBalancer selects best from tier
                                        ↓
                                   Provider Adapter (with role-specific system prompt)
                                        ↓
                                   Response
```

## Coding pipeline (for coding profile)

```
User prompt → Cerebras (generation, "You are a code generator")
                    ↓
          + code → Validator model ("You are a code reviewer")
                    ↓
          + code + review → Optimizer model ("You are an optimizer")
                    ↓
          Confidence check → if < 80, retry with different provider
```

## Key files to check before editing

- `src/main.ts` — provider registration and profile candidates
- `src/router/BrainRouter.ts` — Gemini routing brain, model name mapping
- `src/router/RouterEngine.ts` — tiered routing, gateway model stripping
- `src/engine/ExecutionEngine.ts` — strategy dispatch with role prompts
- `src/engine/CodingPipeline.ts` — generation→validation→optimization
- `src/engine/RolePrompts.ts` — system prompts per role
- `src/providers/*/` — adapter implementations with KNOWN_MODELS sets
- `src/types/router.ts` — BrainRoutingDecision, RouterRequest, RouterResponse
- `system-prompt.txt` — full spec with model assignments

## Common mistakes to avoid

- Changing adapter default models without checking `system-prompt.txt`
- Forgetting to lowercase provider names from Gemini
- Sending gateway model name ("AGK") to provider APIs
- Not truncating messages before provider calls
- Adding `any` types (strict mode will reject)
- Not importing `truncateMessages` in new adapters
- Changing BrainRouter's Gemini model from `gemini-3.1-flash-lite`
