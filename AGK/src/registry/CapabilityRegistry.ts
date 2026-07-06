import type { ModelCapability, CapabilityScores, DiscoveredModel } from "../types/index.js";
import { globalBus } from "../events/index.js";

export class CapabilityRegistry {
  private models = new Map<string, ModelCapability>();

  register(model: DiscoveredModel, scores?: Partial<CapabilityScores>): void {
    this.models.set(model.id, {
      ...model,
      scores: {
        coding: scores?.coding ?? 50,
        reasoning: scores?.reasoning ?? 50,
        math: scores?.math ?? 50,
        vision: scores?.vision ?? (model.supports_vision ? 50 : 0),
        tool_use: scores?.tool_use ?? (model.supports_tools ? 50 : 0),
        latency: scores?.latency ?? 50,
        reliability: scores?.reliability ?? 50,
        long_context: scores?.long_context ?? 50,
        instruction_following: scores?.instruction_following ?? 50,
        creativity: scores?.creativity ?? 50,
      },
    });
    globalBus.emit("registry:register", { model: model.id });
  }

  get(modelId: string): ModelCapability | undefined {
    return this.models.get(modelId);
  }

  getAll(): ModelCapability[] {
    return Array.from(this.models.values());
  }

  findByProvider(provider: string): ModelCapability[] {
    return this.getAll().filter(m => m.provider === provider);
  }

  getTopByFacet(facet: keyof CapabilityScores, limit = 5): ModelCapability[] {
    return this.getAll()
      .sort((a, b) => b.scores[facet] - a.scores[facet])
      .slice(0, limit);
  }

  updateScore(modelId: string, facet: keyof CapabilityScores, value: number): void {
    const model = this.models.get(modelId);
    if (!model) return;
    model.scores[facet] = Math.max(0, Math.min(100, value));
    globalBus.emit("registry:score_update", { model: modelId, facet, value });
  }

  remove(modelId: string): void {
    this.models.delete(modelId);
    globalBus.emit("registry:remove", { model: modelId });
  }

  clear(): void {
    this.models.clear();
  }

  async refresh(discoverFn: () => Promise<DiscoveredModel[]>): Promise<void> {
    const discovered = await discoverFn();
    for (const model of discovered) {
      const existing = this.models.get(model.id);
      this.register(model, existing?.scores);
    }
  }
}

export const globalRegistry = new CapabilityRegistry();
