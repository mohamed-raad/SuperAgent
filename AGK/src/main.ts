import { startServer } from "./api/HTTPServer.js";
import { globalRouter } from "./router/index.js";
import { globalProfiles } from "./profiles/index.js";
import { globalDiscovery } from "./registry/index.js";
import type { ProviderAdapter } from "./types/index.js";
import { CerebrasAdapter } from "./providers/cerebras/index.js";
import { GeminiAdapter } from "./providers/gemini/index.js";
import { NvidiaAdapter } from "./providers/nvidia/index.js";
import { MistralAdapter } from "./providers/mistral/index.js";

// ── Provider Registration ──────────────────────────────────────────────
const providers: Array<{ name: string; adapter: ProviderAdapter | null }> = [
  { name: "cerebras", adapter: process.env["CEREBRAS_API_KEY"] ? new CerebrasAdapter(process.env["CEREBRAS_API_KEY"]!) : null },
  { name: "gemini", adapter: process.env["GEMINI_API_KEY"] ? new GeminiAdapter(process.env["GEMINI_API_KEY"]!) : null },
  { name: "nvidia", adapter: process.env["NVIDIA_API_KEY"] ? new NvidiaAdapter(process.env["NVIDIA_API_KEY"]!) : null },
  { name: "mistral", adapter: process.env["MISTRAL_API_KEY"] ? new MistralAdapter(process.env["MISTRAL_API_KEY"]!) : null },
];

for (const { name, adapter } of providers) {
  if (adapter) {
    globalRouter.register(name, adapter);
    console.log(`Registered provider: ${name}`);
  } else {
    console.log(`Skipping provider: ${name} (no API key)`);
  }
}

console.log(`[Main] Registered providers: ${globalRouter.getProviderNames().join(", ")}`);

// ── Profile Candidates (from .env domain sections) ─────────────────────
// Coding: glm-5.2 + minimax-m3 for generation, validation, debugging
for (let i = 1; i <= 5; i++) {
  const provider = process.env[`CODING_${i}_PROVIDER`];
  const model = process.env[`CODING_${i}_MODEL`];
  if (provider && model) {
    globalProfiles.setCandidate("coding", "primary", provider, model, 10 - i);
  }
}

// Coding validators
for (let i = 1; i <= 3; i++) {
  const provider = process.env[`CODING_VALIDATOR_${i}_PROVIDER`];
  const model = process.env[`CODING_VALIDATOR_${i}_MODEL`];
  if (provider && model) {
    globalProfiles.setCandidate("coding", "parallel", provider, model, 9 - i);
  }
}

// Coding optimizers
for (let i = 1; i <= 2; i++) {
  const provider = process.env[`CODING_OPTIMIZER_${i}_PROVIDER`];
  const model = process.env[`CODING_OPTIMIZER_${i}_MODEL`];
  if (provider && model) {
    globalProfiles.setCandidate("coding", "fallback", provider, model, 7 - i);
  }
}

// Reasoning
for (let i = 1; i <= 4; i++) {
  const provider = process.env[`REASONING_${i}_PROVIDER`];
  const model = process.env[`REASONING_${i}_MODEL`];
  if (provider && model) {
    const tier = i <= 1 ? "primary" : "fallback";
    globalProfiles.setCandidate("reasoning", tier, provider, model, 10 - i);
  }
}

// Research
for (let i = 1; i <= 4; i++) {
  const provider = process.env[`RESEARCH_${i}_PROVIDER`];
  const model = process.env[`RESEARCH_${i}_MODEL`];
  if (provider && model) {
    const tier = i <= 1 ? "primary" : i <= 2 ? "parallel" : "fallback";
    globalProfiles.setCandidate("research", tier, provider, model, 10 - i);
  }
}

// Writing
for (let i = 1; i <= 3; i++) {
  const provider = process.env[`WRITING_${i}_PROVIDER`];
  const model = process.env[`WRITING_${i}_MODEL`];
  if (provider && model) {
    const tier = i <= 1 ? "primary" : "fallback";
    globalProfiles.setCandidate("writing", tier, provider, model, 10 - i);
  }
}

// Agent / Tool Calling
for (let i = 1; i <= 3; i++) {
  const provider = process.env[`AGENT_${i}_PROVIDER`];
  const model = process.env[`AGENT_${i}_MODEL`];
  if (provider && model) {
    const tier = i <= 1 ? "primary" : "fallback";
    globalProfiles.setCandidate("agent_tool_calling", tier, provider, model, 10 - i);
  }
}
for (let i = 1; i <= 1; i++) {
  const provider = process.env[`AGENT_VALIDATOR_${i}_PROVIDER`];
  const model = process.env[`AGENT_VALIDATOR_${i}_MODEL`];
  if (provider && model) {
    globalProfiles.setCandidate("agent_tool_calling", "parallel", provider, model, 8);
  }
}

// Architecture / Planning
for (let i = 1; i <= 3; i++) {
  const provider = process.env[`ARCH_${i}_PROVIDER`];
  const model = process.env[`ARCH_${i}_MODEL`];
  if (provider && model) {
    const tier = i <= 1 ? "primary" : "fallback";
    globalProfiles.setCandidate("architecture_planning", tier, provider, model, 10 - i);
  }
}

// Dynamic model discovery — runs on startup + periodic cron
globalDiscovery.start();

const PORT = parseInt(process.env["PORT"] ?? "8080", 10);
startServer(PORT);
