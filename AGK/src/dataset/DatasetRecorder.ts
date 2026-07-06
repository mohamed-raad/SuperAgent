import { globalBus } from "../events/index.js";

export interface DatasetEntry {
  id: string;
  timestamp: number;
  prompt: unknown;
  model: string;
  provider: string;
  output: unknown;
  latency_ms: number;
  usage: { prompt_tokens: number; completion_tokens: number; total_tokens: number };
  profile: string;
  strategy: string;
}

export class DatasetRecorder {
  private entries: DatasetEntry[] = [];
  private max_entries = 50000;

  get all(): readonly DatasetEntry[] {
    return this.entries;
  }

  get size(): number {
    return this.entries.length;
  }

  record(entry: DatasetEntry): void {
    this.entries.push(entry);
    if (this.entries.length > this.max_entries) {
      this.entries = this.entries.slice(-this.max_entries);
    }
  }

  query(fn: (e: DatasetEntry) => boolean): DatasetEntry[] {
    return this.entries.filter(fn);
  }

  findByModel(model: string): DatasetEntry[] {
    return this.entries.filter(e => e.model === model);
  }

  findByProvider(provider: string): DatasetEntry[] {
    return this.entries.filter(e => e.provider === provider);
  }

  exportJSONL(): string {
    return this.entries.map(e => JSON.stringify(e)).join("\n");
  }

  exportByModel(): Map<string, DatasetEntry[]> {
    const by_model = new Map<string, DatasetEntry[]>();
    for (const entry of this.entries) {
      const existing = by_model.get(entry.model) ?? [];
      existing.push(entry);
      by_model.set(entry.model, existing);
    }
    return by_model;
  }

  clear(): void {
    this.entries = [];
  }
}

export const globalDataset = new DatasetRecorder();

globalBus.on("router:request_complete", (data: unknown) => {
  const d = data as {
    id: string; provider: string; model: string;
    profile: string; strategy: string;
    latency_ms: number; usage: { prompt_tokens: number; completion_tokens: number; total_tokens: number };
  };
  globalDataset.record({
    id: globalDataset.size.toString(),
    timestamp: Date.now(),
    prompt: null,
    model: d.model ?? "",
    provider: d.provider,
    output: null,
    latency_ms: d.latency_ms ?? 0,
    usage: d.usage ?? { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
    profile: d.profile ?? "",
    strategy: d.strategy ?? "",
  });
});
