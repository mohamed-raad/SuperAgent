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
