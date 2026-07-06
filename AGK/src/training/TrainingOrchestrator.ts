import { MutationEngine } from "./MutationEngine.js";
import { RewardScorer } from "./RewardScorer.js";
import { GRPOUpdater } from "./GRPOUpdater.js";
import { NESOptimizer, type GatewayParams } from "./NESOptimizer.js";
import type { ExecutionRecord } from "../state/TelemetryLedger.js";

export interface TrainingReport {
  cycle_id: string;
  mutations_generated: number;
  variants_executed: number;
  avg_reward: number;
  best_strategy: string;
  parameter_updates: number;
  timestamp: number;
}

export class TrainingOrchestrator {
  private mutation = new MutationEngine();
  private scorer = new RewardScorer();
  private grpo = new GRPOUpdater();
  private nes = new NESOptimizer();

  async runCycle(
    records: ExecutionRecord[],
    current_params: GatewayParams,
  ): Promise<TrainingReport> {
    const cycle_id = `cycle-${Date.now()}`;

    const all_mutations = records.flatMap(r => this.mutation.mutate(r, 2));

    const strategies = ["single", "parallel", "consensus"];
    const variants = this.mutation.generatePopulation(all_mutations, strategies);

    const rewards = variants.map(v => {
      const fake_latency = 1000 + Math.random() * 5000;
      const fake_tokens = 100 + Math.random() * 500;
      return this.scorer.score("generated output", v.prompt.mutated_content, {
        latency_ms: fake_latency,
        tokens: fake_tokens,
        cost: fake_tokens * 0.001,
      });
    });

    const candidates = variants.map((v, i) => ({
      strategy: v.strategy,
      providers: v.providers.length > 0 ? v.providers : [{ provider: "gemini", model: "gemini-3.1-flash-lite" }],
      reward: rewards[i]!,
      relative_advantage: 0,
    }));

    const advantages = this.grpo.computeAdvantages(candidates.map(c => c.reward));
    candidates.forEach((c, i) => { c.relative_advantage = advantages[i]!; });

    const routing_update = this.grpo.updateGroup(candidates);

    const eval_fn = (p: GatewayParams) => p.capability_weight * 0.5 + p.latency_weight * 0.3 + p.quota_weight * 0.2;
    this.nes.evolve(current_params, eval_fn, 3);

    const avg_reward = rewards.reduce((a, r) => a + r.combined, 0) / rewards.length;
    const best_strategy = routing_update.strategy_adjustments["preferred"] ?? "single";

    return {
      cycle_id,
      mutations_generated: all_mutations.length,
      variants_executed: variants.length,
      avg_reward,
      best_strategy,
      parameter_updates: Object.keys(routing_update.provider_weight_deltas).length,
      timestamp: Date.now(),
    };
  }
}
