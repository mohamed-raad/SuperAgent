import type { ModelCapability } from "../types/index.js";
import { globalState } from "../state/index.js";
import { globalRegistry } from "../registry/index.js";

export interface JointCost {
  provider: string;
  model: string;
  cost: number;
}

export class LoadBalancer {
  select(
    candidates: Array<{ provider: string; model: string }>,
    preferred_facet?: keyof ModelCapability["scores"],
  ): JointCost[] {
    const scored: JointCost[] = [];

    for (const c of candidates) {
      const state = globalState.get(c.provider);
      if (!state) continue;
      if (globalState.isOnCooldown(c.provider)) continue;

      const capability = globalRegistry.get(c.model);
      const facet_score = capability && preferred_facet
        ? capability.scores[preferred_facet] / 100
        : 0.5;

      const quota_ratio = globalState.getQuotaRatio(c.provider);
      const queue_depth = state.latency_history_ms.length;
      const avg_latency = state.latency_history_ms.length > 0
        ? state.latency_history_ms.reduce((a, b) => a + b, 0) / state.latency_history_ms.length
        : 50;
      const latency_score = Math.max(0, 1 - avg_latency / 5000);

      const cost = (1 - quota_ratio) * 0.4
        + (queue_depth > 10 ? 0.3 : 0)
        + (1 - latency_score) * 0.2
        + (1 - facet_score) * 0.1;

      scored.push({ provider: c.provider, model: c.model, cost });
    }

    return scored.sort((a, b) => a.cost - b.cost);
  }

  best(
    candidates: Array<{ provider: string; model: string }>,
    preferred_facet?: keyof ModelCapability["scores"],
  ): JointCost | undefined {
    return this.select(candidates, preferred_facet)[0];
  }
}

export const globalLoadBalancer = new LoadBalancer();
