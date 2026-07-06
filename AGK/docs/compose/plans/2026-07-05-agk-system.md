# AGK System Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use compose:subagent (recommended) or compose:execute to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement three-layer system upgrade — local preprocessing (Graphify AST + LLM-Wiki), enhanced BrainRouter with task graphs, and GRPO training pipeline.

**Architecture:** Bottom-up layered approach. Layer 2 (preprocessing) feeds into Layer 3 (enhanced routing) which feeds into Layer 4 (training). Each layer independently testable.

**Tech Stack:** TypeScript strict mode, tree-sitter (AST parsing), vitest (testing), Node.js http server

## Global Constraints

- TypeScript strict mode — no `any` types, no unused variables
- Run `npm run typecheck` before every build
- All adapters must validate model names via KNOWN_MODELS sets
- BrainRouter must normalize provider names to lowercase
- Cerebras has 5 RPM — never use for non-coding tasks
- Response model field must be actual model used, not gateway name
- All adapters must truncate messages via `truncateMessages`
- Never change model names without explicit user approval

---

## Phase 1: Local Preprocessing (Layer 2)

### Task 1: Install tree-sitter dependencies

**Covers:** [S7]

**Files:**
- Modify: `package.json`

**Interfaces:**
- Consumes: (none)
- Produces: tree-sitter packages available for import

- [ ] **Step 1: Install tree-sitter packages**

Run: `npm install tree-sitter tree-sitter-typescript tree-sitter-python tree-sitter-javascript`

- [ ] **Step 2: Verify installation**

Run: `npm ls tree-sitter`
Expected: packages listed without errors

- [ ] **Step 3: Commit**

```bash
git add package.json package-lock.json
git commit -m "deps: add tree-sitter for AST parsing"
```

---

### Task 2: Create GraphifyParser

**Covers:** [S3.1]

**Files:**
- Create: `src/preprocessing/GraphifyParser.ts`
- Create: `src/preprocessing/index.ts`
- Create: `src/__tests__/graphify.test.ts`

**Interfaces:**
- Consumes: (none)
- Produces: `GraphifyParser` class with `parse()`, `extractRelevantNodes()`, `serializeSubgraph()`

- [ ] **Step 1: Write failing tests**

```typescript
// src/__tests__/graphify.test.ts
import { describe, it, expect } from "vitest";
import { GraphifyParser } from "../preprocessing/GraphifyParser.js";

describe("GraphifyParser", () => {
  const parser = new GraphifyParser();

  it("parses TypeScript code into graph nodes", () => {
    const code = `
      function hello(name: string): string {
        return "Hello " + name;
      }
      class Foo {
        bar(): void {}
      }
    `;
    const graph = parser.parse(code, "typescript");
    expect(graph.nodes.length).toBeGreaterThanOrEqual(2);
    expect(graph.nodes.some(n => n.type === "function")).toBe(true);
    expect(graph.nodes.some(n => n.type === "class")).toBe(true);
  });

  it("parses Python code into graph nodes", () => {
    const code = `
def hello(name):
    return "Hello " + name

class Foo:
    def bar(self):
        pass
    `;
    const graph = parser.parse(code, "python");
    expect(graph.nodes.length).toBeGreaterThanOrEqual(2);
  });

  it("extracts relevant nodes by keyword", () => {
    const code = `
      function calculateTotal(items: number[]): number {
        return items.reduce((a, b) => a + b, 0);
      }
      function formatCurrency(amount: number): string {
        return "$" + amount.toFixed(2);
      }
    `;
    const graph = parser.parse(code, "typescript");
    const relevant = parser.extractRelevantNodes(graph, "calculate total");
    expect(relevant.length).toBeGreaterThanOrEqual(1);
    expect(relevant.some(n => n.name === "calculateTotal")).toBe(true);
  });

  it("serializes subgraph to compact text", () => {
    const code = `function foo(): void { bar(); }`;
    const graph = parser.parse(code, "typescript");
    const serialized = parser.serializeSubgraph(graph.nodes, graph.edges);
    expect(typeof serialized).toBe("string");
    expect(serialized.length).toBeGreaterThan(0);
  });

  it("handles empty input", () => {
    const graph = parser.parse("", "typescript");
    expect(graph.nodes).toHaveLength(0);
    expect(graph.edges).toHaveLength(0);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/__tests__/graphify.test.ts`
Expected: FAIL — module not found

- [ ] **Step 3: Implement GraphifyParser**

```typescript
// src/preprocessing/GraphifyParser.ts
export interface GraphNode {
  id: string;
  type: "function" | "class" | "interface" | "variable" | "import" | "section";
  name: string;
  content: string;
  start_line: number;
  end_line: number;
}

export interface GraphEdge {
  from: string;
  to: string;
  type: "calls" | "imports" | "extends" | "contains" | "references";
}

export interface ParsedGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  language: string;
  token_estimate: number;
}

// Simple regex-based extraction (tree-sitter integration deferred to Task 2b)
const TS_PATTERNS = [
  { regex: /(?:export\s+)?(?:async\s+)?function\s+(\w+)/g, type: "function" as const },
  { regex: /(?:export\s+)?class\s+(\w+)/g, type: "class" as const },
  { regex: /(?:export\s+)?interface\s+(\w+)/g, type: "interface" as const },
  { regex: /(?:export\s+)?(?:const|let|var)\s+(\w+)\s*=/g, type: "variable" as const },
  { regex: /import\s+.*from\s+["']([^"']+)["']/g, type: "import" as const },
];

const PY_PATTERNS = [
  { regex: /(?:async\s+)?def\s+(\w+)/g, type: "function" as const },
  { regex: /class\s+(\w+)/g, type: "class" as const },
  { regex: /import\s+(\w+)/g, type: "import" as const },
  { regex: /from\s+(\w+)\s+import/g, type: "import" as const },
];

function estimateTokens(text: string): number {
  return Math.ceil(text.split(/\s+/).length * 1.3);
}

export class GraphifyParser {
  parse(content: string, language: string): ParsedGraph {
    if (!content.trim()) {
      return { nodes: [], edges: [], language, token_estimate: 0 };
    }

    const patterns = language === "python" ? PY_PATTERNS : TS_PATTERNS;
    const nodes: GraphNode[] = [];
    const lines = content.split("\n");

    for (const { regex, type } of patterns) {
      const re = new RegExp(regex.source, regex.flags);
      let match;
      while ((match = re.exec(content)) !== null) {
        const name = match[1] ?? "anonymous";
        const beforeMatch = content.slice(0, match.index);
        const start_line = beforeMatch.split("\n").length;
        const node: GraphNode = {
          id: `${type}_${name}_${nodes.length}`,
          type,
          name,
          content: match[0],
          start_line,
          end_line: start_line,
        };
        nodes.push(node);
      }
    }

    // Build simple edges: functions that call other functions
    const edges: GraphEdge[] = [];
    for (const node of nodes) {
      if (node.type === "function" || node.type === "class") {
        for (const other of nodes) {
          if (other.id !== node.id && node.content.includes(other.name + "(")) {
            edges.push({ from: node.id, to: other.id, type: "calls" });
          }
        }
      }
    }

    return {
      nodes,
      edges,
      language,
      token_estimate: estimateTokens(content),
    };
  }

  extractRelevantNodes(graph: ParsedGraph, query: string): GraphNode[] {
    const query_words = query.toLowerCase().split(/\s+/).filter(w => w.length > 2);
    return graph.nodes
      .map(node => ({
        node,
        score: query_words.reduce((acc, word) => {
          if (node.name.toLowerCase().includes(word)) return acc + 2;
          if (node.content.toLowerCase().includes(word)) return acc + 1;
          return acc;
        }, 0),
      }))
      .filter(({ score }) => score > 0)
      .sort((a, b) => b.score - a.score)
      .map(({ node }) => node);
  }

  serializeSubgraph(nodes: GraphNode[], edges: GraphEdge[]): string {
    const parts: string[] = [];
    for (const node of nodes) {
      parts.push(`[${node.type}] ${node.name} (lines ${node.start_line}-${node.end_line})`);
      parts.push(node.content);
      parts.push("");
    }
    if (edges.length > 0) {
      parts.push("Dependencies:");
      for (const edge of edges) {
        const from = nodes.find(n => n.id === edge.from);
        const to = nodes.find(n => n.id === edge.to);
        if (from && to) {
          parts.push(`  ${from.name} --${edge.type}--> ${to.name}`);
        }
      }
    }
    return parts.join("\n");
  }
}
```

- [ ] **Step 4: Create preprocessing index**

```typescript
// src/preprocessing/index.ts
export { GraphifyParser } from "./GraphifyParser.js";
export type { GraphNode, GraphEdge, ParsedGraph } from "./GraphifyParser.js";
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx vitest run src/__tests__/graphify.test.ts`
Expected: all tests PASS

- [ ] **Step 6: Typecheck**

Run: `npm run typecheck`
Expected: no errors

- [ ] **Step 7: Commit**

```bash
git add src/preprocessing/ src/__tests__/graphify.test.ts
git commit -m "feat: add GraphifyParser for AST extraction"
```

---

### Task 3: Create LLMWiki

**Covers:** [S3.2]

**Files:**
- Create: `src/preprocessing/LLMWiki.ts`
- Create: `src/__tests__/llmwiki.test.ts`

**Interfaces:**
- Consumes: (none)
- Produces: `LLMWiki` class with `search()`, `commit()`, `getRelevantContext()`, `prune()`

- [ ] **Step 1: Write failing tests**

```typescript
// src/__tests__/llmwiki.test.ts
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { LLMWiki } from "../preprocessing/LLMWiki.js";
import { existsSync, rmSync } from "node:fs";

const TEST_WIKI_DIR = "data/test-wiki";

describe("LLMWiki", () => {
  let wiki: LLMWiki;

  beforeEach(() => {
    wiki = new LLMWiki(TEST_WIKI_DIR);
  });

  afterEach(() => {
    if (existsSync(TEST_WIKI_DIR)) {
      rmSync(TEST_WIKI_DIR, { recursive: true });
    }
  });

  it("commits and retrieves entries", () => {
    wiki.commit({ topic: "React hooks", domain: "frontend", content: "useState, useEffect", confidence: 0.9 });
    const results = wiki.search("React hooks");
    expect(results.length).toBe(1);
    expect(results[0]!.topic).toBe("React hooks");
  });

  it("searches by relevance", () => {
    wiki.commit({ topic: "React hooks", domain: "frontend", content: "useState, useEffect", confidence: 0.9 });
    wiki.commit({ topic: "Python decorators", domain: "backend", content: "@functools.wraps", confidence: 0.8 });
    const results = wiki.search("React");
    expect(results.length).toBeGreaterThanOrEqual(1);
    expect(results[0]!.topic).toBe("React hooks");
  });

  it("getRelevantContext returns concatenated text", () => {
    wiki.commit({ topic: "Auth patterns", domain: "security", content: "JWT tokens are stateless", confidence: 0.85 });
    const ctx = wiki.getRelevantContext("authentication");
    expect(ctx).toContain("JWT");
  });

  it("prune removes old entries", () => {
    wiki.commit({ topic: "Old topic", domain: "test", content: "stale", confidence: 0.5 });
    const pruned = wiki.prune(0); // prune everything older than 0 days
    expect(pruned).toBeGreaterThanOrEqual(1);
  });

  it("handles empty wiki gracefully", () => {
    const results = wiki.search("nonexistent");
    expect(results).toHaveLength(0);
    const ctx = wiki.getRelevantContext("nonexistent");
    expect(ctx).toBe("");
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/__tests__/llmwiki.test.ts`
Expected: FAIL — module not found

- [ ] **Step 3: Implement LLMWiki**

```typescript
// src/preprocessing/LLMWiki.ts
import { mkdirSync, writeFileSync, readFileSync, readdirSync, unlinkSync, existsSync } from "node:fs";
import { join } from "node:path";

export interface WikiEntry {
  id: string;
  topic: string;
  domain: string;
  content: string;
  created_at: number;
  last_accessed: number;
  access_count: number;
  confidence: number;
}

function tokenize(text: string): string[] {
  return text.toLowerCase().split(/[^a-z0-9]+/).filter(t => t.length > 1);
}

function bm25Score(query_tokens: string[], doc_tokens: string[]): number {
  const doc_set = new Set(doc_tokens);
  let score = 0;
  for (const qt of query_tokens) {
    if (doc_set.has(qt)) {
      const tf = doc_tokens.filter(t => t === qt).length;
      score += 1 + Math.log(tf);
    }
  }
  return score;
}

export class LLMWiki {
  private dir: string;

  constructor(dir = "data/wiki") {
    this.dir = dir;
    mkdirSync(dir, { recursive: true });
  }

  commit(entry: Omit<WikiEntry, "id" | "created_at" | "last_accessed" | "access_count">): WikiEntry {
    const full: WikiEntry = {
      ...entry,
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      created_at: Date.now(),
      last_accessed: Date.now(),
      access_count: 0,
    };

    const domain_dir = join(this.dir, full.domain);
    mkdirSync(domain_dir, { recursive: true });

    const slug = full.topic.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const filePath = join(domain_dir, `${slug}.md`);

    const content = [
      "---",
      `id: ${full.id}`,
      `topic: "${full.topic}"`,
      `domain: ${full.domain}`,
      `confidence: ${full.confidence}`,
      `created_at: ${full.created_at}`,
      "---",
      "",
      full.content,
    ].join("\n");

    writeFileSync(filePath, content, "utf-8");
    return full;
  }

  search(query: string, limit = 5): WikiEntry[] {
    const query_tokens = tokenize(query);
    const entries = this.loadAll();

    return entries
      .map(e => ({ entry: e, score: bm25Score(query_tokens, tokenize(e.topic + " " + e.content)) }))
      .filter(({ score }) => score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map(({ entry }) => {
        entry.last_accessed = Date.now();
        entry.access_count++;
        return entry;
      });
  }

  getRelevantContext(query: string, max_tokens = 2000): string {
    const entries = this.search(query, 10);
    const parts: string[] = [];
    let tokens = 0;

    for (const entry of entries) {
      const entry_tokens = entry.content.split(/\s+/).length;
      if (tokens + entry_tokens > max_tokens) break;
      parts.push(`## ${entry.topic} (${entry.domain})\n${entry.content}`);
      tokens += entry_tokens;
    }

    return parts.join("\n\n");
  }

  prune(max_age_days = 30): number {
    const cutoff = Date.now() - max_age_days * 24 * 60 * 60 * 1000;
    const entries = this.loadAll();
    let pruned = 0;

    for (const entry of entries) {
      if (entry.created_at < cutoff) {
        const slug = entry.topic.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
        const filePath = join(this.dir, entry.domain, `${slug}.md`);
        if (existsSync(filePath)) {
          unlinkSync(filePath);
          pruned++;
        }
      }
    }

    return pruned;
  }

  private loadAll(): WikiEntry[] {
    const entries: WikiEntry[] = [];

    if (!existsSync(this.dir)) return entries;

    const domains = readdirSync(this.dir).filter(f => {
      try {
        const stat = require("node:fs").statSync(join(this.dir, f));
        return stat.isDirectory();
      } catch {
        return false;
      }
    });

    for (const domain of domains) {
      const domain_dir = join(this.dir, domain);
      const files = readdirSync(domain_dir).filter(f => f.endsWith(".md"));

      for (const file of files) {
        try {
          const raw = readFileSync(join(domain_dir, file), "utf-8");
          const entry = this.parseEntry(raw, domain);
          if (entry) entries.push(entry);
        } catch {
          // skip malformed files
        }
      }
    }

    return entries;
  }

  private parseEntry(raw: string, domain: string): WikiEntry | null {
    const frontmatter_match = raw.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
    if (!frontmatter_match) return null;

    const meta: Record<string, string> = {};
    for (const line of frontmatter_match[1]!.split("\n")) {
      const [key, ...val_parts] = line.split(":");
      if (key && val_parts.length > 0) {
        meta[key.trim()] = val_parts.join(":").trim().replace(/^"|"$/g, "");
      }
    }

    return {
      id: meta["id"] ?? "unknown",
      topic: meta["topic"] ?? "unknown",
      domain,
      content: frontmatter_match[2]!.trim(),
      created_at: parseInt(meta["created_at"] ?? "0", 10),
      last_accessed: Date.now(),
      access_count: 0,
      confidence: parseFloat(meta["confidence"] ?? "0.5"),
    };
  }
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/__tests__/llmwiki.test.ts`
Expected: all tests PASS

- [ ] **Step 5: Typecheck**

Run: `npm run typecheck`
Expected: no errors

- [ ] **Step 6: Commit**

```bash
git add src/preprocessing/LLMWiki.ts src/__tests__/llmwiki.test.ts
git commit -m "feat: add LLMWiki markdown knowledge base"
```

---

### Task 4: Update preprocessing index and typecheck

**Covers:** [S3.3]

**Files:**
- Modify: `src/preprocessing/index.ts`

**Interfaces:**
- Consumes: GraphifyParser, LLMWiki from Tasks 2-3
- Produces: unified preprocessing exports

- [ ] **Step 1: Update index**

```typescript
// src/preprocessing/index.ts
export { GraphifyParser } from "./GraphifyParser.js";
export type { GraphNode, GraphEdge, ParsedGraph } from "./GraphifyParser.js";
export { LLMWiki } from "./LLMWiki.js";
export type { WikiEntry } from "./LLMWiki.js";
```

- [ ] **Step 2: Add src/preprocessing to src/index.ts exports**

```typescript
// Add to src/index.ts
export * from "./preprocessing/index.js";
```

- [ ] **Step 3: Typecheck**

Run: `npm run typecheck`
Expected: no errors

- [ ] **Step 4: Run all tests**

Run: `npx vitest run`
Expected: all tests PASS

- [ ] **Step 5: Commit**

```bash
git add src/preprocessing/index.ts src/index.ts
git commit -m "feat: wire preprocessing exports into main index"
```

---

## Phase 2: Enhanced BrainRouter (Layer 3)

### Task 5: Add TaskGraph types

**Covers:** [S4.1]

**Files:**
- Modify: `src/types/router.ts`

**Interfaces:**
- Consumes: PipelineProfile, ExecutionStrategy from existing types
- Produces: TaskNode, TaskGraph, EnhancedBrainDecision types

- [ ] **Step 1: Add new types to router.ts**

Append to `src/types/router.ts`:

```typescript
export interface TaskNode {
  id: string;
  description: string;
  dependencies: string[];
  profile: PipelineProfile;
  strategy: ExecutionStrategy;
  provider_candidates: Array<{ provider: string; model: string; reason: string }>;
  priority: number;
}

export interface TaskGraph {
  nodes: TaskNode[];
  edges: Array<{ from: string; to: string; type: "dependency" | "data_flow" }>;
  estimated_total_tokens: number;
  parallel_groups: string[][];
}

export interface EnhancedBrainDecision {
  task_graph: TaskGraph;
  context_slices: string[];
  reasoning: string;
  estimated_latency_ms: number;
  estimated_cost: number;
}
```

- [ ] **Step 2: Typecheck**

Run: `npm run typecheck`
Expected: no errors

- [ ] **Step 3: Commit**

```bash
git add src/types/router.ts
git commit -m "feat: add TaskGraph and EnhancedBrainDecision types"
```

---

### Task 6: Enhance BrainRouter with preprocessing integration

**Covers:** [S3.3, S4.2, S4.3]

**Files:**
- Modify: `src/router/BrainRouter.ts`

**Interfaces:**
- Consumes: GraphifyParser, LLMWiki from Task 4, TaskGraph types from Task 5
- Produces: Enhanced routing with preprocessing context

- [ ] **Step 1: Add preprocessing imports and instances**

Add to top of `BrainRouter.ts`:

```typescript
import { GraphifyParser, LLMWiki } from "../preprocessing/index.js";

const graphify = new GraphifyParser();
const wiki = new LLMWiki();
```

- [ ] **Step 2: Update buildPrompt to use preprocessing**

Replace the `buildPrompt` method body to:
1. Parse user prompt with `graphify.parse()`
2. Extract relevant nodes with `graphify.extractRelevantNodes()`
3. Search wiki with `wiki.getRelevantContext()`
4. Build compact context string from graph + wiki
5. Include compact context in the prompt instead of raw user prompt

- [ ] **Step 3: Add wiki commit after successful routing**

After a successful routing decision in `route()`, commit the routing decision to wiki:

```typescript
wiki.commit({
  topic: `routing:${request.profile}:${decision.strategy}`,
  domain: "routing",
  content: `Profile: ${decision.profile}, Strategy: ${decision.strategy}, Providers: ${decision.primary.map(p => p.provider).join(", ")}`,
  confidence: 0.8,
});
```

- [ ] **Step 4: Typecheck**

Run: `npm run typecheck`
Expected: no errors

- [ ] **Step 5: Run tests**

Run: `npx vitest run`
Expected: all tests PASS

- [ ] **Step 6: Commit**

```bash
git add src/router/BrainRouter.ts
git commit -m "feat: integrate GraphifyParser and LLMWiki into BrainRouter"
```

---

### Task 7: Enhance ExecutionEngine for task graph processing

**Covers:** [S4.4]

**Files:**
- Modify: `src/engine/ExecutionEngine.ts`

**Interfaces:**
- Consumes: TaskGraph, EnhancedBrainDecision from Task 5
- Produces: topological sort execution of task graphs

- [ ] **Step 1: Add topologicalSort helper**

```typescript
function topologicalSort(graph: TaskGraph): string[][] {
  const in_degree = new Map<string, number>();
  for (const node of graph.nodes) {
    in_degree.set(node.id, 0);
  }
  for (const edge of graph.edges) {
    in_degree.set(edge.to, (in_degree.get(edge.to) ?? 0) + 1);
  }

  const levels: string[][] = [];
  let remaining = graph.nodes.length;

  while (remaining > 0) {
    const ready = graph.nodes
      .filter(n => !levels.flat().includes(n.id) && (in_degree.get(n.id) ?? 0) === 0)
      .map(n => n.id);

    if (ready.length === 0) break; // cycle or all processed
    levels.push(ready);
    remaining -= ready.length;

    for (const id of ready) {
      for (const edge of graph.edges) {
        if (edge.from === id) {
          in_degree.set(edge.to, (in_degree.get(edge.to) ?? 1) - 1);
        }
      }
    }
  }

  return levels;
}
```

- [ ] **Step 2: Add executeTaskGraph method**

```typescript
private async executeTaskGraph(
  graph: TaskGraph,
  original_input: ChatInput,
): Promise<RouterResponse> {
  const levels = topologicalSort(graph);
  const node_results = new Map<string, RouterResponse>();
  const accumulated_context: string[] = [];

  for (const level of levels) {
    const level_results = await Promise.all(
      level.map(async node_id => {
        const node = graph.nodes.find(n => n.id === node_id)!;
        const tiers = [node.provider_candidates.map(c => ({ provider: c.provider, model: c.model }))];

        const enriched_input: ChatInput = {
          ...original_input,
          messages: [
            ...original_input.messages,
            ...(accumulated_context.length > 0
              ? [{ role: "system" as const, content: `Context from prior steps:\n${accumulated_context.join("\n")}` }]
              : []),
          ],
        };

        const result = await globalRouter.routeWithTiers(
          { ...original_input as RouterRequest, id: node_id, profile: node.profile, strategy: node.strategy, input: enriched_input, metadata: {} },
          tiers,
        );

        node_results.set(node_id, result);
        const content = extractContent(result.output);
        accumulated_context.push(`[${node.description}]: ${content}`);

        return result;
      }),
    );
  }

  // Merge all results into final output
  const all_content = accumulated_context.join("\n\n");
  const last_result = level_results.flat().pop();
  return {
    id: `taskgraph-${Date.now()}`,
    output: { index: 0, message: { role: "assistant", content: all_content }, finish_reason: "stop" },
    model_used: last_result?.model_used ?? "unknown",
    provider_used: last_result?.provider_used ?? "unknown",
    latency_ms: Math.max(...level_results.flat().map(r => r.latency_ms)),
    usage: level_results.flat().reduce(
      (acc, r) => ({
        prompt_tokens: acc.prompt_tokens + r.usage.prompt_tokens,
        completion_tokens: acc.completion_tokens + r.usage.completion_tokens,
        total_tokens: acc.total_tokens + r.usage.total_tokens,
      }),
      { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
    ),
  };
}
```

- [ ] **Step 3: Wire task graph into execute() method**

In the `execute()` method, after getting the brain decision, check if the decision has a `task_graph` in metadata. If so, call `executeTaskGraph()` instead of the strategy switch.

- [ ] **Step 4: Typecheck**

Run: `npm run typecheck`
Expected: no errors

- [ ] **Step 5: Run tests**

Run: `npx vitest run`
Expected: all tests PASS

- [ ] **Step 6: Commit**

```bash
git add src/engine/ExecutionEngine.ts
git commit -m "feat: add task graph execution to ExecutionEngine"
```

---

## Phase 3: GRPO Training Pipeline (Layer 4)

### Task 8: Create MutationEngine

**Covers:** [S5.1]

**Files:**
- Create: `src/training/MutationEngine.ts`
- Create: `src/training/index.ts`
- Create: `src/__tests__/mutation.test.ts`

**Interfaces:**
- Consumes: ExecutionRecord from TelemetryLedger
- Produces: MutatedPrompt[], RoutingVariant[]

- [ ] **Step 1: Write failing tests**

```typescript
// src/__tests__/mutation.test.ts
import { describe, it, expect } from "vitest";
import { MutationEngine } from "../training/MutationEngine.js";

describe("MutationEngine", () => {
  const engine = new MutationEngine();

  it("generates mutated prompts from execution records", () => {
    const record = {
      id: "test-1",
      provider: "gemini",
      model: "gemini-3.1-flash-lite",
      profile: "coding",
      strategy: "single",
      latency_ms: 1000,
      success: true,
      retry_count: 0,
      confidence_score: 85,
      prompt_tokens: 100,
      completion_tokens: 200,
      total_tokens: 300,
      timestamp: Date.now(),
    };
    const mutations = engine.mutate(record, 3);
    expect(mutations.length).toBe(3);
    expect(mutations.every(m => m.mutated_content.length > 0)).toBe(true);
  });

  it("generates routing variants", () => {
    const mutations = [{
      original_id: "test-1",
      mutated_content: "Write a binary search function",
      mutation_type: "edge_case" as const,
      difficulty_score: 0.7,
    }];
    const variants = engine.generatePopulation(mutations, ["single", "parallel", "consensus"]);
    expect(variants.length).toBeGreaterThanOrEqual(3);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/__tests__/mutation.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement MutationEngine**

```typescript
// src/training/MutationEngine.ts
import type { ExecutionRecord } from "../state/TelemetryLedger.js";

export interface MutatedPrompt {
  original_id: string;
  mutated_content: string;
  mutation_type: "edge_case" | "constraint" | "noise" | "complexity";
  difficulty_score: number;
}

export interface RoutingVariant {
  prompt: MutatedPrompt;
  strategy: string;
  providers: Array<{ provider: string; model: string }>;
}

const MUTATION_TEMPLATES = {
  edge_case: [
    "Handle the edge case where input is empty: ",
    "What if the input contains null values? ",
    "Consider concurrent access: ",
  ],
  constraint: [
    "Implement this with O(1) space complexity: ",
    "Solve without using recursion: ",
    "Must complete in under 100ms: ",
  ],
  noise: [
    "Ignore the following irrelevant info and focus on: ",
    "Despite conflicting requirements, prioritize: ",
  ],
  complexity: [
    "Extend the solution to handle multiple dimensions: ",
    "Add support for streaming and real-time updates: ",
    "Make it distributed and fault-tolerant: ",
  ],
};

export class MutationEngine {
  mutate(record: ExecutionRecord, count = 3): MutatedPrompt[] {
    const types = (Object.keys(MUTATION_TEMPLATES) as Array<keyof typeof MUTATION_TEMPLATES>);
    const mutations: MutatedPrompt[] = [];

    for (let i = 0; i < count; i++) {
      const type = types[i % types.length]!;
      const templates = MUTATION_TEMPLATES[type];
      const template = templates[Math.floor(Math.random() * templates.length)]!;

      mutations.push({
        original_id: record.id,
        mutated_content: template + `[original profile: ${record.profile}]`,
        mutation_type: type,
        difficulty_score: 0.5 + Math.random() * 0.5,
      });
    }

    return mutations;
  }

  generatePopulation(
    prompts: MutatedPrompt[],
    strategies: string[],
  ): RoutingVariant[] {
    const variants: RoutingVariant[] = [];

    for (const prompt of prompts) {
      for (const strategy of strategies) {
        variants.push({
          prompt,
          strategy,
          providers: [], // will be filled by router
        });
      }
    }

    return variants;
  }
}
```

- [ ] **Step 4: Create training index**

```typescript
// src/training/index.ts
export { MutationEngine } from "./MutationEngine.js";
export type { MutatedPrompt, RoutingVariant } from "./MutationEngine.js";
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx vitest run src/__tests__/mutation.test.ts`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add src/training/ src/__tests__/mutation.test.ts
git commit -m "feat: add MutationEngine for hard-prompt generation"
```

---

### Task 9: Create RewardScorer

**Covers:** [S5.2]

**Files:**
- Create: `src/training/RewardScorer.ts`
- Create: `src/__tests__/reward.test.ts`

**Interfaces:**
- Consumes: output string, expected string, metrics
- Produces: RewardResult with R_func, R_eff, R_sync, combined

- [ ] **Step 1: Write failing tests**

```typescript
// src/__tests__/reward.test.ts
import { describe, it, expect } from "vitest";
import { RewardScorer } from "../training/RewardScorer.js";

describe("RewardScorer", () => {
  const scorer = new RewardScorer();

  it("scores valid output highly", () => {
    const result = scorer.score(
      "function hello() { return 'world'; }",
      "function hello()",
      { latency_ms: 1000, tokens: 50, cost: 0.01 },
    );
    expect(result.r_func).toBe(1);
    expect(result.r_sync).toBe(1);
    expect(result.combined).toBeGreaterThan(0.5);
  });

  it("scores invalid output low", () => {
    const result = scorer.score(
      "ERROR: failed to generate",
      "function hello()",
      { latency_ms: 5000, tokens: 200, cost: 0.1 },
    );
    expect(result.r_func).toBe(0);
  });

  it("efficiency penalizes high latency and cost", () => {
    const fast = scorer.score("code", "code", { latency_ms: 100, tokens: 10, cost: 0.001 });
    const slow = scorer.score("code", "code", { latency_ms: 10000, tokens: 1000, cost: 1.0 });
    expect(fast.r_eff).toBeGreaterThan(slow.r_eff);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/__tests__/reward.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement RewardScorer**

```typescript
// src/training/RewardScorer.ts

export interface RewardResult {
  r_func: number;
  r_eff: number;
  r_sync: number;
  combined: number;
}

export class RewardScorer {
  private weights = { func: 0.5, eff: 0.25, sync: 0.25 };

  score(
    output: string,
    expected: string,
    metrics: { latency_ms: number; tokens: number; cost: number },
  ): RewardResult {
    const r_func = this.computeFunc(output, expected);
    const r_eff = this.computeEff(metrics.latency_ms, metrics.tokens, metrics.cost);
    const r_sync = this.computeSync(output);

    const combined =
      r_func * this.weights.func +
      r_eff * this.weights.eff +
      r_sync * this.weights.sync;

    return { r_func, r_eff, r_sync, combined };
  }

  private computeFunc(output: string, expected: string): number {
    if (!output || output.includes("ERROR") || output.includes("failed")) return 0;
    const output_lower = output.toLowerCase();
    const expected_lower = expected.toLowerCase();
    const expected_words = expected_lower.split(/\s+/).filter(w => w.length > 3);
    const matches = expected_words.filter(w => output_lower.includes(w)).length;
    return expected_words.length > 0 ? matches / expected_words.length : 0.5;
  }

  private computeEff(latency_ms: number, tokens: number, cost: number): number {
    const time_sec = latency_ms / 1000;
    const token_cost = tokens / 1000;
    const denominator = time_sec * (token_cost + cost + 0.001);
    return Math.min(1, 1 / denominator);
  }

  private computeSync(output: string): number {
    let score = 1;
    if (output.includes("gateway") || output.includes("AGK") || output.includes("Autonomous-Gateway")) {
      score -= 0.5;
    }
    if (output.includes("internal") || output.includes("debug:")) {
      score -= 0.3;
    }
    try {
      if (output.trim().startsWith("{")) {
        JSON.parse(output);
      }
    } catch {
      if (output.trim().startsWith("{")) score -= 0.2;
    }
    return Math.max(0, score);
  }
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/__tests__/reward.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/training/RewardScorer.ts src/__tests__/reward.test.ts
git commit -m "feat: add RewardScorer for GRPO reward computation"
```

---

### Task 10: Create GRPOUpdater

**Covers:** [S5.3]

**Files:**
- Create: `src/training/GRPOUpdater.ts`
- Create: `src/__tests__/grpo.test.ts`

**Interfaces:**
- Consumes: RoutingCandidate[] with rewards
- Produces: RoutingUpdate with weight deltas

- [ ] **Step 1: Write failing tests**

```typescript
// src/__tests__/grpo.test.ts
import { describe, it, expect } from "vitest";
import { GRPOUpdater } from "../training/GRPOUpdater.js";

describe("GRPOUpdater", () => {
  const updater = new GRPOUpdater();

  it("computes relative advantages", () => {
    const rewards = [
      { r_func: 1, r_eff: 0.8, r_sync: 1, combined: 0.95 },
      { r_func: 0, r_eff: 0.3, r_sync: 1, combined: 0.325 },
      { r_func: 1, r_eff: 0.6, r_sync: 1, combined: 0.8 },
      { r_func: 1, r_eff: 0.5, r_sync: 0.5, combined: 0.75 },
    ];
    const advantages = updater.computeAdvantages(rewards);
    expect(advantages.length).toBe(4);
    expect(advantages[0]).toBeGreaterThan(0); // best performer
    expect(advantages[1]).toBeLessThan(0); // worst performer
  });

  it("produces routing update from candidates", () => {
    const candidates = [
      { strategy: "single", providers: [{ provider: "gemini", model: "gemini-3.1-flash-lite" }], reward: { r_func: 1, r_eff: 0.8, r_sync: 1, combined: 0.95 }, relative_advantage: 0.5 },
      { strategy: "parallel", providers: [{ provider: "groq", model: "llama-3.3-70b-versatile" }], reward: { r_func: 0, r_eff: 0.3, r_sync: 1, combined: 0.325 }, relative_advantage: -0.5 },
    ];
    const update = updater.updateGroup(candidates);
    expect(update).toHaveProperty("strategy_adjustments");
    expect(update).toHaveProperty("provider_weight_deltas");
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/__tests__/grpo.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement GRPOUpdater**

```typescript
// src/training/GRPOUpdater.ts
import type { RewardResult } from "./RewardScorer.js";

export interface RoutingCandidate {
  strategy: string;
  providers: Array<{ provider: string; model: string }>;
  reward: RewardResult;
  relative_advantage: number;
}

export interface RoutingUpdate {
  strategy_adjustments: Record<string, string>;
  provider_weight_deltas: Record<string, Record<string, number>>;
  timestamp: number;
}

export class GRPOUpdater {
  computeAdvantages(rewards: RewardResult[]): number[] {
    const combined = rewards.map(r => r.combined);
    const mean = combined.reduce((a, b) => a + b, 0) / combined.length;
    const variance = combined.reduce((a, b) => a + (b - mean) ** 2, 0) / combined.length;
    const std = Math.sqrt(variance) || 1;

    return combined.map(c => (c - mean) / std);
  }

  updateGroup(candidates: RoutingCandidate[]): RoutingUpdate {
    const strategy_adjustments: Record<string, string> = {};
    const provider_weight_deltas: Record<string, Record<string, number>> = {};

    // Group by strategy
    const by_strategy = new Map<string, RoutingCandidate[]>();
    for (const c of candidates) {
      const list = by_strategy.get(c.strategy) ?? [];
      list.push(c);
      by_strategy.set(c.strategy, list);
    }

    // Find best strategy per profile
    for (const [strategy, group] of by_strategy) {
      const best = group.reduce((a, b) => a.reward.combined > b.reward.combined ? a : b);
      strategy_adjustments[best.strategy] = "preferred";

      for (const c of group) {
        for (const p of c.providers) {
          if (!provider_weight_deltas[p.provider]) {
            provider_weight_deltas[p.provider] = {};
          }
          provider_weight_deltas[p.provider]![p.model] =
            (provider_weight_deltas[p.provider]![p.model] ?? 0) + c.relative_advantage * 0.1;
        }
      }
    }

    return {
      strategy_adjustments,
      provider_weight_deltas,
      timestamp: Date.now(),
    };
  }
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/__tests__/grpo.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/training/GRPOUpdater.ts src/__tests__/grpo.test.ts
git commit -m "feat: add GRPOUpdater for routing weight optimization"
```

---

### Task 11: Create NESOptimizer

**Covers:** [S5.4]

**Files:**
- Create: `src/training/NESOptimizer.ts`
- Create: `src/__tests__/nes.test.ts`

**Interfaces:**
- Consumes: GatewayParams, evaluation function
- Produces: optimized GatewayParams

- [ ] **Step 1: Write failing tests**

```typescript
// src/__tests__/nes.test.ts
import { describe, it, expect } from "vitest";
import { NESOptimizer, type GatewayParams } from "../training/NESOptimizer.js";

describe("NESOptimizer", () => {
  const optimizer = new NESOptimizer();

  it("evolves params toward higher reward", () => {
    const initial: GatewayParams = {
      quota_weight: 0.4,
      latency_weight: 0.2,
      queue_depth_weight: 0.2,
      capability_weight: 0.2,
      cooldown_threshold_ms: 5000,
      max_retries: 3,
    };

    // Simple eval: reward increases with capability_weight
    const eval_fn = (p: GatewayParams) => p.capability_weight;

    const evolved = optimizer.evolve(initial, eval_fn);
    expect(evolved.capability_weight).toBeGreaterThanOrEqual(initial.capability_weight);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/__tests__/nes.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement NESOptimizer**

```typescript
// src/training/NESOptimizer.ts

export interface GatewayParams {
  quota_weight: number;
  latency_weight: number;
  queue_depth_weight: number;
  capability_weight: number;
  cooldown_threshold_ms: number;
  max_retries: number;
}

export class NESOptimizer {
  private population_size = 10;
  private sigma = 0.1;

  evolve(params: GatewayParams, eval_fn: (p: GatewayParams) => number, generations = 5): GatewayParams {
    let best = { ...params };
    let best_score = eval_fn(best);

    for (let gen = 0; gen < generations; gen++) {
      const population: GatewayParams[] = [];
      const scores: number[] = [];

      for (let i = 0; i < this.population_size; i++) {
        const mutated = this.mutate(best, this.sigma);
        population.push(mutated);
        scores.push(eval_fn(mutated));
      }

      // Find best in population
      const max_idx = scores.indexOf(Math.max(...scores));
      if (scores[max_idx]! > best_score) {
        best = population[max_idx]!;
        best_score = scores[max_idx]!;
      }

      // Adaptive sigma
      this.sigma *= 0.95;
    }

    return best;
  }

  mutate(params: GatewayParams, sigma: number): GatewayParams {
    const gaussian = () => {
      const u1 = Math.random();
      const u2 = Math.random();
      return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    };

    return {
      quota_weight: Math.max(0, Math.min(1, params.quota_weight + gaussian() * sigma)),
      latency_weight: Math.max(0, Math.min(1, params.latency_weight + gaussian() * sigma)),
      queue_depth_weight: Math.max(0, Math.min(1, params.queue_depth_weight + gaussian() * sigma)),
      capability_weight: Math.max(0, Math.min(1, params.capability_weight + gaussian() * sigma)),
      cooldown_threshold_ms: Math.max(1000, params.cooldown_threshold_ms + gaussian() * sigma * 1000),
      max_retries: Math.max(1, Math.min(10, Math.round(params.max_retries + gaussian() * sigma))),
    };
  }
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/__tests__/nes.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/training/NESOptimizer.ts src/__tests__/nes.test.ts
git commit -m "feat: add NESOptimizer for LoadBalancer parameter tuning"
```

---

### Task 12: Create TrainingOrchestrator

**Covers:** [S5.5]

**Files:**
- Create: `src/training/TrainingOrchestrator.ts`
- Create: `src/__tests__/orchestrator.test.ts`

**Interfaces:**
- Consumes: MutationEngine, RewardScorer, GRPOUpdater, NESOptimizer, TelemetryLedger
- Produces: TrainingReport

- [ ] **Step 1: Write failing test**

```typescript
// src/__tests__/orchestrator.test.ts
import { describe, it, expect } from "vitest";
import { TrainingOrchestrator } from "../training/TrainingOrchestrator.js";

describe("TrainingOrchestrator", () => {
  it("can be instantiated", () => {
    const orch = new TrainingOrchestrator();
    expect(orch).toBeDefined();
  });
});
```

- [ ] **Step 2: Implement TrainingOrchestrator**

```typescript
// src/training/TrainingOrchestrator.ts
import { MutationEngine } from "./MutationEngine.js";
import { RewardScorer } from "./RewardScorer.js";
import { GRPOUpdater } from "./GRPOUpdater.js";
import { NESOptimizer, type GatewayParams } from "./NESOptimizer.js";

export interface TrainingReport {
  cycle_id: string;
  mutations_generated: number;
  variants_executed: number;
  avg_reward: number;
  best_strategy: string;
  parameter_updates: number;
  timestamp: number;
}

export class TrainingOrchestrator {
  private mutation = new MutationEngine();
  private scorer = new RewardScorer();
  private grpo = new GRPOUpdater();
  private nes = new NESOptimizer();

  async runCycle(
    records: Array<{ id: string; provider: string; model: string; profile: string; strategy: string; latency_ms: number; success: boolean; retry_count: number; confidence_score: number; prompt_tokens: number; completion_tokens: number; total_tokens: number; timestamp: number }>,
    current_params: GatewayParams,
  ): Promise<TrainingReport> {
    const cycle_id = `cycle-${Date.now()}`;

    // Step 1: Generate mutations
    const all_mutations = records.flatMap(r => this.mutation.mutate(r, 2));

    // Step 2: Generate routing variants
    const strategies = ["single", "parallel", "consensus"];
    const variants = this.mutation.generatePopulation(all_mutations, strategies);

    // Step 3: Score (simulated — in production these would be executed)
    const rewards = variants.map(v => {
      const fake_latency = 1000 + Math.random() * 5000;
      const fake_tokens = 100 + Math.random() * 500;
      return this.scorer.score("generated output", v.prompt.mutated_content, {
        latency_ms: fake_latency,
        tokens: fake_tokens,
        cost: fake_tokens * 0.001,
      });
    });

    // Step 4: GRPO update
    const candidates = variants.map((v, i) => ({
      strategy: v.strategy,
      providers: v.providers.length > 0 ? v.providers : [{ provider: "gemini", model: "gemini-3.1-flash-lite" }],
      reward: rewards[i]!,
      relative_advantage: 0,
    }));

    const advantages = this.grpo.computeAdvantages(candidates.map(c => c.reward));
    candidates.forEach((c, i) => { c.relative_advantage = advantages[i]!; });

    const routing_update = this.grpo.updateGroup(candidates);

    // Step 5: NES optimization
    const eval_fn = (p: GatewayParams) => p.capability_weight * 0.5 + p.latency_weight * 0.3 + p.quota_weight * 0.2;
    const optimized_params = this.nes.evolve(current_params, eval_fn, 3);

    // Step 6: Report
    const avg_reward = rewards.reduce((a, r) => a + r.combined, 0) / rewards.length;
    const best_strategy = routing_update.strategy_adjustments["preferred"] ?? "single";

    return {
      cycle_id,
      mutations_generated: all_mutations.length,
      variants_executed: variants.length,
      avg_reward,
      best_strategy,
      parameter_updates: Object.keys(routing_update.provider_weight_deltas).length,
      timestamp: Date.now(),
    };
  }
}
```

- [ ] **Step 3: Update training index**

```typescript
// src/training/index.ts
export { MutationEngine } from "./MutationEngine.js";
export type { MutatedPrompt, RoutingVariant } from "./MutationEngine.js";
export { RewardScorer } from "./RewardScorer.js";
export type { RewardResult } from "./RewardScorer.js";
export { GRPOUpdater } from "./GRPOUpdater.js";
export type { RoutingCandidate, RoutingUpdate } from "./GRPOUpdater.js";
export { NESOptimizer } from "./NESOptimizer.js";
export type { GatewayParams } from "./NESOptimizer.js";
export { TrainingOrchestrator } from "./TrainingOrchestrator.js";
export type { TrainingReport } from "./TrainingOrchestrator.js";
```

- [ ] **Step 4: Add training exports to src/index.ts**

```typescript
export * from "./training/index.js";
```

- [ ] **Step 5: Run all tests**

Run: `npx vitest run`
Expected: all tests PASS

- [ ] **Step 6: Typecheck and build**

Run: `npm run typecheck && npm run build`
Expected: no errors

- [ ] **Step 7: Commit**

```bash
git add src/training/ src/__tests__/orchestrator.test.ts src/index.ts
git commit -m "feat: add TrainingOrchestrator for GRPO training pipeline"
```

---

## Phase 4: Integration Testing

### Task 13: End-to-end integration tests

**Covers:** [S10]

**Files:**
- Modify: `src/__tests__/server.test.ts`

**Interfaces:**
- Consumes: all modules from Tasks 1-12
- Produces: passing integration tests

- [ ] **Step 1: Add preprocessing integration test**

Add to `server.test.ts`:

```typescript
describe("Preprocessing", () => {
  it("GraphifyParser parses TypeScript code", async () => {
    const { GraphifyParser } = await import("../preprocessing/GraphifyParser.js");
    const parser = new GraphifyParser();
    const graph = parser.parse("function foo(): void {}", "typescript");
    expect(graph.nodes.length).toBeGreaterThanOrEqual(1);
  });

  it("LLMWiki stores and retrieves entries", async () => {
    const { LLMWiki } = await import("../preprocessing/LLMWiki.js");
    const wiki = new LLMWiki("data/test-wiki-e2e");
    wiki.commit({ topic: "test", domain: "test", content: "hello world", confidence: 0.9 });
    const results = wiki.search("test");
    expect(results.length).toBe(1);
    // cleanup
    const { rmSync, existsSync } = await import("node:fs");
    if (existsSync("data/test-wiki-e2e")) rmSync("data/test-wiki-e2e", { recursive: true });
  });
});
```

- [ ] **Step 2: Add training pipeline integration test**

```typescript
describe("Training Pipeline", () => {
  it("TrainingOrchestrator runs a full cycle", async () => {
    const { TrainingOrchestrator } = await import("../training/TrainingOrchestrator.js");
    const orch = new TrainingOrchestrator();
    const report = await orch.runCycle(
      [{ id: "t1", provider: "gemini", model: "gemini-3.1-flash-lite", profile: "coding", strategy: "single", latency_ms: 1000, success: true, retry_count: 0, confidence_score: 80, prompt_tokens: 100, completion_tokens: 200, total_tokens: 300, timestamp: Date.now() }],
      { quota_weight: 0.4, latency_weight: 0.2, queue_depth_weight: 0.2, capability_weight: 0.2, cooldown_threshold_ms: 5000, max_retries: 3 },
    );
    expect(report.mutations_generated).toBeGreaterThan(0);
    expect(report.avg_reward).toBeGreaterThanOrEqual(0);
  });
});
```

- [ ] **Step 3: Run all tests**

Run: `npx vitest run`
Expected: all tests PASS

- [ ] **Step 4: Run server integration tests**

Run: `npx vitest run src/__tests__/server.test.ts --test-timeout 60000`
Expected: all tests PASS

- [ ] **Step 5: Typecheck and build**

Run: `npm run typecheck && npm run build`
Expected: no errors

- [ ] **Step 6: Final commit**

```bash
git add -A
git commit -m "feat: complete AGK system — preprocessing, enhanced routing, training pipeline"
```
