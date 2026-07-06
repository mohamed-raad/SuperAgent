/**
 * SuperAgent backend bridge — replaces hermes-agent IPC with SuperAgent
 * API calls. The desktop renderer interfaces with the same IPC shape but
 * this bridge routes all calls to SuperAgent's FastAPI server (port 8080).
 */

import { ChildProcess, spawn } from "child_process";
import { randomUUID } from "crypto";
import {
  existsSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
} from "fs";
import { join } from "path";
import { homedir } from "os";
import http from "http";
import WebSocket from "ws";
import {
  type Attachment,
  escapeXmlAttr,
} from "../../shared/attachments";
import { type SessionModelOverride } from "../../shared/model-override";
import {
  chatToolEventFromPayload,
  chatToolProgressLabel,
  type ChatToolEvent,
} from "../../shared/chat-stream";
// import { getConfigValue } from "../config";

// ── SuperAgent paths ────────────────────────────────────────

export const SUPERAGENT_HOME =
  process.env.SUPERAGENT_HOME?.trim() ||
  join(homedir(), ".superagent");

export const SUPERAGENT_REPO = (() => {
  const envRepo = process.env.SUPERAGENT_REPO?.trim();
  if (envRepo) return envRepo;
  const candidate = join(__dirname, "..", "..", "..", "..", "superagent");
  if (existsSync(candidate)) return candidate;
  return join(SUPERAGENT_HOME, "superagent");
})();

export const SUPERAGENT_PYTHON = (() => {
  const venv = join(SUPERAGENT_REPO, ".venv");
  const isWin = process.platform === "win32";
  const py = isWin
    ? join(venv, "Scripts", "pythonw.exe")
    : join(venv, "bin", "python3");
  if (existsSync(py)) return py;
  return isWin ? "pythonw.exe" : "python3";
})();

export const SUPERAGENT_CONFIG = join(SUPERAGENT_HOME, "config.yaml");
export const SUPERAGENT_ENV = join(SUPERAGENT_HOME, ".env");

// ── API endpoints ───────────────────────────────────────────

const API_BASE = "http://127.0.0.1:8080";

export function getApiUrl(): string {
  return API_BASE;
}

export function getApiAuthHeaders(): Record<string, string> {
  const apiKey = process.env.SUPERAGENT_API_KEY || "";
  if (apiKey) return { Authorization: `Bearer ${apiKey}` };
  return {};
}

function getJsonHeaders(bodyBuf: Buffer): Record<string, string> {
  return {
    "Content-Type": "application/json",
    "Content-Length": String(bodyBuf.length),
    ...getApiAuthHeaders(),
  };
}

// ── Health / readiness ──────────────────────────────────────

export function isApiServerReady(): Promise<boolean> {
  return new Promise((resolve) => {
    const req = http.request(
      `${API_BASE}/api/health/ping`,
      { method: "GET", timeout: 2000 },
      (res) => {
        resolve(res.statusCode === 200);
        res.resume();
      },
    );
    req.on("error", () => resolve(false));
    req.on("timeout", () => { req.destroy(); resolve(false); });
    req.end();
  });
}

export async function waitForApiReady(timeoutMs = 15000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await isApiServerReady()) return true;
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}

// ── Server management ───────────────────────────────────────

let serverProcess: ChildProcess | null = null;

export async function ensureServerRunning(): Promise<boolean> {
  if (await isApiServerReady()) return true;
  if (serverProcess && serverProcess.exitCode === null) {
    return waitForApiReady();
  }
  return startServer();
}

export async function startServer(): Promise<boolean> {
  if (!existsSync(SUPERAGENT_PYTHON) && !existsSync(SUPERAGENT_REPO)) {
    console.warn("[superagent] Python or repo not found, cannot start server");
    return false;
  }
  const args = ["-m", "superagent", "server"];
  const cwd = existsSync(SUPERAGENT_REPO) ? SUPERAGENT_REPO : undefined;
  serverProcess = spawn(SUPERAGENT_PYTHON, args, {
    cwd,
    env: {
      ...process.env,
      SUPERAGENT_HOME,
      PYTHONUNBUFFERED: "1",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  serverProcess.stdout?.on("data", (chunk: Buffer) => {
    console.log(`[superagent-server] ${chunk.toString().trim()}`);
  });
  serverProcess.stderr?.on("data", (chunk: Buffer) => {
    console.warn(`[superagent-server] ${chunk.toString().trim()}`);
  });
  serverProcess.on("exit", (code) => {
    console.log(`[superagent-server] exited (${code})`);
    serverProcess = null;
  });
  return waitForApiReady(30000);
}

export function stopServer(): void {
  if (serverProcess && serverProcess.exitCode === null) {
    serverProcess.kill("SIGTERM");
    serverProcess = null;
  }
}

export function isServerRunning(): boolean {
  return serverProcess !== null && serverProcess.exitCode === null;
}

// ── Chat streaming ──────────────────────────────────────────

export interface ChatCallbacks {
  onChunk: (text: string) => void;
  onReasoningChunk?: (text: string) => void;
  onDone: (sessionId?: string) => void;
  onSessionStarted?: (sessionId: string) => void;
  onError: (error: string) => void;
  onToolProgress?: (tool: string) => void;
  onToolEvent?: (event: ChatToolEvent) => void;
  onUsage?: (usage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    cost?: number;
    rateLimitRemaining?: number;
    rateLimitReset?: number;
    cacheReadTokens?: number;
    cacheWriteTokens?: number;
  }) => void;
  onClarify?: (req: {
    requestId: string;
    question: string;
    choices: string[];
  }) => void;
}

type ChatContent =
  | string
  | Array<
      | { type: "text"; text: string }
      | { type: "image_url"; image_url: { url: string } }
    >;

export function buildUserContent(
  text: string,
  attachments?: Attachment[],
): ChatContent {
  if (!attachments || attachments.length === 0) return text;
  const textFiles = attachments.filter((a) => a.kind === "text-file");
  const pathRefs = attachments.filter(
    (a) => a.kind === "path-ref" && typeof a.path === "string" && a.path,
  );
  const images = attachments.filter(
    (a) => a.kind === "image" && typeof a.dataUrl === "string" && a.dataUrl,
  );
  const parts: string[] = [];
  if (text.trim()) parts.push(text);
  for (const f of textFiles) {
    if (typeof f.text !== "string") continue;
    const name = escapeXmlAttr(f.name);
    const mime = escapeXmlAttr(f.mime || "text/plain");
    parts.push(`<file name="${name}" mime="${mime}">\n${f.text}\n</file>`);
  }
  if (pathRefs.length > 0) {
    parts.push(pathRefs.map((f) => `[Attached file: ${f.path}]`).join("\n"));
  }
  const composedText = parts.join("\n\n");
  if (images.length === 0) return composedText;
  const imageParts = images.map((img) => ({
    type: "image_url" as const,
    image_url: { url: img.dataUrl! },
  }));
  if (!composedText) return imageParts;
  return [{ type: "text" as const, text: composedText }, ...imageParts];
}

export function sendMessage(
  message: string,
  cb: ChatCallbacks,
  _resumeSessionId?: string,
  history?: Array<{ role: string; content: string }>,
  attachments?: Attachment[],
  _contextFolder?: string,
  _override?: SessionModelOverride,
): { abort: () => void } {
  const controller = new AbortController();
  const messages: Array<{ role: string; content: ChatContent }> = [];
  if (history && history.length > 0) {
    for (const msg of history) {
      messages.push({
        role: msg.role === "agent" ? "assistant" : msg.role,
        content: msg.content,
      });
    }
  }
  const userContent = buildUserContent(message, attachments);
  messages.push({ role: "user", content: userContent });

  const sessionId = _resumeSessionId || `desk-${Date.now()}-${randomUUID()}`;
  const bodyObj = {
    model: "superagent",
    messages,
    stream: true,
    session_id: sessionId,
  };
  const body = JSON.stringify(bodyObj);
  const bodyBuf = Buffer.from(body, "utf-8");
  const headers = getJsonHeaders(bodyBuf);
  headers["X-SuperAgent-Session-Id"] = sessionId;

  let announcedSession = false;
  function announceSession(): void {
    if (!announcedSession) {
      announcedSession = true;
      cb.onSessionStarted?.(sessionId);
    }
  }
  if (_resumeSessionId) announceSession();

  let hasContent = false;
  let finished = false;
  let lastError = "";
  const toolProgressRe = /^`([^\s`]+)\s+([^`]+)`$/;

  function finish(error?: string): void {
    if (finished) return;
    finished = true;
    if (error) cb.onError(error);
    else cb.onDone(sessionId);
  }

  const chatUrl = `${API_BASE}/v1/chat/completions`;
  const req = http.request(
    chatUrl,
    {
      method: "POST",
      headers,
      signal: controller.signal,
      timeout: 120000,
    },
    (res) => {
      const sid = res.headers["x-hermes-session-id"] ||
        res.headers["x-superagent-session-id"];
      if (sid && typeof sid === "string") {
        announceSession();
      }

      if (res.statusCode !== 200) {
        let errBody = "";
        res.on("data", (d) => { errBody += d.toString(); });
        res.on("end", () => {
          try {
            const err = JSON.parse(errBody);
            finish(err.error?.message || `API error ${res.statusCode}`);
          } catch {
            finish(`API server returned ${res.statusCode}: ${errBody.slice(0, 200)}`);
          }
        });
        return;
      }

      let buffer = "";
      res.on("data", (chunk: Buffer) => {
        buffer += chunk.toString();
        const parts = buffer.split("\n\n");
        buffer = parts.pop() || "";
        for (const part of parts) {
          if (processSseBlock(part)) return;
        }
      });

      res.on("end", () => {
        if (buffer.trim()) {
          for (const part of buffer.split("\n\n")) {
            if (processSseBlock(part)) return;
          }
        }
        finish(hasContent ? undefined : lastError || "No response from server");
      });

      res.on("error", (err) => {
        if (err.message === "aborted" || err.name === "AbortError") return;
        finish(`Stream error: ${err.message}`);
      });
    },
  );

  req.on("error", (err) => {
    if (err.name === "AbortError") return;
    finish(`API request failed: ${err.message}`);
  });
  req.on("timeout", () => {
    finish("API request timed out. Check the SuperAgent server.");
    req.destroy();
  });

  req.write(bodyBuf);
  req.end();

  function processSseBlock(block: string): boolean {
    let eventType = "";
    let dataLine = "";
    for (const line of block.split("\n")) {
      if (line.startsWith("event: ")) eventType = line.slice(7).trim();
      else if (line.startsWith("data: ")) dataLine = line.slice(6);
    }
    if (!dataLine) return false;
    if (eventType) {
      processCustomEvent(eventType, dataLine);
      return false;
    }
    return processSseData(dataLine);
  }

  function processCustomEvent(eventType: string, data: string): void {
    if (eventType === "superagent.tool.progress") {
      try {
        const payload = JSON.parse(data);
        const toolEvent = chatToolEventFromPayload(payload);
        announceSession();
        if (cb.onToolEvent) cb.onToolEvent(toolEvent);
        if (!cb.onToolEvent && cb.onToolProgress) {
          cb.onToolProgress(chatToolProgressLabel(toolEvent));
        }
      } catch { /* skip */ }
    }
  }

  function processSseData(data: string): boolean {
    if (data === "[DONE]") {
      finish(hasContent ? undefined : lastError);
      return true;
    }
    try {
      const parsed = JSON.parse(data);
      if (parsed.error) {
        lastError = parsed.error.message || JSON.stringify(parsed.error);
        return false;
      }
      const choice = parsed.choices?.[0];
      const delta = choice?.delta;
      if (parsed.usage && cb.onUsage) {
        cb.onUsage({
          promptTokens: parsed.usage.prompt_tokens || 0,
          completionTokens: parsed.usage.completion_tokens || 0,
          totalTokens: parsed.usage.total_tokens || 0,
          cost: parsed.usage.cost,
          rateLimitRemaining: parsed.usage.rate_limit_remaining,
          rateLimitReset: parsed.usage.rate_limit_reset,
          cacheReadTokens: parsed.usage.cache_read_tokens ??
            parsed.usage.prompt_tokens_details?.cached_tokens,
          cacheWriteTokens: parsed.usage.cache_write_tokens,
        });
      }
      const reasoningDelta = extractReasoningDelta(delta);
      if (reasoningDelta && cb.onReasoningChunk) {
        announceSession();
        cb.onReasoningChunk(reasoningDelta);
      }
      if (delta?.content) {
        const content = delta.content.trim();
        const match = toolProgressRe.exec(content);
        if (match && cb.onToolProgress) {
          cb.onToolProgress(`${match[1]} ${match[2]}`);
        } else {
          hasContent = true;
          announceSession();
          cb.onChunk(delta.content);
        }
      }
    } catch { /* skip */ }
    return false;
  }

  return { abort: () => controller.abort() };
}

export function extractReasoningDelta(delta: unknown): string {
  if (!delta || typeof delta !== "object") return "";
  const d = delta as Record<string, unknown>;
  if (typeof d.reasoning_content === "string" && d.reasoning_content) return d.reasoning_content;
  if (typeof d.reasoning === "string" && d.reasoning) return d.reasoning;
  return "";
}

// ── Audio transcription ─────────────────────────────────────

export async function transcribeAudio(
  audio: Uint8Array,
  mimeType: string,
): Promise<string> {
  const safeMime = mimeType || "audio/webm";
  const body = {
    data_url: `data:${safeMime};base64,${Buffer.from(audio).toString("base64")}`,
    mime_type: safeMime,
  };
  const res = await fetch(`${API_BASE}/api/audio/transcribe`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...getApiAuthHeaders(),
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(`Transcription failed (${res.status})`);
  }
  const data = await res.json().catch(() => null) as { transcript?: string; text?: string } | null;
  if (!data) throw new Error("Transcription returned invalid response");
  return (data.transcript || data.text || "").trim();
}

// ── Dashboard / WebSocket ───────────────────────────────────

let ws: WebSocket | null = null;

export function connectWebSocket(token?: string): WebSocket {
  const url = `${API_BASE.replace(/^http/, "ws")}/api/ws${token ? `?token=${encodeURIComponent(token)}` : ""}`;
  ws = new WebSocket(url);
  ws.on("open", () => console.log("[superagent] dashboard WS connected"));
  ws.on("close", () => { ws = null; });
  ws.on("error", (err) => console.warn("[superagent] dashboard WS error:", err));
  return ws;
}

export function disconnectWebSocket(): void {
  ws?.close();
  ws = null;
}

export function sendWsMessage(method: string, params: Record<string, unknown> = {}): void {
  if (!ws || ws.readyState !== WebSocket.OPEN) {
    throw new Error("WebSocket is not connected");
  }
  ws.send(JSON.stringify({ jsonrpc: "2.0", id: Date.now().toString(), method, params }));
}

// ── Install / version ───────────────────────────────────────

export interface InstallStatus {
  installed: boolean;
  configured: boolean;
  hasApiKey: boolean;
  verified: boolean;
  activeProfile?: string;
}

export function checkInstallStatus(): InstallStatus {
  const installed = existsSync(SUPERAGENT_PYTHON) || existsSync(SUPERAGENT_REPO);
  const configured = existsSync(SUPERAGENT_ENV) || existsSync(SUPERAGENT_CONFIG);
  return {
    installed,
    configured,
    hasApiKey: configured,
    verified: installed,
  };
}

export async function getVersion(): Promise<string | null> {
  try {
    const { version } = JSON.parse(
      readFileSync(join(SUPERAGENT_REPO, "pyproject.toml"), "utf-8")
        .replace(/.*^version\s*=\s*"([^"]+)".*/ms, '$1'),
    );
    return version || null;
  } catch {
    return null;
  }
}

// ── Config file helpers ─────────────────────────────────────

export function readConfigFile(): Record<string, unknown> {
  try {
    if (!existsSync(SUPERAGENT_CONFIG)) return {};
    const content = readFileSync(SUPERAGENT_CONFIG, "utf-8");
    return JSON.parse(content);
  } catch {
    return {};
  }
}

export function writeConfigFile(data: Record<string, unknown>): void {
  if (!existsSync(SUPERAGENT_HOME)) {
    mkdirSync(SUPERAGENT_HOME, { recursive: true });
  }
  writeFileSync(SUPERAGENT_CONFIG, JSON.stringify(data, null, 2), "utf-8");
}

export function readEnvFile(): Record<string, string> {
  try {
    if (!existsSync(SUPERAGENT_ENV)) return {};
    const content = readFileSync(SUPERAGENT_ENV, "utf-8");
    const result: Record<string, string> = {};
    for (const line of content.split("\n")) {
      const trimmed = line.trim();
      if (trimmed.startsWith("#") || !trimmed.includes("=")) continue;
      const eqIndex = trimmed.indexOf("=");
      const key = trimmed.substring(0, eqIndex).trim();
      let value = trimmed.substring(eqIndex + 1).trim();
      if ((value.startsWith('"') && value.endsWith('"')) ||
          (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      result[key] = value;
    }
    return result;
  } catch {
    return {};
  }
}

export function setEnvValue(key: string, value: string): void {
  if (!existsSync(SUPERAGENT_HOME)) {
    mkdirSync(SUPERAGENT_HOME, { recursive: true });
  }
  const content = existsSync(SUPERAGENT_ENV) ? readFileSync(SUPERAGENT_ENV, "utf-8") : "";
  const lines = content.split("\n");
  let found = false;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim().match(new RegExp(`^#?\\s*${escapeRegex(key)}\\s*=`))) {
      lines[i] = `${key}=${value}`;
      found = true;
      break;
    }
  }
  if (!found) lines.push(`${key}=${value}`);
  writeFileSync(SUPERAGENT_ENV, lines.join("\n"), "utf-8");
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// ── Registry / Skills / Models ──────────────────────────────

export function listModels() {
  return readConfigFile().models || [];
}

export function listSkills() {
  return readConfigFile().skills || [];
}

export function listMemoryProviders() {
  return readConfigFile().memory || [];
}
