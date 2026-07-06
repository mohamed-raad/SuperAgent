# AGK System — Full Specification

**Date:** 2026-07-05
**Status:** Draft
**Scope:** Three-part system upgrade — enhanced routing, local preprocessing, self-optimizing training

---

## [S1] Problem

The current AGK router works but has three limitations:
1. The BrainRouter uses a flat routing decision (profile + provider list) without decomposing complex tasks into sub-graphs
2. Every request sends raw text to providers, wasting tokens on repetitive context
3. The router doesn't learn from past executions — routing decisions are static

## [S2] Solution Overview

Four-layer bottom-up implementation:

```
Layer 4: GRPO Training Pipeline (self-optimizing routing)
    ↓ learns from
Layer 3: Enhanced BrainRouter (task graphs, structured output)
    ↓ consumes
Layer 2: Local Preprocessing (Graphify AST + LLM-Wiki)
    ↓ built on
Layer 1: Current Foundation (providers, routing, strategies) [EXISTS]
```

Each layer is independently testable. Layer 1 is already working (32 tests passing).

---

## [S3] Layer 2 — Local Preprocessing

### [S3.1] Graphify AST Parser

**Module:** `src/preprocessing/GraphifyParser.ts`

**Purpose:** Extract structural entities from code/markdown before sending to LLMs. Reduces token volume by up to 80% for code-heavy requests.

**Interface:**
```typescript
interface GraphNode {
  id: string;
  type: "function" | "class" | "interface" | "variable" | "import" | "section";
  name: string;
  content: string;
  start_line: number;
  end_line: number;
}

interface GraphEdge {
  from: string;
  to: string;
  type: "calls" | "imports" | "extends" | "contains" | "references";
}

interface ParsedGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  language: string;
  token_estimate: number;
}

class GraphifyParser {
  parse(content: string, language: string): ParsedGraph;
  extractRelevantNodes(graph: ParsedGraph, query: string): GraphNode[];
  serializeSubgraph(nodes: GraphNode[], edges: GraphEdge[]): string;
}
```

**Implementation:**
- Use `tree-sitter` with language grammars (TypeScript, Python, JavaScript, markdown)
- Parse AST → extract named entities (functions, classes, interfaces)
- Build dependency graph from imports, calls, extends relationships
- `extractRelevantNodes` does keyword matching to find relevant subgraph
- `serializeSubgraph` produces a compact text representation for LLM consumption

**Dependencies:** `tree-sitter`, `tree-sitter-typescript`, `tree-sitter-python`, `tree-sitter-javascript`

### [S3.2] LLM-Wiki Knowledge Base

**Module:** `src/preprocessing/LLMWiki.ts`

**Purpose:** Compounding markdown knowledge store. Successful completions are committed as wiki entries. Future similar requests retrieve prior work instead of re-reasoning.

**Interface:**
```typescript
interface WikiEntry {
  id: string;
  topic: string;
  domain: string;
  content: string;
  created_at: number;
  last_accessed: number;
  access_count: number;
  confidence: number;
}

class LLMWiki {
  search(query: string, limit?: number): WikiEntry[];
  commit(entry: Omit<WikiEntry, "id" | "created_at" | "last_accessed" | "access_count">): WikiEntry;
  getRelevantContext(query: string, max_tokens?: number): string;
  prune(max_age_days?: number): number;
}
```

**Implementation:**
- Markdown files stored in `data/wiki/` directory
- Each entry is a `.md` file with YAML frontmatter (topic, domain, confidence)
- Search uses BM25 text matching over markdown bodies
- `getRelevantContext` concatenates top matches up to token limit
- `commit` triggered after successful coding pipeline completion
- `prune` removes entries older than N days

**Storage:** `data/wiki/<domain>/<topic-slug>.md`

### [S3.3] Integration with BrainRouter

The BrainRouter calls preprocessing before building its prompt:

```typescript
// In BrainRouter.buildPrompt():
const graph = graphifyParser.parse(userPrompt, detectedLanguage);
const wikiContext = llmWiki.getRelevantContext(userPrompt, 2000);
const compactPrompt = graphifyParser.serializeSubgraph(
  graphifyParser.extractRelevantNodes(graph, userPrompt),
  graph.edges
);
// Use compactPrompt + wikiContext instead of raw userPrompt
```

---

## [S4] Layer 3 — Enhanced BrainRouter

### [S4.1] Task Graph Decomposition

The BrainRouter now decomposes complex prompts into a task graph before routing.

**New type:** `TaskGraph`
```typescript
interface TaskNode {
  id: string;
  description: string;
  dependencies: string[];  // node IDs this depends on
  profile: PipelineProfile;
  strategy: ExecutionStrategy;
  provider_candidates: Array<{ provider: string; model: string; reason: string }>;
  priority: number;  // 0 = highest
}

interface TaskGraph {
  nodes: TaskNode[];
  edges: Array<{ from: string; to: string; type: "dependency" | "data_flow" }>;
  estimated_total_tokens: number;
  parallel_groups: string[][];  // nodes that can run simultaneously
}
```

### [S4.2] Enhanced Routing Decision

The BrainRouter returns a `TaskGraph` instead of a flat provider list:

```typescript
interface EnhancedBrainDecision {
  task_graph: TaskGraph;
  context_slices: string[];  // wiki references, graph node IDs
  reasoning: string;
  estimated_latency_ms: number;
  estimated_cost: number;
}
```

### [S4.3] BrainRouter Prompt Upgrade

The system prompt for Gemini 3.1 Flash-Lite is upgraded to include:
- Task graph decomposition instructions
- Provider capability matrix with real-time health data
- Structured JSON output schema
- Cerebras 5 RPM constraint
- Recursive dependency resolution rules

### [S4.4] ExecutionEngine Integration

The ExecutionEngine processes the task graph:

```typescript
// Topological sort → execute parallel groups → merge results
const groups = topologicalSort(taskGraph);
for (const group of groups) {
  const results = await Promise.all(
    group.map(node => routeWithTiers(node, node.provider_candidates))
  );
  // Feed results as context to dependent nodes
}
```

---

## [S5] Layer 4 — GRPO Training Pipeline

### [S5.1] Mutation Engine

**Module:** `src/training/MutationEngine.ts`

Generates hard-prompt variations from existing execution records.

```typescript
interface MutatedPrompt {
  original_id: string;
  mutated_content: string;
  mutation_type: "edge_case" | "constraint" | "noise" | "complexity";
  difficulty_score: number;
}

class MutationEngine {
  mutate(record: ExecutionRecord, count?: number): MutatedPrompt[];
  generatePopulation(prompts: MutatedPrompt[], strategies: ExecutionStrategy[]): RoutingVariant[];
}
```

### [S5.2] Reward Scorer

**Module:** `src/training/RewardScorer.ts`

Multi-dimensional reward function for GRPO.

```typescript
interface RewardResult {
  r_func: number;      // 0 or 1 — functional correctness
  r_eff: number;       // inverse(time × cost)
  r_sync: number;      // 0 or 1 — format compliance
  combined: number;    // weighted sum
}

class RewardScorer {
  score(output: string, expected: string, metrics: { latency_ms: number; tokens: number; cost: number }): RewardResult;
}
```

**Scoring rules:**
- R_func: AST parse success + regex validation against expected pattern
- R_eff: `1 / (wall_clock_seconds × total_tokens / 1000)`
- R_sync: Checks for gateway metadata leaks, valid JSON structure

### [S5.3] GRPO Updater

**Module:** `src/training/GRPOUpdater.ts`

Group Relative Policy Optimization for routing decisions.

```typescript
interface RoutingCandidate {
  strategy: ExecutionStrategy;
  providers: Array<{ provider: string; model: string }>;
  reward: RewardResult;
  relative_advantage: number;
}

class GRPOUpdater {
  updateGroup(candidates: RoutingCandidate[]): RoutingUpdate;
  computeAdvantages(rewards: RewardResult[]): number[];
}

interface RoutingUpdate {
  strategy_adjustments: Record<PipelineProfile, ExecutionStrategy>;
  provider_weight_deltas: Record<string, Record<string, number>>;
  confidence_threshold_adjustments: Record<PipelineProfile, number>;
}
```

**Algorithm:**
1. For each prompt, generate N ≥ 4 routing variants
2. Execute all variants through the router
3. Score each with RewardScorer
4. Compute relative advantages: `R̃_i = (R_i - μ) / σ`
5. Update routing weights proportional to advantages
6. Persist updates to `data/training/routing_updates.jsonl`

### [S5.4] NES Optimizer

**Module:** `src/training/NESOptimizer.ts`

Natural Evolution Strategies for LoadBalancer parameter tuning.

```typescript
interface GatewayParams {
  quota_weight: number;
  latency_weight: number;
  queue_depth_weight: number;
  capability_weight: number;
  cooldown_threshold_ms: number;
  max_retries: number;
}

class NESOptimizer {
  evolve(params: GatewayParams, eval_fn: (p: GatewayParams) => number): GatewayParams;
  private mutate(params: GatewayParams, sigma: number): GatewayParams;
  private evaluatePopulation(population: GatewayParams[], eval_fn: (p: GatewayParams) => number): number[];
}
```

### [S5.5] Training Orchestrator

**Module:** `src/training/TrainingOrchestrator.ts`

Coordinates the full training loop.

```typescript
class TrainingOrchestrator {
  async runCycle(): Promise<TrainingReport>;
  // 1. Sample execution records from TelemetryLedger
  // 2. Generate mutated prompts (MutationEngine)
  // 3. Execute variants through router
  // 4. Score results (RewardScorer)
  // 5. Update routing weights (GRPOUpdater)
  // 6. Evolve parameters (NESOptimizer)
  // 7. Commit results to training log
}
```

**Schedule:** Runs on cron (default: daily at 03:00 UTC), configurable via `TRAINING_INTERVAL_MS`.

---

## [S6] File Map

```
src/
  preprocessing/
    GraphifyParser.ts        # tree-sitter AST extraction
    LLMWiki.ts               # markdown knowledge base
    index.ts
  training/
    MutationEngine.ts        # hard-prompt generation
    RewardScorer.ts          # R_func, R_eff, R_sync
    GRPOUpdater.ts           # relative advantage scoring
    NESOptimizer.ts          # parameter evolution
    TrainingOrchestrator.ts  # coordinates full cycle
    index.ts
  router/
    BrainRouter.ts           # ENHANCED with task graph
    TaskGraph.ts             # NEW: graph decomposition types
  types/
    router.ts                # ENHANCED with TaskGraph types
data/
  wiki/                      # LLM-Wiki storage
  training/                  # training logs and updates
```

## [S7] New Dependencies

```json
{
  "tree-sitter": "^0.22.0",
  "tree-sitter-typescript": "^0.21.0",
  "tree-sitter-python": "^0.21.0",
  "tree-sitter-javascript": "^0.21.0"
}
```

## [S8] Phased Implementation Order

1. **Phase 1 (Layer 2):** GraphifyParser + LLMWiki + integration with BrainRouter
2. **Phase 2 (Layer 3):** Task graph types + enhanced BrainRouter prompt + ExecutionEngine DAG processing
3. **Phase 3 (Layer 4):** MutationEngine + RewardScorer + GRPOUpdater + NESOptimizer + TrainingOrchestrator
4. **Phase 4:** End-to-end testing + tuning

## [S9] Testing Strategy

- Unit tests for each new module
- Integration tests against running server (existing pattern)
- Training pipeline tested with synthetic execution records
- GraphifyParser tested with sample code files
- LLMWiki tested with read/write/search cycles

## [S10] Success Criteria

- GraphifyParser reduces token count by ≥50% for code requests
- LLMWiki retrieves relevant prior work for ≥70% of repeated domain queries
- Enhanced BrainRouter produces valid task graphs for complex prompts
- GRPO pipeline completes a full training cycle without errors
- NES optimizer converges (reward improves over 10+ generations)
- All existing 32 tests continue passing
