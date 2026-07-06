import type { ChatInput, ChatOutput, ChatChoice, StreamChunk } from "../types/index.js";
import type { RouterRequest, ExecutionStrategy, PipelineProfile } from "../types/index.js";
import { globalEngine } from "../engine/index.js";
import { globalBus } from "../events/index.js";

function classifyProfile(input: ChatInput): PipelineProfile {
  const content = input.messages.map(m => m.content).join(" ").toLowerCase();
  if (input.tools && input.tools.length > 0) return "agent_tool_calling";
  if (/\b(code|function|implement|refactor|debug|fix|build)\b/.test(content)) return "coding";
  if (/\b(reason|logic|math|prove|derive|explain why)\b/.test(content)) return "reasoning";
  if (/\b(research|search|find|analyze|compare|summarize)\b/.test(content)) return "research";
  if (/\b(translate|write|draft|compose|rewrite|ocr)\b/.test(content)) return "writing";
  if (/\b(architecture|plan|design|system|diagram)\b/.test(content)) return "architecture_planning";
  return "reasoning";
}

function classifyStrategy(input: ChatInput): ExecutionStrategy {
  return input.tools && input.tools.length > 0 ? "planner_workers" : "single";
}

function extractContent(output: unknown): ChatChoice {
  if (output && typeof output === "object" && "message" in output) {
    return output as ChatChoice;
  }
  return {
    index: 0,
    message: { role: "assistant", content: String(output) },
    finish_reason: "stop",
  };
}

interface APIChatOutput extends Omit<ChatOutput, "choices"> {
  choices: ChatChoice[];
}

const ACCEPTED_MODELS = new Set([
  "Autonomous-Gateway-Kernel",
  "AGK",
  "agk",
  "autonomous-gateway-kernel",
]);

export class OpenAICompatibleAPI {
  async chat(input: ChatInput): Promise<APIChatOutput> {
    if (!input.model || typeof input.model !== "string" || input.model.length === 0) {
      throw new Error("model is required");
    }
    if (!ACCEPTED_MODELS.has(input.model) && !input.model.includes("gateway")) {
      ACCEPTED_MODELS.add(input.model);
    }

    const profile = classifyProfile(input);
    const strategy = classifyStrategy(input);

    const request: RouterRequest = {
      id: crypto.randomUUID(),
      profile,
      strategy,
      input,
      metadata: {},
    };

    globalBus.emit("api:chat_request", {
      id: request.id,
      profile,
      strategy,
      message_count: input.messages.length,
    });

    const response = await globalEngine.execute(request);

    const choice = extractContent(response.output);

    return {
      id: `chatcmpl-${request.id}`,
      object: "chat.completion",
      created: Math.floor(Date.now() / 1000),
      model: response.model_used || input.model,
      choices: [choice],
      usage: {
        prompt_tokens: response.usage.prompt_tokens,
        completion_tokens: response.usage.completion_tokens,
        total_tokens: response.usage.total_tokens,
        prompt_tokens_details: { cached_tokens: 0 },
        completion_tokens_details: { reasoning_tokens: 0 },
      },
    };
  }

  async *stream(input: ChatInput): AsyncGenerator<StreamChunk> {
    if (!input.model || typeof input.model !== "string" || input.model.length === 0) {
      throw new Error("model is required");
    }
    if (!ACCEPTED_MODELS.has(input.model) && !input.model.includes("gateway")) {
      ACCEPTED_MODELS.add(input.model);
    }

    const profile = classifyProfile(input);
    const strategy = classifyStrategy(input);

    const request: RouterRequest = {
      id: crypto.randomUUID(),
      profile,
      strategy,
      input: { ...input, stream: true },
      metadata: {},
    };

    const response = await globalEngine.execute(request);
    const choice = extractContent(response.output);

    const chunk: StreamChunk = {
      id: `chatcmpl-${request.id}`,
      object: "chat.completion.chunk",
      created: Math.floor(Date.now() / 1000),
      model: input.model,
      choices: [
        {
          index: 0,
          delta: { role: choice.message.role ?? "assistant", content: choice.message.content ?? undefined },
          finish_reason: choice.finish_reason,
        },
      ],
    };

    yield chunk;
  }
}

export const globalAPI = new OpenAICompatibleAPI();
