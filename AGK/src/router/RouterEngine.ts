import type {
  RouterRequest, RouterResponse, DAGDefinition, DAGNode,
} from "../types/index.js";
import type { ChatInput, ChatOutput, ProviderAdapter } from "../types/index.js";
import { globalState } from "../state/index.js";
import { globalProfiles } from "../profiles/index.js";
import { globalLoadBalancer } from "./LoadBalancer.js";
import { globalRetryPolicy } from "./RetryPolicy.js";
import { globalBus } from "../events/index.js";
import { recordTokens, displayStatus } from "../state/TokenDisplay.js";

const GATEWAY_MODELS = new Set([
  "Autonomous-Gateway-Kernel", "AGK", "agk", "autonomous-gateway-kernel",
]);

export class RouterEngine {
  private providers = new Map<string, ProviderAdapter>();

  register(name: string, adapter: ProviderAdapter): void {
    this.providers.set(name, adapter);
    globalState.register(name);
    globalBus.emit("router:provider_registered", { name });
  }

  getProvider(name: string): ProviderAdapter | undefined {
    return this.providers.get(name);
  }

  getProviderNames(): string[] {
    return Array.from(this.providers.keys());
  }

  getLoadBalancer(): typeof globalLoadBalancer {
    return globalLoadBalancer;
  }

  getTracker(): typeof globalState {
    return globalState;
  }

  async route(request: RouterRequest): Promise<RouterResponse> {
    const start = Date.now();
    globalBus.emit("router:request_start", { id: request.id, profile: request.profile });

    try {
      const profile = globalProfiles.get(request.profile);

      const is_coding = request.profile === "coding";
      const all_primary = profile.primary.map(c => ({ provider: c.provider, model: c.model }));
      const all_parallel = profile.parallel.map(c => ({ provider: c.provider, model: c.model }));
      const all_fallback = profile.fallback.map(c => ({ provider: c.provider, model: c.model }));

      const filterCerebras = (candidates: Array<{ provider: string; model: string }>) =>
        candidates.filter(c => {
          if (c.provider === "cerebras" && !is_coding) return false;
          return true;
        });

      const primary_tier = filterCerebras(all_primary);
      const parallel_tier = filterCerebras(all_parallel);
      const fallback_tier = filterCerebras(all_fallback);
      const all_tiers = [primary_tier, parallel_tier, fallback_tier];

      const MAX_TIERS = 3;
      for (let tier_index = 0; tier_index < MAX_TIERS; tier_index++) {
        const candidates = all_tiers[tier_index];
        if (!candidates || candidates.length === 0) continue;

        const selected = globalLoadBalancer.best(candidates);
        if (!selected) continue;

        const adapter = this.providers.get(selected.provider);
        if (!adapter) continue;

        try {
          const chat_input = request.input as Parameters<ProviderAdapter["chat"]>[0];
          const output = await this.executeWithRetry(adapter, chat_input);

          const latency_ms = Date.now() - start;
          globalState.recordLatency(selected.provider, latency_ms);
          globalState.recordSuccess(selected.provider);

          globalBus.emit("router:request_complete", {
            id: request.id,
            provider: selected.provider,
            model: output.model,
            profile: request.profile,
            strategy: request.strategy,
            latency_ms,
            usage: output.usage,
            tier: tier_index,
          });

          return this.buildResponse(request, output, selected.provider, latency_ms);
        } catch (error) {
          globalState.recordError(selected.provider);
          const errMsg = error instanceof Error ? error.message : String(error);
          console.error(`[Router] Provider ${selected.provider} failed (tier ${tier_index}): ${errMsg}`);
          globalBus.emit("router:provider_failed", { id: request.id, provider: selected.provider, tier: tier_index, error: errMsg });
          if (tier_index === MAX_TIERS - 1) throw new Error(`All providers failed. Last error: ${errMsg}`);
        }
      }

      throw new Error("All provider tiers exhausted");
    } catch (error) {
      globalBus.emit("router:request_error", { id: request.id, error: String(error) });
      throw error;
    }
  }

  private buildResponse(
    request: RouterRequest, output: ChatOutput, provider: string, latency_ms: number,
  ): RouterResponse {
    const choice = output.choices[0];
    return {
      id: request.id,
      output: choice ?? output,
      model_used: output.model,
      provider_used: provider,
      latency_ms,
      usage: output.usage,
    };
  }

  async routeWithTiers(
    request: RouterRequest,
    tiers: Array<Array<{ provider: string; model: string }>>,
  ): Promise<RouterResponse> {
    const start = Date.now();
    globalBus.emit("router:request_start", { id: request.id, profile: request.profile });

    try {
      const MAX_TIERS = tiers.length;
      for (let tier_index = 0; tier_index < MAX_TIERS; tier_index++) {
        const candidates = tiers[tier_index];
        if (!candidates || candidates.length === 0) {
          console.log(`[Router] Tier ${tier_index}: empty, skipping`);
          continue;
        }

        console.log(`[Router] Tier ${tier_index}: ${candidates.map(c => `${c.provider}/${c.model}`).join(", ")}`);
        const selected = globalLoadBalancer.best(candidates);
        if (!selected) {
          console.log(`[Router] Tier ${tier_index}: load balancer returned no candidate (all on cooldown?)`);
          continue;
        }

        console.log(`[Router] Tier ${tier_index}: selected ${selected.provider}/${selected.model}`);
        const adapter = this.providers.get(selected.provider);
        if (!adapter) {
          console.log(`[Router] Tier ${tier_index}: no adapter registered for "${selected.provider}"`);
          continue;
        }

        try {
          const chat_input = this.stripGatewayModel(request.input as ChatInput);
          console.log(`[Router] Sending to ${selected.provider} model=${chat_input.model ?? "(default)"}`);
          const output = await this.executeWithRetry(adapter, chat_input);

          const latency_ms = Date.now() - start;
          globalState.recordLatency(selected.provider, latency_ms);
          globalState.recordSuccess(selected.provider);

          // Track token usage and display progress bar
          const total_tokens = output.usage?.total_tokens ?? 0;
          recordTokens(selected.provider, output.model ?? "unknown", total_tokens);
          displayStatus();

          globalBus.emit("router:request_complete", {
            id: request.id,
            provider: selected.provider,
            model: output.model,
            profile: request.profile,
            strategy: request.strategy,
            latency_ms,
            usage: output.usage,
            tier: tier_index,
          });

          return this.buildResponse(request, output, selected.provider, latency_ms);
        } catch (error) {
          globalState.recordError(selected.provider);
          const errMsg = error instanceof Error ? error.message : String(error);
          console.error(`[Router] Provider ${selected.provider} failed (tier ${tier_index}): ${errMsg}`);
          globalBus.emit("router:provider_failed", { id: request.id, provider: selected.provider, tier: tier_index, error: errMsg });
          if (tier_index === MAX_TIERS - 1) throw new Error(`All providers failed. Last error: ${errMsg}`);
        }
      }

      throw new Error("All provider tiers exhausted");
    } catch (error) {
      globalBus.emit("router:request_error", { id: request.id, error: String(error) });
      throw error;
    }
  }

  async routeDAG(dag: DAGDefinition): Promise<RouterResponse[]> {
    const results = new Map<string, RouterResponse>();

    const buildGraph = (): Map<string, DAGNode> => {
      const map = new Map<string, DAGNode>();
      for (const node of dag.nodes) map.set(node.id, node);
      return map;
    };

    buildGraph();
    const in_degree = new Map<string, number>();
    for (const node of dag.nodes) {
      in_degree.set(node.id, 0);
    }
    for (const node of dag.nodes) {
      for (const _dep of node.depends_on) {
        in_degree.set(node.id, (in_degree.get(node.id) ?? 0) + 1);
      }
    }

    let remaining = dag.nodes.length;

    while (remaining > 0) {
      const ready = dag.nodes.filter(n => {
        if (results.has(n.id)) return false;
        return (in_degree.get(n.id) ?? 0) === 0;
      });

      if (ready.length === 0) throw new Error("DAG cycle detected or unreachable nodes");

      await Promise.all(ready.map(async node => {
        const response = await this.route({
          id: node.id,
          profile: node.profile,
          strategy: node.strategy,
          input: {},
          metadata: {},
        });
        results.set(node.id, response);
        for (const other of dag.nodes) {
          if (other.depends_on.includes(node.id)) {
            in_degree.set(other.id, (in_degree.get(other.id) ?? 1) - 1);
          }
        }
      }));

      remaining -= ready.length;
    }

    return Array.from(results.values());
  }

  private stripGatewayModel(input: ChatInput): ChatInput {
    if (input.model && GATEWAY_MODELS.has(input.model)) {
      const { model: _, ...rest } = input;
      return rest as ChatInput;
    }
    return input;
  }

  private async executeWithRetry(
    adapter: ProviderAdapter,
    input: ChatInput,
  ): Promise<ChatOutput> {
    const clean_input = this.stripGatewayModel(input);
    let lastError: Error | undefined;
    let attempt = 0;

    while (true) {
      try {
        const result = await adapter.chat(clean_input);
        globalState.recordSuccess(adapter.constructor.name.toLowerCase());
        return result;
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));
        const status = this.extractStatus(error);
        if (!globalRetryPolicy.shouldRetry(attempt, status)) throw lastError;
        globalState.recordError(adapter.constructor.name.toLowerCase());
        await globalRetryPolicy.wait(attempt);
        attempt++;
      }
    }
  }

  private extractStatus(error: unknown): number {
    if (error && typeof error === "object" && "status" in error) {
      return (error as { status: number }).status;
    }
    const msg = String(error);
    const match = msg.match(/\b(4\d\d|5\d\d)\b/);
    return match ? parseInt(match[1]!, 10) : 500;
  }
}

export const globalRouter = new RouterEngine();
