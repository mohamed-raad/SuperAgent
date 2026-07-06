import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { globalAPI } from "./OpenAICompatibleAPI.js";
import { globalDataset, globalDatasetService } from "../dataset/index.js";
import { globalRegistry } from "../registry/index.js";
import { globalState } from "../state/index.js";
import type { ChatInput, Message, StreamChunk } from "../types/index.js";

const DEBUG = process.env["DEBUG"] === "1";

const API_PREFIX = "/v1";

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks).toString()));
    req.on("error", reject);
  });
}

function setCORS(res: ServerResponse): void {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, x-api-key, anthropic-version");
}

function json(res: ServerResponse, status: number, data: unknown): void {
  setCORS(res);
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(data));
}

// Convert Anthropic API format to our internal ChatInput
function fromAnthropicRequest(body: Record<string, unknown>): ChatInput {
  const messages: Message[] = [];

  // System prompt
  if (typeof body["system"] === "string") {
    messages.push({ role: "system", content: body["system"] });
  }

  // Messages
  const raw_messages = body["messages"] as Array<{ role: string; content: string | Array<{ type: string; text?: string }> }> | undefined;
  if (Array.isArray(raw_messages)) {
    for (const m of raw_messages) {
      let content: string;
      if (typeof m.content === "string") {
        content = m.content;
      } else if (Array.isArray(m.content)) {
        content = m.content
          .filter((p): p is { type: string; text: string } => p.type === "text" && typeof p.text === "string")
          .map(p => p.text)
          .join("\n");
      } else {
        content = "";
      }

      const role = m.role === "assistant" ? "assistant" : "user";
      messages.push({ role, content });
    }
  }

  const result: ChatInput = {
    model: (typeof body["model"] === "string" ? body["model"] : "AGK"),
    messages,
  };
  if (typeof body["max_tokens"] === "number") result.max_tokens = body["max_tokens"];
  if (typeof body["temperature"] === "number") result.temperature = body["temperature"];
  if (Array.isArray(body["tools"])) {
    result.tools = body["tools"] as NonNullable<ChatInput["tools"]>;
  }
  return result;
}

// Convert our response to Anthropic API format
function toAnthropicResponse(output: Record<string, unknown>, model: string): Record<string, unknown> {
  const choices = output["choices"] as Array<{ message: { content?: string; role?: string }; finish_reason?: string }> | undefined;
  const choice = choices?.[0];
  const content = choice?.message?.content ?? "";
  const stop_reason = choice?.finish_reason === "stop" ? "end_turn"
    : choice?.finish_reason === "length" ? "max_tokens"
    : choice?.finish_reason === "tool_calls" ? "tool_use"
    : "end_turn";

  const usage = output["usage"] as { prompt_tokens?: number; completion_tokens?: number } | undefined;

  return {
    id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    type: "message",
    role: "assistant",
    content: [{ type: "text", text: content }],
    model,
    stop_reason,
    usage: {
      input_tokens: usage?.prompt_tokens ?? 0,
      output_tokens: usage?.completion_tokens ?? 0,
    },
  };
}

function sendSSE(res: ServerResponse, data: string): void {
  res.write(`data: ${data}\n\n`);
}

function sendSSERaw(res: ServerResponse, raw: string): void {
  res.write(`${raw}\n\n`);
}

async function handleChat(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const body = await readBody(req);
  let input: ChatInput;
  try {
    input = JSON.parse(body) as ChatInput;
  } catch {
    json(res, 400, { error: { message: "Invalid JSON", type: "invalid_request_error" } });
    return;
  }

  if (!input.messages || !Array.isArray(input.messages) || input.messages.length === 0) {
    json(res, 400, { error: { message: "messages is required", type: "invalid_request_error" } });
    return;
  }

  const isStreaming = input.stream === true;

  try {
    const output = await globalAPI.chat(input);

    if (isStreaming) {
      setCORS(res);
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        "Connection": "keep-alive",
      });

      const chunk: StreamChunk = {
        id: `chatcmpl-${(output as unknown as Record<string, unknown>)["id"] ?? Date.now()}`,
        object: "chat.completion.chunk",
        created: Math.floor(Date.now() / 1000),
        model: input.model,
        choices: [{
          index: 0,
          delta: {
            role: "assistant",
            content: ((output as unknown as Record<string, unknown>)["choices"] as Array<{ message: { content?: string } }>)?.[0]?.message?.content ?? "",
          },
          finish_reason: "stop",
        }],
      };
      sendSSE(res, JSON.stringify(chunk));
      res.write("data: [DONE]\n\n");
      res.end();
    } else {
      json(res, 200, output);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Internal server error";
    const status = message.includes("Unknown model") ? 400 : 500;
    json(res, status, { error: { message, type: status === 400 ? "invalid_request_error" : "server_error" } });
  }
}

// Anthropic-compatible endpoint for Claude Code
async function handleAnthropicMessages(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const body = await readBody(req);
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(body) as Record<string, unknown>;
  } catch {
    json(res, 400, { type: "error", error: { type: "invalid_request_error", message: "Invalid JSON" } });
    return;
  }

  if (!parsed["messages"] || !Array.isArray(parsed["messages"])) {
    json(res, 400, { type: "error", error: { type: "invalid_request_error", message: "messages is required" } });
    return;
  }

  const isStreaming = parsed["stream"] === true;

  try {
    const input = fromAnthropicRequest(parsed);
    // Always get non-streaming response from the engine
    const output = await globalAPI.chat(input);
    const model = typeof parsed["model"] === "string" ? parsed["model"] : "AGK";
    const anthropicResponse = toAnthropicResponse(output as unknown as Record<string, unknown>, model);

    if (isStreaming) {
      setCORS(res);
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        "Connection": "keep-alive",
      });

      const msgId = anthropicResponse["id"] as string;
      const content = (anthropicResponse["content"] as Array<{ type: string; text: string }>)?.[0]?.text ?? "";

      // Send message_start
      sendSSERaw(res, JSON.stringify({
        type: "message_start",
        message: {
          id: msgId,
          type: "message",
          role: "assistant",
          model,
          content: [],
          stop_reason: null,
          usage: anthropicResponse["usage"],
        },
      }));

      // Send content_block_start
      sendSSERaw(res, JSON.stringify({
        type: "content_block_start",
        index: 0,
        content_block: { type: "text", text: "" },
      }));

      // Send content_block_delta with the text
      sendSSERaw(res, JSON.stringify({
        type: "content_block_delta",
        index: 0,
        delta: { type: "text_delta", text: content },
      }));

      // Send content_block_stop
      sendSSERaw(res, JSON.stringify({
        type: "content_block_stop",
        index: 0,
      }));

      // Send message_delta with stop_reason
      sendSSERaw(res, JSON.stringify({
        type: "message_delta",
        delta: { stop_reason: anthropicResponse["stop_reason"], stop_sequence: null },
        usage: { output_tokens: (anthropicResponse["usage"] as { output_tokens?: number })?.output_tokens ?? 0 },
      }));

      // Send message_stop
      sendSSERaw(res, JSON.stringify({ type: "message_stop" }));

      res.end();
    } else {
      json(res, 200, anthropicResponse);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Internal server error";
    json(res, 500, {
      type: "error",
      error: { type: "api_error", message },
    });
  }
}

function handleModels(_req: IncomingMessage, res: ServerResponse): void {
  const all_models = globalRegistry.getAll();
  const data = all_models.length > 0
    ? all_models.map(m => ({
        id: m.id,
        object: "model",
        created: Math.floor(Date.now() / 1000),
        owned_by: m.provider,
      }))
    : [{
        id: "Autonomous-Gateway-Kernel",
        object: "model",
        created: Math.floor(Date.now() / 1000),
        owned_by: "autonomous-gateway",
      }];
  json(res, 200, { object: "list", data });
}

function handleDatasets(res: ServerResponse): void {
  const all = globalDataset.all;
  const by_model = globalDataset.exportByModel();
  const model_counts: Array<{ model: string; count: number }> = [];
  for (const [model, entries] of by_model) {
    model_counts.push({ model, count: entries.length });
  }
  json(res, 200, {
    total_entries: all.length,
    by_model: model_counts.sort((a, b) => b.count - a.count),
    by_provider: Array.from(new Set(all.map(e => e.provider))).map(p => ({
      provider: p,
      count: all.filter(e => e.provider === p).length,
    })),
  });
}

function handleDatasetExport(req: IncomingMessage, res: ServerResponse): void {
  const url = new URL(req.url ?? "/", `http://${req.headers.host}`);
  const provider = url.searchParams.get("provider") ?? undefined;
  const model = url.searchParams.get("model") ?? undefined;
  const jsonl = globalDatasetService.exportDatasetJSONL(provider, model);
  setCORS(res);
  res.writeHead(200, { "Content-Type": "application/jsonl", "Content-Disposition": "attachment; filename=dataset.jsonl" });
  res.end(jsonl);
}

function handleDatasetRankings(_req: IncomingMessage, res: ServerResponse): void {
  const profiles = ["coding", "reasoning", "research", "writing", "agent_tool_calling", "architecture_planning"];
  const rankings: Record<string, unknown> = {};
  for (const profile of profiles) {
    rankings[profile] = globalDatasetService.getProviderRankings(profile);
  }
  json(res, 200, rankings);
}

function handleProviderHealth(_req: IncomingMessage, res: ServerResponse): void {
  const all_states = globalState.getAll();
  const report: Array<{ provider: string; online: boolean; latency_ms: number; error_rate: number; quota_ratio: number }> = [];
  for (const [provider, state] of all_states) {
    report.push({
      provider,
      online: state.health.online,
      latency_ms: state.health.latency_ms,
      error_rate: state.health.error_rate,
      quota_ratio: globalState.getQuotaRatio(provider),
    });
  }
  json(res, 200, { providers: report, timestamp: Date.now() });
}

function notFound(res: ServerResponse): void {
  json(res, 404, { error: { message: "Not found", type: "not_found" } });
}

export function startServer(port = 8080): void {
  const server = createServer(async (req, res) => {
    setCORS(res);
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    const url = new URL(req.url ?? "/", `http://${req.headers.host}`);
    const path = url.pathname;

    const isChatPath = path === "/chat/completions" || path === "/v1/chat/completions";
    const isModelsPath = path === "/models" || path === "/v1/models";
    const isAnthropicPath = path === "/messages" || path === "/v1/messages";

    if (req.method === "POST" && isChatPath) {
      await handleChat(req, res);
    } else if (req.method === "POST" && isAnthropicPath) {
      await handleAnthropicMessages(req, res);
    } else if (req.method === "GET" && isModelsPath) {
      handleModels(req, res);
    } else if (req.method === "GET" && (path === "/datasets" || path === `${API_PREFIX}/datasets`)) {
      handleDatasets(res);
    } else if (req.method === "GET" && (path === "/datasets/export" || path === `${API_PREFIX}/datasets/export`)) {
      handleDatasetExport(req, res);
    } else if (req.method === "GET" && (path === "/datasets/rankings" || path === `${API_PREFIX}/datasets/rankings`)) {
      handleDatasetRankings(req, res);
    } else if (req.method === "GET" && (path === "/health/providers" || path === `${API_PREFIX}/health/providers`)) {
      handleProviderHealth(req, res);
    } else if (req.method === "GET" && path === "/health") {
      json(res, 200, { status: "ok", timestamp: Date.now() });
    } else if (req.method === "GET" && path === "/") {
      json(res, 200, {
        service: "Autonomous-Gateway-Kernel",
        version: "0.1.0",
        endpoints: [
          "POST /chat/completions    (or /v1/chat/completions) — OpenAI format",
          "POST /messages            (or /v1/messages)         — Anthropic format (Claude Code)",
          "GET  /models              (or /v1/models)",
          "GET  /datasets",
          "GET  /datasets/export",
          "GET  /datasets/rankings",
          "GET  /health/providers",
          "GET  /health",
        ],
      });
    } else {
      if (DEBUG) console.log(`[DEBUG] ${req.method} ${path} — 404`);
      notFound(res);
    }
  });

  server.listen(port, () => {
    console.log(`Autonomous Gateway Kernel listening on http://localhost:${port}`);
    console.log(`API: POST ${API_PREFIX}/chat/completions`);
    console.log(`Datasets: GET ${API_PREFIX}/datasets`);
    console.log(`Health: GET /health`);
  });
}
