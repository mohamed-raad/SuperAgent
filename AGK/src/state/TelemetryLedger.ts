import { globalBus } from "../events/index.js";

export interface ExecutionRecord {
  id: string;
  provider: string;
  model: string;
  profile: string;
  strategy: string;
  latency_ms: number;
  success: boolean;
  retry_count: number;
  confidence_score: number;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  timestamp: number;
}

export class TelemetryLedger {
  private records: ExecutionRecord[] = [];
  private max_records = 10000;

  get size(): number {
    return this.records.length;
  }

  record(entry: ExecutionRecord): void {
    this.records.push(entry);
    if (this.records.length > this.max_records) {
      this.records = this.records.slice(-this.max_records);
    }
  }

  query(fn: (r: ExecutionRecord) => boolean): ExecutionRecord[] {
    return this.records.filter(fn);
  }

  getSuccessRate(provider: string, profile: string): number {
    const matched = this.records.filter(r => r.provider === provider && r.profile === profile);
    if (matched.length === 0) return 0;
    return matched.filter(r => r.success).length / matched.length;
  }

  getAvgLatency(provider: string): number {
    const matched = this.records.filter(r => r.provider === provider);
    if (matched.length === 0) return 0;
    return matched.reduce((a, r) => a + r.latency_ms, 0) / matched.length;
  }

  getBestProvider(profile: string): string | undefined {
    const by_provider = new Map<string, { success: number; total: number }>();
    for (const r of this.records) {
      if (r.profile !== profile) continue;
      const prev = by_provider.get(r.provider) ?? { success: 0, total: 0 };
      prev.total++;
      if (r.success) prev.success++;
      by_provider.set(r.provider, prev);
    }

    let best: { provider: string; rate: number } | undefined;
    for (const [provider, stats] of by_provider) {
      const rate = stats.success / stats.total;
      if (!best || rate > best.rate) {
        best = { provider, rate };
      }
    }

    return best?.provider;
  }

  clear(): void {
    this.records = [];
  }
}

export const globalLedger = new TelemetryLedger();

globalBus.on("router:request_complete", (data: unknown) => {
  const d = data as {
    id: string; provider: string; model: string;
    profile: string; strategy: string;
    latency_ms: number; usage: { prompt_tokens: number; completion_tokens: number; total_tokens: number };
  };
  globalLedger.record({
    id: d.id,
    provider: d.provider,
    model: d.model ?? "",
    profile: d.profile ?? "",
    strategy: d.strategy ?? "",
    latency_ms: d.latency_ms ?? 0,
    success: true,
    retry_count: 0,
    confidence_score: 0,
    prompt_tokens: d.usage?.prompt_tokens ?? 0,
    completion_tokens: d.usage?.completion_tokens ?? 0,
    total_tokens: d.usage?.total_tokens ?? 0,
    timestamp: Date.now(),
  });
});
