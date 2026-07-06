import { globalDataset, type DatasetEntry } from "./DatasetRecorder.js";
import { globalLedger } from "../state/TelemetryLedger.js";

export interface DatasetSplit {
  train: DatasetEntry[];
  test: DatasetEntry[];
  name: string;
}

export class DatasetService {
  private splits = new Map<string, DatasetSplit>();

  createSplit(name: string, provider?: string, model?: string, train_ratio = 0.8): DatasetSplit {
    let entries = globalDataset.all;
    if (provider) entries = entries.filter(e => e.provider === provider);
    if (model) entries = entries.filter(e => e.model === model);

    const shuffled = [...entries].sort(() => Math.random() - 0.5);
    const split_idx = Math.floor(shuffled.length * train_ratio);

    const split: DatasetSplit = {
      name,
      train: shuffled.slice(0, split_idx),
      test: shuffled.slice(split_idx),
    };

    this.splits.set(name, split);
    return split;
  }

  getSplit(name: string): DatasetSplit | undefined {
    return this.splits.get(name);
  }

  compareModelPerformance(modelA: string, modelB: string): {
    modelA: { avg_latency: number; count: number };
    modelB: { avg_latency: number; count: number };
  } {
    const a_records = globalLedger.query(r => r.model === modelA);
    const b_records = globalLedger.query(r => r.model === modelB);

    return {
      modelA: {
        avg_latency: a_records.length > 0 ? a_records.reduce((s, r) => s + r.latency_ms, 0) / a_records.length : 0,
        count: a_records.length,
      },
      modelB: {
        avg_latency: b_records.length > 0 ? b_records.reduce((s, r) => s + r.latency_ms, 0) / b_records.length : 0,
        count: b_records.length,
      },
    };
  }

  getProviderRankings(profile: string): Array<{ provider: string; success_rate: number; avg_latency: number; count: number }> {
    const by_provider = new Map<string, { success: number; total: number; latencies: number[] }>();

    const records = globalLedger.query(r => r.profile === profile);
    for (const r of records) {
      const prev = by_provider.get(r.provider) ?? { success: 0, total: 0, latencies: [] };
      prev.total++;
      if (r.success) prev.success++;
      prev.latencies.push(r.latency_ms);
      by_provider.set(r.provider, prev);
    }

    return Array.from(by_provider.entries())
      .map(([provider, stats]) => ({
        provider,
        success_rate: stats.total > 0 ? stats.success / stats.total : 0,
        avg_latency: stats.latencies.length > 0 ? stats.latencies.reduce((a, b) => a + b, 0) / stats.latencies.length : 0,
        count: stats.total,
      }))
      .sort((a, b) => b.success_rate - a.success_rate || a.avg_latency - b.avg_latency);
  }

  exportDatasetJSONL(provider?: string, model?: string): string {
    let entries = globalDataset.all;
    if (provider) entries = entries.filter(e => e.provider === provider);
    if (model) entries = entries.filter(e => e.model === model);
    return entries.map(e => JSON.stringify(e)).join("\n");
  }
}

export const globalDatasetService = new DatasetService();
