import type {
  ProviderAdapter, ChatInput, ChatOutput, StreamChunk,
  EmbeddingInput, EmbeddingOutput, VisionInput, VisionOutput,
  AudioInput, AudioOutput, DiscoveredModel, HealthStatus, LiveQuotas, ToolRegistry,
} from "../../types/index.js";
import { truncateMessages } from "../truncateMessages.js";

const KNOWN_NVIDIA_MODELS = new Set([
  "z-ai/glm-5.2", "z-ai/glm5.1", "z-ai/glm4.7",
  "minimaxai/minimax-m3", "minimaxai/minimax-m2.7", "minimaxai/minimax-m2.5",
  "nvidia/llama-3.3-nemotron-super-49b-v1.5", "nvidia/llama-3.3-nemotron-super-49b-v1",
  "nvidia/llama-3.1-nemotron-ultra-253b-v1",
  "nvidia/nemotron-3-ultra-550b-a55b", "nvidia/nemotron-3-super-120b-a12b",
  "nvidia/nemotron-3-nano-30b-a3b",
  "meta/llama-3.3-70b-instruct", "meta/llama-3.1-70b-instruct",
  "moonshotai/kimi-k2-instruct", "moonshotai/kimi-k2.6", "moonshotai/kimi-k2-thinking",
  "deepseek-ai/deepseek-v4-pro", "deepseek-ai/deepseek-v4-flash",
  "qwen/qwen3-coder-480b-a35b-instruct", "qwen/qwen3-32b",
  "openai/gpt-oss-120b", "openai/gpt-oss-20b",
  "stepfun-ai/step-3.7-flash",
  "nvidia/nv-embed-qa-4",
]);

export class NvidiaAdapter implements ProviderAdapter {
  private apiKey: string;
  private modelName: string;

  constructor(apiKey: string, modelName = "nvidia/llama-3.3-nemotron-super-49b-v1.5") {
    this.apiKey = apiKey;
    this.modelName = modelName;
  }

  private resolveModel(inputModel?: string): string {
    if (inputModel && KNOWN_NVIDIA_MODELS.has(inputModel)) return inputModel;
    return this.modelName;
  }

  async chat(input: ChatInput): Promise<ChatOutput> {
    const model = this.resolveModel(input.model);
    const truncated = { ...input, messages: truncateMessages(input.messages) };
    // Remove stream_options (Nvidia vLLM rejects it when stream=false)
    const { stream_options: _so, ...body } = truncated as Record<string, unknown>;
    const response = await fetch(`https://integrate.api.nvidia.com/v1/chat/completions`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({ ...body, model, stream: false }),
    });
    if (!response.ok) throw new Error(`NVIDIA API error: ${response.status} ${await response.text()}`);
    return response.json() as Promise<ChatOutput>;
  }

  async stream(input: ChatInput): Promise<AsyncIterable<StreamChunk>> {
    const model = this.resolveModel(input.model);
    const truncated = { ...input, messages: truncateMessages(input.messages) };
    const response = await fetch(`https://integrate.api.nvidia.com/v1/chat/completions`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({ ...truncated, model, stream: true }),
    });
    if (!response.ok) throw new Error(`NVIDIA stream error: ${response.status}`);
    return this.iterateSSE(response);
  }

  async embeddings(input: EmbeddingInput): Promise<EmbeddingOutput> {
    const response = await fetch(`https://integrate.api.nvidia.com/v1/embeddings`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({ ...input, model: "nvidia/nv-embed-qa-4" }),
    });
    if (!response.ok) throw new Error(`NVIDIA embeddings error: ${response.status}`);
    return response.json() as Promise<EmbeddingOutput>;
  }

  async vision(input: VisionInput): Promise<VisionOutput> {
    const response = await fetch(`https://integrate.api.nvidia.com/v1/chat/completions`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({ ...input, model: this.modelName }),
    });
    if (!response.ok) throw new Error(`NVIDIA vision error: ${response.status}`);
    return response.json() as Promise<VisionOutput>;
  }

  async audio(_input: AudioInput): Promise<AudioOutput> {
    throw new Error("NVIDIA audio not implemented");
  }

  async models(): Promise<DiscoveredModel[]> {
    const response = await fetch(`https://integrate.api.nvidia.com/v1/models`, { headers: this.headers() });
    if (!response.ok) throw new Error(`NVIDIA models error: ${response.status}`);
    const data = (await response.json()) as { data: Array<{ id: string }> };
    return data.data.map(m => ({
      id: m.id, provider: "nvidia", context_window: 131072,
      supports_vision: true, supports_tools: true, supports_streaming: true,
      supports_structured_output: true, supports_thinking: false,
      input_price_per_1k: 0, output_price_per_1k: 0,
    }));
  }

  async health(): Promise<HealthStatus> {
    const start = Date.now();
    try {
      const response = await fetch(`https://integrate.api.nvidia.com/v1/models`, { headers: this.headers() });
      return { online: response.ok, latency_ms: Date.now() - start, last_check: Date.now(), error_rate: 0, consecutive_failures: 0 };
    } catch {
      return { online: false, latency_ms: Date.now() - start, last_check: Date.now(), error_rate: 1, consecutive_failures: 1 };
    }
  }

  async limits(): Promise<LiveQuotas> {
    return { rpm_remaining: 60, tpm_remaining: 50000, rpd_remaining: 2000, rpm_limit: 60, tpm_limit: 50000, rpd_limit: 2000 };
  }

  async tools(): Promise<ToolRegistry> {
    return { tools: ["function_calling"], supports_parallel_tool_calls: true, max_tool_calls_per_turn: 5 };
  }

  private headers(): Record<string, string> {
    return { "Authorization": `Bearer ${this.apiKey}`, "Content-Type": "application/json" };
  }

  private async *iterateSSE(response: Response): AsyncGenerator<StreamChunk> {
    const body = response.body;
    if (!body) throw new Error("No response body");
    const reader = body.getReader();
    const decoder = new TextDecoder();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const text = decoder.decode(value, { stream: true });
      for (const line of text.split("\n")) {
        if (line.startsWith("data: ")) {
          const data = line.slice(6).trim();
          if (data === "[DONE]") return;
          try { yield JSON.parse(data) as StreamChunk; } catch { /* skip */ }
        }
      }
    }
  }
}
