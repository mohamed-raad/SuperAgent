export interface GatewayParams {
  quota_weight: number;
  latency_weight: number;
  queue_depth_weight: number;
  capability_weight: number;
  cooldown_threshold_ms: number;
  max_retries: number;
}

export class NESOptimizer {
  private population_size = 10;
  private sigma = 0.1;

  evolve(params: GatewayParams, eval_fn: (p: GatewayParams) => number, generations = 5): GatewayParams {
    let best = { ...params };
    let best_score = eval_fn(best);

    for (let gen = 0; gen < generations; gen++) {
      const population: GatewayParams[] = [];
      const scores: number[] = [];

      for (let i = 0; i < this.population_size; i++) {
        const mutated = this.mutate(best, this.sigma);
        population.push(mutated);
        scores.push(eval_fn(mutated));
      }

      const max_idx = scores.indexOf(Math.max(...scores));
      if (scores[max_idx]! > best_score) {
        best = population[max_idx]!;
        best_score = scores[max_idx]!;
      }

      this.sigma *= 0.95;
    }

    return best;
  }

  mutate(params: GatewayParams, sigma: number): GatewayParams {
    const gaussian = () => {
      const u1 = Math.random();
      const u2 = Math.random();
      return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    };

    return {
      quota_weight: Math.max(0, Math.min(1, params.quota_weight + gaussian() * sigma)),
      latency_weight: Math.max(0, Math.min(1, params.latency_weight + gaussian() * sigma)),
      queue_depth_weight: Math.max(0, Math.min(1, params.queue_depth_weight + gaussian() * sigma)),
      capability_weight: Math.max(0, Math.min(1, params.capability_weight + gaussian() * sigma)),
      cooldown_threshold_ms: Math.max(1000, params.cooldown_threshold_ms + gaussian() * sigma * 1000),
      max_retries: Math.max(1, Math.min(10, Math.round(params.max_retries + gaussian() * sigma))),
    };
  }
}
