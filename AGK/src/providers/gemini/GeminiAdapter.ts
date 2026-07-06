import type {
  ProviderAdapter, ChatInput, ChatOutput, ChatChoice, StreamChunk,
  EmbeddingInput, EmbeddingOutput, VisionInput, VisionOutput,
  AudioInput, AudioOutput, DiscoveredModel, HealthStatus, LiveQuotas, ToolRegistry,
  Message,
} from "../../types/index.js";
import { truncateMessages } from "../truncateMessages.js";

function toGeminiMessages(messages: Message[]): Array<{ role: string; parts: Array<{ text: string }> }> {
  const truncated = truncateMessages(messages);
  const result: Array<{ role: string; parts: Array<{ text: string }> }> = [];

  for (const m of truncated) {
    // Safely extract text content — handle string, array, or undefined
    const raw = m.content;
    let text: string;
    if (typeof raw === "string") {
      text = raw;
    } else if (raw && typeof raw === "object" && "text" in raw) {
      text = String((raw as { text: unknown }).text ?? "");
    } else {
      text = "";
    }

    // Skip messages with empty content
    if (!text.trim()) continue;

    // Gemini only supports "user" and "model" roles
    if (m.role === "system") {
      result.push({ role: "user", parts: [{ text }] });
    } else if (m.role === "assistant") {
      result.push({ role: "model", parts: [{ text }] });
    } else if (m.role === "tool") {
      result.push({ role: "user", parts: [{ text: `[Tool result]: ${text}` }] });
    } else if (m.role === "user") {
      result.push({ role: "user", parts: [{ text }] });
    }
  }

  // Ensure alternating user/model pattern (Gemini requirement)
  const cleaned: Array<{ role: string; parts: Array<{ text: string }> }> = [];
  for (const msg of result) {
    const t = msg.parts[0]?.text;
    if (!t || typeof t !== "string" || !t.trim()) continue;

    if (cleaned.length > 0 && cleaned[cleaned.length - 1]!.role === msg.role) {
      cleaned[cleaned.length - 1]!.parts[0]!.text += "\n\n" + t;
    } else {
      cleaned.push(msg);
    }
  }

  return cleaned;
}

function normalizeFinishReason(reason: string | undefined): ChatChoice["finish_reason"] {
  if (!reason) return "stop";
  const lower = reason.toLowerCase();
  if (lower === "stop") return "stop";
  if (lower === "length") return "length";
  if (lower === "tool_calls") return "tool_calls";
  if (lower === "content_filter") return "content_filter";
  return "stop";
}

function fromGeminiResponse(data: unknown, model: string): ChatOutput {
  const d = data as {
    candidates?: Array<{
      content?: { parts?: Array<{ text: string }> };
      finishReason?: string;
    }>;
    usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; totalTokenCount?: number };
  };
  const candidate = d.candidates?.[0];
  const choices: ChatChoice[] = [{
    index: 0,
    message: {
      role: "assistant",
      content: candidate?.content?.parts?.map(p => p.text).join("") ?? "",
    },
    finish_reason: normalizeFinishReason(candidate?.finishReason),
  }];
  return {
    id: "",
    object: "chat.completion",
    created: Math.floor(Date.now() / 1000),
    model,
    choices,
    usage: {
      prompt_tokens: d.usageMetadata?.promptTokenCount ?? 0,
      completion_tokens: d.usageMetadata?.candidatesTokenCount ?? 0,
      total_tokens: d.usageMetadata?.totalTokenCount ?? 0,
    },
  };
}

const KNOWN_GEMINI_MODELS = new Set([
  "gemini-3.1-flash-lite", "gemini-2.0-flash", "gemini-2.5-flash", "gemini-2.5-pro",
  "gemma-4-31b",
]);

export class GeminiAdapter implements ProviderAdapter {
  private apiKey: string;
  private modelName: string;

  constructor(apiKey: string, modelName = "gemini-3.1-flash-lite") {
    this.apiKey = apiKey;
    this.modelName = modelName;
  }

  private resolveModel(inputModel?: string): string {
    if (inputModel && KNOWN_GEMINI_MODELS.has(inputModel)) return inputModel;
    return this.modelName;
  }

  async chat(input: ChatInput): Promise<ChatOutput> {
    const model = this.resolveModel(input.model);
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${this.apiKey}`;
    const body: Record<string, unknown> = {
      contents: toGeminiMessages(input.messages),
    };
    if (input.response_format?.type === "json_object") {
      (body as Record<string, unknown>)["generationConfig"] = {
        responseMimeType: "application/json",
      };
    }
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`Gemini API error: ${response.status} ${await response.text()}`);
    const data = await response.json();
    return fromGeminiResponse(data, model);
  }

  async stream(input: ChatInput): Promise<AsyncIterable<StreamChunk>> {
    const model = this.resolveModel(input.model);
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?key=${this.apiKey}`;
    const body = { contents: toGeminiMessages(input.messages) };
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`Gemini stream error: ${response.status}`);
    return this.iterateSSE(response);
  }

  async embeddings(_input: EmbeddingInput): Promise<EmbeddingOutput> {
    throw new Error("Gemini embeddings not implemented");
  }

  async vision(input: VisionInput): Promise<VisionOutput> {
    return this.chat(input as ChatInput) as Promise<VisionOutput>;
  }

  async audio(_input: AudioInput): Promise<AudioOutput> {
    throw new Error("Gemini audio not implemented");
  }

  async models(): Promise<DiscoveredModel[]> {
    const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${this.apiKey}`;
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Gemini models error: ${response.status}`);
    const data = (await response.json()) as { models?: Array<{ name: string; description?: string }> };
    return (data.models ?? []).map(m => ({
      id: m.name.replace("models/", ""), provider: "gemini", context_window: 1048576,
      supports_vision: true, supports_tools: true, supports_streaming: true,
      supports_structured_output: true, supports_thinking: true,
      input_price_per_1k: 0, output_price_per_1k: 0,
    }));
  }

  async health(): Promise<HealthStatus> {
    const start = Date.now();
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${this.apiKey}`;
      const response = await fetch(url);
      return { online: response.ok, latency_ms: Date.now() - start, last_check: Date.now(), error_rate: 0, consecutive_failures: 0 };
    } catch {
      return { online: false, latency_ms: Date.now() - start, last_check: Date.now(), error_rate: 1, consecutive_failures: 1 };
    }
  }

  async limits(): Promise<LiveQuotas> {
    return { rpm_remaining: 60, tpm_remaining: 100000, rpd_remaining: 1500, rpm_limit: 60, tpm_limit: 100000, rpd_limit: 1500 };
  }

  async tools(): Promise<ToolRegistry> {
    return { tools: ["function_calling", "google_search"], supports_parallel_tool_calls: true, max_tool_calls_per_turn: 10 };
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
          try {
            const parsed = JSON.parse(data) as { candidates?: Array<{ content?: { parts?: Array<{ text: string }> }; finishReason?: string }> };
            const candidate = parsed.candidates?.[0];
            const chunk: StreamChunk = {
              id: "", object: "chat.completion.chunk", created: Math.floor(Date.now() / 1000), model: "",
              choices: [{ index: 0, delta: { content: candidate?.content?.parts?.map(p => p.text).join("") ?? "" }, finish_reason: (candidate?.finishReason as StreamChunk["choices"][0]["finish_reason"]) ?? null }],
            };
            yield chunk;
          } catch { /* skip */ }
        }
      }
    }
  }
}
