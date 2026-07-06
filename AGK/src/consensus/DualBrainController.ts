import type { RouterRequest, RouterResponse, ChatInput } from "../types/index.js";
import { globalRouter } from "../router/index.js";
import { globalState } from "../state/index.js";
import { globalBus } from "../events/index.js";
import { wrapWithBrainContext } from "../engine/RolePrompts.js";

export interface BrainRecommendation {
  plan: string;
  recommendation: string;
  confidence: number;
  brain: "gemini" | "gemma";
}

export class DualBrainController {
  async orchestrate(request: RouterRequest): Promise<RouterResponse> {
    globalBus.emit("dualbrain:start", { id: request.id });

    const base_input = request.input as ChatInput;

    // Build provider health context for both brains
    const health_lines: string[] = [];
    for (const [provider, state] of globalState.getAll()) {
      const online = state.health.online ? "ONLINE" : "OFFLINE";
      const quota = Math.round(globalState.getQuotaRatio(provider) * 100);
      health_lines.push(`${provider}: ${online}, quota:${quota}%`);
    }
    const health_context = health_lines.join("\n");

    // Gemini: rapid planning perspective
    const gemini_input = wrapWithBrainContext(base_input, "gemini", health_context);
    const gemini_request: RouterRequest = {
      ...request,
      id: `${request.id}_gemini`,
      input: gemini_input,
      metadata: {
        ...request.metadata,
        brain: "gemini",
        role: "rapid_planner",
      },
    };

    // Gemma: deep validation perspective
    const gemma_input = wrapWithBrainContext(base_input, "gemma", health_context);
    const gemma_request: RouterRequest = {
      ...request,
      id: `${request.id}_gemma`,
      input: gemma_input,
      metadata: {
        ...request.metadata,
        brain: "gemma",
        role: "deep_validator",
      },
    };

    // Both brains run concurrently
    const [gemini_result, gemma_result] = await Promise.all([
      globalRouter.route(gemini_request),
      globalRouter.route(gemma_request),
    ]);

    const gemini_rec = this.parseRecommendation(gemini_result, "gemini");
    const gemma_rec = this.parseRecommendation(gemma_result, "gemma");

    globalBus.emit("dualbrain:recommendations", {
      id: request.id,
      gemini: gemini_rec,
      gemma: gemma_rec,
    });

    const merged = this.negotiate(gemini_rec, gemma_rec);

    const execution_request: RouterRequest = {
      ...request,
      id: `${request.id}_exec`,
      metadata: {
        ...request.metadata,
        merged_plan: merged.plan,
        gemini_confidence: gemini_rec.confidence,
        gemma_confidence: gemma_rec.confidence,
        negotiation_source: merged.source,
      },
    };

    const result = await globalRouter.route(execution_request);

    globalBus.emit("dualbrain:complete", { id: request.id, source: merged.source });
    return result;
  }

  private parseRecommendation(response: RouterResponse, brain: "gemini" | "gemma"): BrainRecommendation {
    const content = extractContent(response.output);

    // Try to extract a confidence score from the response
    let confidence = brain === "gemini" ? 70 : 80;
    const conf_match = content.match(/confidence[:\s]*(\d+)/i);
    if (conf_match) {
      confidence = parseInt(conf_match[1]!, 10);
    }

    return {
      plan: content.slice(0, 500),
      recommendation: content,
      confidence,
      brain,
    };
  }

  private negotiate(
    gemini: BrainRecommendation,
    gemma: BrainRecommendation,
  ): { plan: string; source: string } {
    const health_report: Array<{ provider: string; online: boolean; quota_ratio: number }> = [];
    for (const [provider, state] of globalState.getAll()) {
      health_report.push({
        provider,
        online: state.health.online,
        quota_ratio: globalState.getQuotaRatio(provider),
      });
    }

    const available_providers = health_report
      .filter(h => h.online && h.quota_ratio > 0.1)
      .map(h => h.provider);

    if (available_providers.length === 0) {
      return { plan: gemini.plan, source: "gemini" };
    }

    // Weight by confidence scores
    if (gemma.confidence > gemini.confidence + 10) {
      return { plan: gemma.plan, source: "gemma" };
    }
    if (gemini.confidence > gemma.confidence + 10) {
      return { plan: gemini.plan, source: "gemini" };
    }

    // Close confidence — merge both plans by concatenating unique insights
    const gemini_insights = gemini.plan.split(/[.!?]+/).map(s => s.trim()).filter(Boolean);
    const gemma_insights = gemma.plan.split(/[.!?]+/).map(s => s.trim()).filter(Boolean);
    const merged_insights: string[] = [...gemini_insights];

    for (const insight of gemma_insights) {
      const is_new = !gemini_insights.some(g => this.similar(g, insight));
      if (is_new) merged_insights.push(insight);
    }

    return {
      plan: merged_insights.join(". ") + ".",
      source: "merged",
    };
  }

  private similar(a: string, b: string): boolean {
    const a_words = new Set(a.toLowerCase().split(/\s+/));
    const b_words = new Set(b.toLowerCase().split(/\s+/));
    let overlap = 0;
    for (const w of a_words) {
      if (b_words.has(w)) overlap++;
    }
    const total = a_words.size + b_words.size - overlap;
    return total > 0 ? overlap / total > 0.5 : false;
  }
}

function extractContent(output: unknown): string {
  if (output && typeof output === "object" && "message" in output) {
    return String((output as { message: { content?: string } }).message.content ?? "");
  }
  return String(output);
}

export const globalDualBrain = new DualBrainController();
