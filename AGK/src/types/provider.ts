import type { ChatInput, ChatOutput, StreamChunk } from "./chat.js";
import type { EmbeddingInput, EmbeddingOutput } from "./embedding.js";
import type { VisionInput, VisionOutput } from "./vision.js";
import type { AudioInput, AudioOutput } from "./audio.js";

export interface HealthStatus {
  online: boolean;
  latency_ms: number;
  last_check: number;
  error_rate: number;
  consecutive_failures: number;
}

export interface LiveQuotas {
  rpm_remaining: number;
  tpm_remaining: number;
  rpd_remaining: number;
  rpm_limit: number;
  tpm_limit: number;
  rpd_limit: number;
}

export interface DiscoveredModel {
  id: string;
  provider: string;
  context_window: number;
  supports_vision: boolean;
  supports_tools: boolean;
  supports_streaming: boolean;
  supports_structured_output: boolean;
  supports_thinking: boolean;
  input_price_per_1k: number;
  output_price_per_1k: number;
}

export interface CapabilityScores {
  coding: number;
  reasoning: number;
  math: number;
  vision: number;
  tool_use: number;
  latency: number;
  reliability: number;
  long_context: number;
  instruction_following: number;
  creativity: number;
}

export interface ModelCapability extends DiscoveredModel {
  scores: CapabilityScores;
}

export interface ToolRegistry {
  tools: string[];
  supports_parallel_tool_calls: boolean;
  max_tool_calls_per_turn: number;
}

export interface ProviderAdapter {
  chat(input: ChatInput): Promise<ChatOutput>;
  stream(input: ChatInput): Promise<AsyncIterable<StreamChunk>>;
  embeddings(input: EmbeddingInput): Promise<EmbeddingOutput>;
  vision(input: VisionInput): Promise<VisionOutput>;
  audio(input: AudioInput): Promise<AudioOutput>;
  models(): Promise<DiscoveredModel[]>;
  health(): Promise<HealthStatus>;
  limits(): Promise<LiveQuotas>;
  tools(): Promise<ToolRegistry>;
}
