import type { ChatInput } from "./chat.js";

export interface VisionInput extends Omit<ChatInput, "messages"> {
  messages: VisionMessage[];
}

export interface VisionMessage {
  role: "user" | "assistant" | "system";
  content: string | VisionContentPart[];
}

export type VisionContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string; detail?: "auto" | "low" | "high" } };

export interface VisionOutput {
  id: string;
  object: "chat.completion";
  created: number;
  model: string;
  choices: VisionChoice[];
  usage: VisionUsage;
}

export interface VisionChoice {
  index: number;
  message: {
    role: "assistant";
    content: string;
  };
  finish_reason: "stop" | "length" | null;
}

export interface VisionUsage {
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
}
