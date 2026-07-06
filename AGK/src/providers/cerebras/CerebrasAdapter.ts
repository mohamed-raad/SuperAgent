import type {
  ProviderAdapter, ChatInput, ChatOutput, StreamChunk,
  EmbeddingInput, EmbeddingOutput, VisionInput, VisionOutput,
  AudioInput, AudioOutput, DiscoveredModel, HealthStatus, LiveQuotas, ToolRegistry,
} from "../../types/index.js";
import { truncateMessages } from "../truncateMessages.js";

const KNOWN_CEREBRAS_MODELS = new Set([
  "gpt-oss-120b", "gemma-4-31b", "zai-glm-4.7",
]);

export class CerebrasAdapter implements ProviderAdapter {
  private baseURL: string;
  private apiKey: string;

  constructor(apiKey: string, baseURL = "https://api.cerebras.ai/v1") {
    this.apiKey = apiKey;
    this.baseURL = baseURL;
  }

  private resolveModel(inputModel?: string): string {
    if (inputModel && KNOWN_CEREBRAS_MODELS.has(inputModel)) return inputModel;
    return "gpt-oss-120b";
  }

  async chat(input: ChatInput): Promise<ChatOutput> {
    const model = this.resolveModel(input.model);
    const truncated = { ...input, messages: truncateMessages(input.messages) };
    const response = await fetch(`${this.baseURL}/chat/completions`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({ ...truncated, model, stream: false }),
    });

    if (!response.ok) {
      throw new Error(`Cerebras API error: ${response.status} ${await response.text()}`);
    }

    return response.json() as Promise<ChatOutput>;
  }

  async stream(input: ChatInput): Promise<AsyncIterable<StreamChunk>> {
    const model = this.resolveModel(input.model);
    const truncated = { ...input, messages: truncateMessages(input.messages) };
    const response = await fetch(`${this.baseURL}/chat/completions`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({ ...truncated, model, stream: true }),
    });

    if (!response.ok) {
      throw new Error(`Cerebras stream error: ${response.status} ${await response.text()}`);
    }

    const body = response.body;
    if (!body) throw new Error("No response body for stream");

    const reader = body.getReader();
    const decoder = new TextDecoder();

    async function* generate(): AsyncGenerator<StreamChunk> {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const text = decoder.decode(value, { stream: true });
        for (const line of text.split("\n")) {
          if (line.startsWith("data: ")) {
            const data = line.slice(6).trim();
            if (data === "[DONE]") return;
            try {
              yield JSON.parse(data) as StreamChunk;
            } catch {
              // skip malformed chunks
            }
          }
        }
      }
    }

    return generate();
  }

  async embeddings(_input: EmbeddingInput): Promise<EmbeddingOutput> {
    throw new Error("Cerebras does not support embeddings");
  }

  async vision(_input: VisionInput): Promise<VisionOutput> {
    throw new Error("Cerebras does not support vision");
  }

  async audio(_input: AudioInput): Promise<AudioOutput> {
    throw new Error("Cerebras does not support audio");
  }

  async models(): Promise<DiscoveredModel[]> {
    const response = await fetch(`${this.baseURL}/models`, {
      headers: this.headers(),
    });

    if (!response.ok) {
      throw new Error(`Cerebras models error: ${response.status}`);
    }

    const data = (await response.json()) as { data: Array<{ id: string }> };
    return data.data.map(m => ({
      id: m.id,
      provider: "cerebras",
      context_window: 8192,
      supports_vision: false,
      supports_tools: true,
      supports_streaming: true,
      supports_structured_output: true,
      supports_thinking: false,
      input_price_per_1k: 0,
      output_price_per_1k: 0,
    }));
  }

  async health(): Promise<HealthStatus> {
    const start = Date.now();
    try {
      const response = await fetch(`${this.baseURL}/models`, {
        headers: this.headers(),
      });
      return {
        online: response.ok,
        latency_ms: Date.now() - start,
        last_check: Date.now(),
        error_rate: 0,
        consecutive_failures: 0,
      };
    } catch {
      return {
        online: false,
        latency_ms: Date.now() - start,
        last_check: Date.now(),
        error_rate: 1,
        consecutive_failures: 1,
      };
    }
  }

  async limits(): Promise<LiveQuotas> {
    return {
      rpm_remaining: 5,
      tpm_remaining: 30000,
      rpd_remaining: 1000000,
      rpm_limit: 5,
      tpm_limit: 30000,
      rpd_limit: 1000000,
    };
  }

  async tools(): Promise<ToolRegistry> {
    return {
      tools: ["function_calling"],
      supports_parallel_tool_calls: true,
      max_tool_calls_per_turn: 10,
    };
  }

  private headers(): Record<string, string> {
    return {
      "Authorization": `Bearer ${this.apiKey}`,
      "Content-Type": "application/json",
    };
  }
}
