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

    const by_strategy = new Map<string, RoutingCandidate[]>();
    for (const c of candidates) {
      const list = by_strategy.get(c.strategy) ?? [];
      list.push(c);
      by_strategy.set(c.strategy, list);
    }

    for (const [, group] of by_strategy) {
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
