interface ProviderUsage {
  provider: string;
  tokens_used: number;
  tokens_limit: number;
  requests: number;
  last_model: string;
}

const PROVIDER_LIMITS: Record<string, number> = {
  cerebras: 30000,
  gemini: 100000,
  nvidia: 50000,
  mistral: 50000,
};

const usage = new Map<string, ProviderUsage>();

// Brain model RPD tracking
const BRAIN_MODELS = [
  { name: "gemini-3.1-flash-lite", alias: "Brain (Gemini)", rpd_limit: 500 },
  { name: "gemma-4-31b", alias: "Brain (Gemma)", rpd_limit: 1500 },
];
const brainUsage = new Map<string, number>();

function bar(used: number, limit: number, width = 20): string {
  const ratio = Math.min(used / limit, 1);
  const filled = Math.round(ratio * width);
  const empty = width - filled;
  const color = ratio > 0.8 ? "\x1b[31m" : ratio > 0.5 ? "\x1b[33m" : "\x1b[32m";
  const reset = "\x1b[0m";
  return `${color}${"█".repeat(filled)}${"░".repeat(empty)}${reset}`;
}

export function recordTokens(provider: string, model: string, tokens: number): void {
  const prev = usage.get(provider) ?? {
    provider,
    tokens_used: 0,
    tokens_limit: PROVIDER_LIMITS[provider] ?? 50000,
    requests: 0,
    last_model: "",
  };
  prev.tokens_used += tokens;
  prev.requests++;
  prev.last_model = model;
  usage.set(provider, prev);
}

export function recordBrainUse(model: string): void {
  brainUsage.set(model, (brainUsage.get(model) ?? 0) + 1);
}

export function displayStatus(): void {
  const providers = Array.from(usage.values());
  const brains = BRAIN_MODELS.map(b => ({
    name: b.alias,
    used: brainUsage.get(b.name) ?? 0,
    limit: b.rpd_limit,
  }));

  console.log("\n\x1b[36m┌──────────────────────────────────────────────────────┐\x1b[0m");
  console.log("\x1b[36m│\x1b[0m  \x1b[1mProvider Token Usage\x1b[0m                                \x1b[36m│\x1b[0m");
  console.log("\x1b[36m├──────────────────────────────────────────────────────┤\x1b[0m");

  for (const p of providers) {
    const b = bar(p.tokens_used, p.tokens_limit);
    const name = p.provider.padEnd(10);
    const tokens = `${p.tokens_used}/${p.tokens_limit}`.padStart(12);
    const reqs = `${p.requests} reqs`.padStart(8);
    console.log(`\x1b[36m│\x1b[0m  ${name} ${b} ${tokens} ${reqs}  \x1b[36m│\x1b[0m`);
  }

  console.log("\x1b[36m├──────────────────────────────────────────────────────┤\x1b[0m");
  console.log("\x1b[36m│\x1b[0m  \x1b[1mBrain Model RPD Usage\x1b[0m                               \x1b[36m│\x1b[0m");
  console.log("\x1b[36m├──────────────────────────────────────────────────────┤\x1b[0m");

  for (const b of brains) {
    const barStr = bar(b.used, b.limit);
    const name = b.name.padEnd(18);
    const reqs = `${b.used}/${b.limit}`.padStart(8);
    console.log(`\x1b[36m│\x1b[0m  ${name} ${barStr} ${reqs}  \x1b[36m│\x1b[0m`);
  }

  console.log("\x1b[36m└──────────────────────────────────────────────────────┘\x1b[0m\n");
}

export function resetUsage(): void {
  usage.clear();
  brainUsage.clear();
}
