import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

interface GraphNode {
  id: string;
  label: string;
  file_type: string;
  source_file: string;
  source_location: string;
  community: number;
  norm_label: string;
}

interface GraphLink {
  source: string;
  target: string;
  relation: string;
  confidence: string;
  weight: number;
  source_file: string;
  source_location: string;
  confidence_score: number;
}

interface GraphData {
  nodes: GraphNode[];
  links: GraphLink[];
  directed: boolean;
  multigraph: boolean;
}

interface QueryResult {
  nodes: GraphNode[];
  links: GraphLink[];
  summary: string;
}

export class GraphifyClient {
  private graph: GraphData | null = null;
  private graphPath: string;
  private nodeIndex = new Map<string, GraphNode>();
  private adjacency = new Map<string, Array<{ target: string; relation: string; weight: number }>>();

  constructor(graphDir = "graphify-out") {
    this.graphPath = join(process.cwd(), graphDir, "graph.json");
  }

  load(): boolean {
    if (!existsSync(this.graphPath)) {
      console.log("[GraphifyClient] No graph.json found at", this.graphPath);
      return false;
    }

    try {
      const raw = readFileSync(this.graphPath, "utf-8");
      this.graph = JSON.parse(raw) as GraphData;

      // Build index
      for (const node of this.graph.nodes) {
        this.nodeIndex.set(node.id, node);
        this.nodeIndex.set(node.norm_label.toLowerCase(), node);
      }

      // Build adjacency list
      for (const link of this.graph.links) {
        const neighbors = this.adjacency.get(link.source) ?? [];
        neighbors.push({ target: link.target, relation: link.relation, weight: link.weight });
        this.adjacency.set(link.source, neighbors);
      }

      console.log(`[GraphifyClient] Loaded graph: ${this.graph.nodes.length} nodes, ${this.graph.links.length} edges`);
      return true;
    } catch (error) {
      console.error("[GraphifyClient] Failed to load graph:", error);
      return false;
    }
  }

  query(question: string, maxNodes = 20): QueryResult {
    if (!this.graph) {
      return { nodes: [], links: [], summary: "Graph not loaded" };
    }

    const keywords = question.toLowerCase().split(/\s+/).filter(w => w.length > 2);

    // Score nodes by keyword relevance
    const scored = this.graph.nodes
      .map(node => ({
        node,
        score: keywords.reduce((acc, kw) => {
          if (node.norm_label.toLowerCase().includes(kw)) return acc + 3;
          if (node.label.toLowerCase().includes(kw)) return acc + 2;
          if (node.source_file.toLowerCase().includes(kw)) return acc + 1;
          return acc;
        }, 0),
      }))
      .filter(({ score }) => score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, maxNodes);

    const nodeIds = new Set(scored.map(s => s.node.id));
    const relevantNodes = scored.map(s => s.node);

    // Get edges between relevant nodes
    const relevantLinks = this.graph.links.filter(
      link => nodeIds.has(link.source) || nodeIds.has(link.target),
    );

    // Build summary
    const summary = relevantNodes
      .map(n => `[${n.file_type}] ${n.label} (${n.source_file})`)
      .join("\n");

    return { nodes: relevantNodes, links: relevantLinks, summary };
  }

  getNeighbors(nodeId: string, depth = 1): QueryResult {
    if (!this.graph) {
      return { nodes: [], links: [], summary: "Graph not loaded" };
    }

    const visited = new Set<string>();
    const resultNodes: GraphNode[] = [];
    const resultLinks: GraphLink[] = [];

    const traverse = (id: string, currentDepth: number) => {
      if (currentDepth > depth || visited.has(id)) return;
      visited.add(id);

      const node = this.nodeIndex.get(id);
      if (node) resultNodes.push(node);

      const neighbors = this.adjacency.get(id) ?? [];
      for (const { target } of neighbors) {
        if (!visited.has(target)) {
          const link = this.graph!.links.find(
            l => l.source === id && l.target === target,
          );
          if (link) resultLinks.push(link);
          traverse(target, currentDepth + 1);
        }
      }
    };

    traverse(nodeId, 0);

    const summary = resultNodes
      .map(n => `[${n.file_type}] ${n.label}`)
      .join("\n");

    return { nodes: resultNodes, links: resultLinks, summary };
  }

  getCommunityNodes(communityId: number): GraphNode[] {
    if (!this.graph) return [];
    return this.graph.nodes.filter(n => n.community === communityId);
  }

  getStats(): { nodes: number; links: number; communities: number } {
    if (!this.graph) return { nodes: 0, links: 0, communities: 0 };
    const communities = new Set(this.graph.nodes.map(n => n.community));
    return {
      nodes: this.graph.nodes.length,
      links: this.graph.links.length,
      communities: communities.size,
    };
  }

  getContextForPrompt(prompt: string, maxTokens = 1500): string {
    const result = this.query(prompt, 10);
    if (result.nodes.length === 0) return "";

    const parts: string[] = ["## Codebase Knowledge Graph Context"];
    parts.push(result.summary);

    if (result.links.length > 0) {
      parts.push("\nKey relationships:");
      for (const link of result.links.slice(0, 10)) {
        const source = this.nodeIndex.get(link.source);
        const target = this.nodeIndex.get(link.target);
        if (source && target) {
          parts.push(`  ${source.label} --${link.relation}--> ${target.label}`);
        }
      }
    }

    const text = parts.join("\n");
    // Rough token estimate
    const tokens = Math.ceil(text.split(/\s+/).length * 1.3);
    if (tokens > maxTokens) {
      return text.slice(0, Math.ceil(maxTokens / 1.3)) + "\n...[truncated]";
    }
    return text;
  }
}

export const globalGraphify = new GraphifyClient();
