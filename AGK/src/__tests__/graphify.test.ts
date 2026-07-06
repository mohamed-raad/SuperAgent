import { describe, it, expect } from "vitest";
import { GraphifyClient } from "../preprocessing/GraphifyClient.js";
import { GraphifyParser } from "../preprocessing/GraphifyParser.js";

describe("GraphifyClient (system-wide knowledge graph)", () => {
  const client = new GraphifyClient("graphify-out");

  it("loads the graph successfully", () => {
    const loaded = client.load();
    expect(loaded).toBe(true);
  });

  it("returns correct stats", () => {
    const stats = client.getStats();
    expect(stats.nodes).toBeGreaterThan(0);
    expect(stats.links).toBeGreaterThan(0);
    expect(stats.communities).toBeGreaterThan(0);
  });

  it("queries by keyword", () => {
    const result = client.query("router engine");
    expect(result.nodes.length).toBeGreaterThan(0);
    expect(result.summary.length).toBeGreaterThan(0);
  });

  it("gets neighbors of a node", () => {
    const result = client.getNeighbors("package_json", 1);
    expect(result.nodes.length).toBeGreaterThanOrEqual(1);
  });

  it("returns context for prompt", () => {
    const ctx = client.getContextForPrompt("routing engine");
    expect(typeof ctx).toBe("string");
  });

  it("handles missing graph gracefully", () => {
    const missing = new GraphifyClient("nonexistent-dir");
    const loaded = missing.load();
    expect(loaded).toBe(false);
    const result = missing.query("test");
    expect(result.nodes).toHaveLength(0);
  });
});

describe("GraphifyParser (per-request parsing)", () => {
  const parser = new GraphifyParser();

  it("parses TypeScript into graph nodes", () => {
    const code = `
      function hello(name: string): string { return "Hello " + name; }
      class Foo { bar(): void {} }
    `;
    const graph = parser.parse(code, "typescript");
    expect(graph.nodes.length).toBeGreaterThanOrEqual(2);
    expect(graph.nodes.some(n => n.type === "function")).toBe(true);
    expect(graph.nodes.some(n => n.type === "class")).toBe(true);
  });

  it("parses Python code", () => {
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
      function calculateTotal(items: number[]): number { return items.reduce((a, b) => a + b, 0); }
      function formatCurrency(amount: number): string { return "$" + amount.toFixed(2); }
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
