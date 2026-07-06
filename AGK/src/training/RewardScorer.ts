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
