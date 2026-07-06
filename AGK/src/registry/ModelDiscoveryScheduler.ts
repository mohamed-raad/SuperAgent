import { globalRegistry } from "./CapabilityRegistry.js";
import { globalRouter } from "../router/index.js";
import { globalCache } from "../state/CacheService.js";
import { globalBus } from "../events/index.js";

export class ModelDiscoveryScheduler {
  private timer: ReturnType<typeof setInterval> | null = null;
  private interval_ms: number;

  constructor(interval_ms?: number) {
    this.interval_ms = interval_ms ?? parseInt(process.env["DISCOVERY_INTERVAL_MS"] ?? String(21 * 24 * 60 * 60 * 1000), 10);
  }

  async discoverAll(): Promise<void> {
    const providers = globalRouter.getProviderNames();

    await Promise.all(providers.map(async provider => {
      try {
        const adapter = globalRouter.getProvider(provider);
        if (!adapter) return;

        const cached = globalCache.get<ReturnType<typeof adapter.models>>(`discovery:${provider}`);
        if (cached) {
          return;
        }

        const models = await adapter.models();
        for (const model of models) {
          globalRegistry.register(model);
        }
        globalBus.emit("discovery:models_fetched", { provider, models });
      } catch (error) {
        globalBus.emit("discovery:error", { provider, error: String(error) });
      }
    }));
  }

  start(): void {
    this.discoverAll();
    this.timer = setInterval(() => this.discoverAll(), this.interval_ms);
  }

  stop(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}

export const globalDiscovery = new ModelDiscoveryScheduler();
