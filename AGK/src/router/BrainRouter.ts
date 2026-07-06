import type {
  RouterRequest, BrainRoutingDecision, PipelineProfile, ExecutionStrategy,
} from "../types/index.js";
import { globalRouter } from "./RouterEngine.js";
import { globalRegistry } from "../registry/index.js";
import { globalState } from "../state/index.js";
import { globalBus } from "../events/index.js";
import { globalGraphify, GraphifyParser, LLMWiki } from "../preprocessing/index.js";
import { recordBrainUse } from "../state/TokenDisplay.js";

const graphParser = new GraphifyParser();
const wiki = new LLMWiki();
let graphLoaded = false;

try {
  graphLoaded = globalGraphify.load();
} catch {
  console.log("[BrainRouter] Graphify graph not available, proceeding without system knowledge");
}

const VALID_PROFILES: PipelineProfile[] = [
  "coding", "reasoning", "research", "writing",
  "agent_tool_calling", "architecture_planning",
];

const VALID_STRATEGIES: ExecutionStrategy[] = [
  "single", "parallel", "consensus", "debate",
  "planner_workers", "reviewer", "tree_of_thought",
];

function isBrainProfile(v: string): v is PipelineProfile {
  return VALID_PROFILES.includes(v as PipelineProfile);
}

function isBrainStrategy(v: string): v is ExecutionStrategy {
  return VALID_STRATEGIES.includes(v as ExecutionStrategy);
}

// ── Dual Brain Models ──────────────────────────────────────────────
// Gemini 3.1 Flash-Lite: 500 RPD — rapid planner, intent classification
// Gemma 4 31B:           1500 RPD — deep validator, code analysis
interface BrainModel {
  name: string;
  alias: string;
  rpd_limit: number;
  role: "planner" | "validator";
}

const BRAIN_MODELS: BrainModel[] = [
  { name: "gemini-3.1-flash-lite", alias: "gemini", rpd_limit: 500, role: "planner" },
  { name: "gemma-4-31b",           alias: "gemma",  rpd_limit: 1500, role: "validator" },
];

// Daily usage tracking per brain model
const brainUsage = new Map<string, { requests: number; reset_at: number }>();

function canUseBrain(model: string): boolean {
  const usage = brainUsage.get(model);
  const now = Date.now();
  const limit = BRAIN_MODELS.find(b => b.name === model)?.rpd_limit ?? 500;

  if (!usage || now > usage.reset_at) {
    brainUsage.set(model, { requests: 0, reset_at: now + 24 * 60 * 60 * 1000 });
    return true;
  }
  return usage.requests < limit;
}

function getBrainUsage(): Array<{ model: string; requests: number; limit: number; reset_in: string }> {
  const now = Date.now();
  return BRAIN_MODELS.map(b => {
    const usage = brainUsage.get(b.name);
    const reset_ms = usage ? Math.max(0, usage.reset_at - now) : 24 * 60 * 60 * 1000;
    const hours = Math.floor(reset_ms / 3600000);
    const mins = Math.floor((reset_ms % 3600000) / 60000);
    return {
      model: b.name,
      requests: usage?.requests ?? 0,
      limit: b.rpd_limit,
      reset_in: `${hours}h ${mins}m`,
    };
  });
}

export class BrainRouter {
  private geminiApiKey: string | null;

  constructor() {
    this.geminiApiKey = process.env["GEMINI_API_KEY"] ?? null;
  }

  get available(): boolean {
    return this.geminiApiKey !== null;
  }

  async route(request: RouterRequest): Promise<BrainRoutingDecision> {
    if (!this.geminiApiKey) {
      console.log("[BrainRouter] No GEMINI_API_KEY, using default decision");
      return this.defaultDecision(request);
    }

    globalBus.emit("brain_router:start", { id: request.id });

    // Select brain based on RPD availability
    const geminiAvailable = canUseBrain("gemini-3.1-flash-lite");
    const gemmaAvailable = canUseBrain("gemma-4-31b");

    console.log(`[BrainRouter] Gemini: ${geminiAvailable ? "available" : "quota exceeded"}, Gemma: ${gemmaAvailable ? "available" : "quota exceeded"}`);

    if (!geminiAvailable && !gemmaAvailable) {
      console.log("[BrainRouter] Both brains quota exceeded, using default decision");
      return this.defaultDecision(request);
    }

    // Gemini for planning (rapid), Gemma for validation (deep)
    // Use whichever is available, prefer Gemini for speed
    const activeBrain = geminiAvailable
      ? BRAIN_MODELS.find(b => b.name === "gemini-3.1-flash-lite")!
      : BRAIN_MODELS.find(b => b.name === "gemma-4-31b")!;

    console.log(`[BrainRouter] Using ${activeBrain.alias} (${activeBrain.name}) for routing decision...`);

    try {
      const providers = this.buildProviderContext();
      const prompt = this.buildPrompt(request, providers);

      const raw = await this.callBrain(activeBrain.name, prompt);
      recordBrainUse(activeBrain.name);
      console.log(`[BrainRouter] ${activeBrain.alias} returned ${raw.length} chars`);

      const decision = this.parseDecision(raw);
      console.log(`[BrainRouter] Parsed: profile=${decision.profile} strategy=${decision.strategy} primary=${decision.primary.map(c => `${c.provider}/${c.model}`).join(",")}`);

      // Show RPD usage
      const usage = getBrainUsage();
      for (const u of usage) {
        console.log(`[BrainRouter] ${u.model}: ${u.requests}/${u.limit} RPD (${u.reset_in} until reset)`);
      }

      globalBus.emit("brain_router:decision", {
        id: request.id,
        brain: activeBrain.alias,
        profile: decision.profile,
        strategy: decision.strategy,
        reasoning: decision.reasoning,
      });

      try {
        wiki.commit({
          topic: `routing:${decision.profile}:${decision.strategy}`,
          domain: "routing",
          content: `Profile: ${decision.profile}, Strategy: ${decision.strategy}, Providers: ${decision.primary.map(p => `${p.provider}/${p.model} (${p.reason})`).join(", ")}`,
          confidence: 0.8,
        });
      } catch {
        // Wiki commit is best-effort
      }

      return decision;
    } catch (error) {
      console.error(`[BrainRouter] ${activeBrain.alias} failed, using fallback: ${error instanceof Error ? error.message : error}`);
      globalBus.emit("brain_router:fallback", { id: request.id, error: String(error) });
      return this.defaultDecision(request);
    }
  }

  private buildProviderContext(): string {
    const providers = globalRouter.getProviderNames();
    const lines: string[] = [];

    for (const name of providers) {
      const online = globalState.isOnCooldown(name) ? "OFFLINE" : "ONLINE";
      const quota = Math.round(globalState.getQuotaRatio(name) * 100);
      const models = globalRegistry.findByProvider(name);
      const modelList = models.length > 0
        ? models.map(m => `  ${m.id} (context:${m.context_window}, vision:${m.supports_vision}, tools:${m.supports_tools}, coding:${m.scores.coding}, reasoning:${m.scores.reasoning})`).join("\n")
        : "  (no discovered models)";
      lines.push(`${name.toUpperCase()} [${online}, quota:${quota}%]\n${modelList}`);
    }

    return lines.join("\n\n");
  }

  private buildPrompt(
    request: RouterRequest,
    providerContext: string,
  ): string {
    const messages = (request.input as { messages?: Array<{ role: string; content: string }> }).messages ?? [];
    const userPrompt = messages
      .filter(m => m.role === "user" || m.role === "system")
      .map(m => m.content)
      .join("\n");

    const hasTools = (request.input as { tools?: unknown[] }).tools
      && (request.input as { tools?: unknown[] }).tools!.length > 0;

    const parsed = graphParser.parse(userPrompt, "typescript");
    const relevant = graphParser.extractRelevantNodes(parsed, userPrompt);
    const perRequestContext = relevant.length > 0
      ? `\nREQUEST ENTITIES:\n${graphParser.serializeSubgraph(relevant, parsed.edges)}\n`
      : "";

    const systemContext = graphLoaded
      ? `\nSYSTEM KNOWLEDGE:\n${globalGraphify.getContextForPrompt(userPrompt, 1000)}\n`
      : "";

    const wikiContext = wiki.getRelevantContext(userPrompt, 500);
    const wikiSection = wikiContext
      ? `\nPRIOR WORK (from knowledge base):\n${wikiContext}\n`
      : "";

    return `You are the routing intelligence of an AI orchestration platform. Your job is to analyze the user's request and determine the optimal routing plan.

AVAILABLE PROVIDERS AND THEIR MODELS:
${providerContext}
${systemContext}${perRequestContext}${wikiSection}
VALID MODEL IDS (use EXACTLY these strings):
- cerebras: gpt-oss-120b, gemma-4-31b, zai-glm-4.7
- gemini: gemini-3.1-flash-lite, gemini-2.0-flash, gemma-4-31b
- mistral: mistral-medium-latest, mistral-small-latest, mistral-large-latest, codestral-latest
- nvidia: z-ai/glm-5.2, minimaxai/minimax-m3, nvidia/llama-3.3-nemotron-super-49b-v1.5, nvidia/llama-3.1-nemotron-ultra-253b-v1, nvidia/nemotron-3-ultra-550b-a55b, nvidia/nemotron-3-super-120b-a12b, moonshotai/kimi-k2-instruct, deepseek-ai/deepseek-v4-pro, qwen/qwen3-coder-480b-a35b-instruct, openai/gpt-oss-120b, openai/gpt-oss-20b

USER REQUEST:
${userPrompt}
${hasTools ? "\n[This request includes tool/function definitions.]" : ""}

Analyze the request and respond with ONLY a JSON object (no markdown, no explanation) matching this exact schema:
{
  "profile": one of "coding" | "reasoning" | "research" | "writing" | "agent_tool_calling" | "architecture_planning",
  "strategy": one of "single" | "parallel" | "consensus" | "debate" | "planner_workers" | "reviewer" | "tree_of_thought",
  "reasoning": "brief explanation of your routing decision",
  "primary": [{"provider": "lowercase-name", "model": "exact-model-id", "reason": "why"}],
  "parallel": [{"provider": "lowercase-name", "model": "exact-model-id", "reason": "why"}],
  "fallback": [{"provider": "lowercase-name", "model": "exact-model-id", "reason": "why"}]
}

CRITICAL RULES:
- provider names MUST be lowercase: "gemini", "cerebras", "mistral", "nvidia"
- model IDs MUST match the VALID MODEL IDS list exactly
- Cerebras has only 5 RPM. NEVER use it for non-coding tasks.
- Only list providers that are ONLINE and have quota > 0.`;
  }

  private async callBrain(model: string, prompt: string): Promise<string> {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${this.geminiApiKey}`;
    const body = {
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.1,
        maxOutputTokens: 2048,
        responseMimeType: "application/json",
      },
    };

    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Brain API error ${response.status}: ${errText}`);
    }

    const data = await response.json() as {
      candidates?: Array<{
        content?: { parts?: Array<{ text: string }> };
        finishReason?: string;
      }>;
    };

    const candidate = data.candidates?.[0];
    const text = candidate?.content?.parts?.[0]?.text;
    if (!text) throw new Error("Brain returned empty response");

    if (candidate?.finishReason === "MAX_TOKENS") {
      console.warn("[BrainRouter] Response truncated (MAX_TOKENS)");
    }

    return text;
  }

  private parseDecision(raw: string): BrainRoutingDecision {
    let parsed: Record<string, unknown>;

    let cleaned = raw.replace(/```json\s*/g, "").replace(/```\s*/g, "").trim();

    try {
      parsed = JSON.parse(cleaned) as Record<string, unknown>;
    } catch {
      const json_match = cleaned.match(/\{[\s\S]*$/);
      if (json_match) {
        let candidate = json_match[0];
        const open_braces = (candidate.match(/{/g) ?? []).length;
        const close_braces = (candidate.match(/}/g) ?? []).length;
        const open_brackets = (candidate.match(/\[/g) ?? []).length;
        const close_brackets = (candidate.match(/]/g) ?? []).length;
        for (let i = 0; i < open_brackets - close_brackets; i++) candidate += "]";
        for (let i = 0; i < open_braces - close_braces; i++) candidate += "}";

        try {
          parsed = JSON.parse(candidate) as Record<string, unknown>;
        } catch {
          throw new Error(`Failed to parse brain JSON: ${raw.slice(0, 300)}`);
        }
      } else {
        throw new Error(`Failed to parse brain JSON: ${raw.slice(0, 300)}`);
      }
    }

    const profile = typeof parsed["profile"] === "string" && isBrainProfile(parsed["profile"])
      ? parsed["profile"] : "reasoning";
    const strategy = typeof parsed["strategy"] === "string" && isBrainStrategy(parsed["strategy"])
      ? parsed["strategy"] : "single";
    const reasoning = typeof parsed["reasoning"] === "string" ? parsed["reasoning"] : "Brain routing decision";

    const parseEntries = (val: unknown): Array<{ provider: string; model: string; reason: string }> => {
      if (!Array.isArray(val)) return [];
      return val
        .filter((e): e is { provider: string; model: string; reason: string } =>
          typeof e === "object" && e !== null
            && typeof (e as Record<string, unknown>)["provider"] === "string"
            && typeof (e as Record<string, unknown>)["model"] === "string"
        )
        .map(e => ({
          provider: (e.provider as string).toLowerCase(),
          model: this.resolveModelName((e.provider as string).toLowerCase(), e.model as string),
          reason: typeof e.reason === "string" ? e.reason : "",
        }));
    };

    const primary = parseEntries(parsed["primary"]);
    const parallel = parseEntries(parsed["parallel"]);
    const fallback = parseEntries(parsed["fallback"]);

    if (primary.length === 0) {
      throw new Error("Brain returned no primary candidates");
    }

    return { profile, strategy, reasoning, primary, parallel, fallback };
  }

  private resolveModelName(provider: string, model: string): string {
    const MODEL_MAP: Record<string, Record<string, string>> = {
      cerebras: {
        "gpt-oss-120b": "gpt-oss-120b",
        "gemma-4-31b": "gemma-4-31b",
        "zai-glm-4.7": "zai-glm-4.7",
      },
      gemini: {
        "gemini-3.1-flash-lite": "gemini-3.1-flash-lite",
        "gemini-2.0-flash": "gemini-3.1-flash-lite",
        "gemini-2.5-flash": "gemini-3.1-flash-lite",
        "gemini-2.5-pro": "gemini-3.1-flash-lite",
        "gemma-4-31b": "gemma-4-31b",
      },
      mistral: {
        "mistral-medium-latest": "mistral-medium-latest",
        "mistral-medium": "mistral-medium-latest",
        "mistral-small-latest": "mistral-small-latest",
        "mistral-small-4": "mistral-small-latest",
        "mistral-large-latest": "mistral-large-latest",
        "mistral-large-3": "mistral-large-latest",
        "codestral-latest": "codestral-latest",
        "codestral": "codestral-latest",
      },
      nvidia: {
        "z-ai/glm-5.2": "z-ai/glm-5.2",
        "z-ai/glm5.1": "z-ai/glm5.1",
        "minimaxai/minimax-m3": "minimaxai/minimax-m3",
        "minimaxai/minimax-m2.7": "minimaxai/minimax-m2.7",
        "minimaxai/minimax-m2.5": "minimaxai/minimax-m2.5",
        "minimax-m3": "minimaxai/minimax-m3",
        "nvidia/llama-3.3-nemotron-super-49b-v1.5": "nvidia/llama-3.3-nemotron-super-49b-v1.5",
        "nemotron-super": "nvidia/llama-3.3-nemotron-super-49b-v1.5",
        "nvidia/llama-3.1-nemotron-ultra-253b-v1": "nvidia/llama-3.1-nemotron-ultra-253b-v1",
        "nemotron-ultra": "nvidia/nemotron-3-ultra-550b-a55b",
        "nvidia/nemotron-3-ultra-550b-a55b": "nvidia/nemotron-3-ultra-550b-a55b",
        "nvidia/nemotron-3-super-120b-a12b": "nvidia/nemotron-3-super-120b-a12b",
        "moonshotai/kimi-k2-instruct": "moonshotai/kimi-k2-instruct",
        "kimi-k2": "moonshotai/kimi-k2-instruct",
        "deepseek-ai/deepseek-v4-pro": "deepseek-ai/deepseek-v4-pro",
        "qwen/qwen3-coder-480b-a35b-instruct": "qwen/qwen3-coder-480b-a35b-instruct",
        "openai/gpt-oss-120b": "openai/gpt-oss-120b",
        "gpt-oss-120b": "openai/gpt-oss-120b",
        "stepfun-ai/step-3.7-flash": "stepfun-ai/step-3.7-flash",
      },
    };

    const provider_map = MODEL_MAP[provider];
    if (provider_map) {
      if (provider_map[model]) return provider_map[model];
      const lower = model.toLowerCase();
      for (const [key, val] of Object.entries(provider_map)) {
        if (key.toLowerCase() === lower) return val;
      }
    }

    return model;
  }

  private getDefaultModel(provider: string): string {
    const defaults: Record<string, string> = {
      cerebras: "gpt-oss-120b",
      gemini: "gemini-3.1-flash-lite",
      mistral: "mistral-medium-latest",
      nvidia: "z-ai/glm-5.2",
    };
    return defaults[provider] ?? "gemini-3.1-flash-lite";
  }

  private defaultDecision(request: RouterRequest): BrainRoutingDecision {
    const providers = globalRouter.getProviderNames();
    const online = providers.filter(p => !globalState.isOnCooldown(p));

    const profileDefaults: Record<string, { primary: string; model: string }> = {
      coding: { primary: "nvidia", model: "z-ai/glm-5.2" },
      reasoning: { primary: "gemini", model: "gemini-3.1-flash-lite" },
      research: { primary: "gemini", model: "gemini-3.1-flash-lite" },
      writing: { primary: "mistral", model: "mistral-medium-latest" },
      agent_tool_calling: { primary: "gemini", model: "gemini-3.1-flash-lite" },
      architecture_planning: { primary: "gemini", model: "gemini-3.1-flash-lite" },
    };

    const def = profileDefaults[request.profile] ?? { primary: "gemini", model: "gemini-3.1-flash-lite" };
    const primaryProvider = online.includes(def.primary) ? def.primary : (online[0] ?? "gemini");

    return {
      profile: request.profile,
      strategy: request.strategy,
      reasoning: "Fallback: brain router unavailable, using static profile defaults",
      primary: [{ provider: primaryProvider, model: def.model, reason: "profile default" }],
      parallel: [],
      fallback: online.filter(p => p !== primaryProvider).map(p => ({
        provider: p,
        model: this.getDefaultModel(p),
        reason: "fallback",
      })),
    };
  }
}

export const globalBrainRouter = new BrainRouter();
