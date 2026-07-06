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

const JS_PATTERNS = TS_PATTERNS;

function estimateTokens(text: string): number {
  return Math.ceil(text.split(/\s+/).length * 1.3);
}

export class GraphifyParser {
  parse(content: string, language: string): ParsedGraph {
    if (!content.trim()) {
      return { nodes: [], edges: [], language, token_estimate: 0 };
    }

    const patterns =
      language === "python" ? PY_PATTERNS :
      language === "javascript" ? JS_PATTERNS :
      TS_PATTERNS;

    const nodes: GraphNode[] = [];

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
