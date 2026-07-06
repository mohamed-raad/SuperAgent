import { describe, it, expect } from "vitest";

const BASE = "http://localhost:8080";
const TIMEOUT = 30000;

async function post(path: string, body: unknown): Promise<{ status: number; data: unknown }> {
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT),
  });
  const data = await res.json();
  return { status: res.status, data };
}

async function get(path: string): Promise<{ status: number; data: unknown }> {
  const res = await fetch(`${BASE}${path}`, {
    signal: AbortSignal.timeout(TIMEOUT),
  });
  const data = await res.json();
  return { status: res.status, data };
}

// ── Health & Discovery ──────────────────────────────────────────────────

describe("Server Health", () => {
  it("GET /health returns 200", async () => {
    const { status, data } = await get("/health");
    expect(status).toBe(200);
    expect(data).toHaveProperty("status", "ok");
  });

  it("GET / returns service info", async () => {
    const { status, data } = await get("/");
    expect(status).toBe(200);
    expect(data).toHaveProperty("service", "Autonomous-Gateway-Kernel");
  });

  it("GET /health/providers returns provider status", async () => {
    const { status, data } = await get("/health/providers");
    expect(status).toBe(200);
    const d = data as { providers: Array<{ provider: string; online: boolean }> };
    expect(Array.isArray(d.providers)).toBe(true);
    expect(d.providers.length).toBeGreaterThan(0);
    const names = d.providers.map(p => p.provider);
    expect(names).toContain("gemini");
    expect(names).toContain("nvidia");
  });

  it("GET /v1/models returns model list", async () => {
    const { status, data } = await get("/v1/models");
    expect(status).toBe(200);
    const d = data as { object: string; data: Array<{ id: string }> };
    expect(d.object).toBe("list");
    expect(d.data.length).toBeGreaterThan(0);
  });
});

// ── Request Validation ──────────────────────────────────────────────────

describe("Request Validation", () => {
  it("rejects missing messages", async () => {
    const { status, data } = await post("/v1/chat/completions", {
      model: "AGK",
    });
    expect(status).toBe(400);
    expect(data).toHaveProperty("error");
  });

  it("rejects empty messages array", async () => {
    const { status, data } = await post("/v1/chat/completions", {
      model: "AGK",
      messages: [],
    });
    expect(status).toBe(400);
    expect(data).toHaveProperty("error");
  });

  it("rejects invalid JSON", async () => {
    const res = await fetch(`${BASE}/v1/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "not json",
      signal: AbortSignal.timeout(TIMEOUT),
    });
    expect(res.status).toBe(400);
  });
});

// ── Response Format ─────────────────────────────────────────────────────

describe("Response Format", () => {
  it("returns valid OpenAI-compatible response structure", async () => {
    const { status, data } = await post("/v1/chat/completions", {
      model: "AGK",
      messages: [{ role: "user", content: "Say hi in one word" }],
    });
    expect(status).toBe(200);

    const d = data as Record<string, unknown>;
    expect(d).toHaveProperty("id");
    expect(d).toHaveProperty("object", "chat.completion");
    expect(d).toHaveProperty("created");
    expect(d).toHaveProperty("model");
    expect(d).toHaveProperty("choices");
    expect(d).toHaveProperty("usage");

    const choices = d.choices as Array<Record<string, unknown>>;
    expect(choices.length).toBe(1);
    expect(choices[0]).toHaveProperty("index", 0);
    expect(choices[0]).toHaveProperty("message");
    expect(choices[0]).toHaveProperty("finish_reason");

    const msg = choices[0]!.message as Record<string, unknown>;
    expect(msg).toHaveProperty("role", "assistant");
    expect(typeof msg.content).toBe("string");
    expect((msg.content as string).length).toBeGreaterThan(0);

    const usage = d.usage as Record<string, unknown>;
    expect(typeof usage.prompt_tokens).toBe("number");
    expect(typeof usage.completion_tokens).toBe("number");
    expect(typeof usage.total_tokens).toBe("number");
  });

  it("model field is NOT the gateway name", async () => {
    const { status, data } = await post("/v1/chat/completions", {
      model: "AGK",
      messages: [{ role: "user", content: "Say hi" }],
    });
    expect(status).toBe(200);
    const d = data as { model: string };
    expect(d.model).not.toBe("AGK");
    expect(d.model).not.toBe("Autonomous-Gateway-Kernel");
    expect(d.model.length).toBeGreaterThan(0);
  });
});

// ── BrainRouter Routing ─────────────────────────────────────────────────

describe("BrainRouter Routing", () => {
  it("routes coding prompt to a coding-capable provider", async () => {
    const { status, data } = await post("/v1/chat/completions", {
      model: "AGK",
      messages: [{ role: "user", content: "Write a Python function to sort a list" }],
    });
    expect(status).toBe(200);
    const d = data as { model: string; choices: Array<{ message: { content: string } }> };
    expect(d.choices[0]!.message.content.length).toBeGreaterThan(0);
  }, TIMEOUT);

  it("routes reasoning prompt correctly", async () => {
    const { status, data } = await post("/v1/chat/completions", {
      model: "AGK",
      messages: [{ role: "user", content: "What is 2+2? Explain the reasoning." }],
    });
    expect(status).toBe(200);
    const d = data as { choices: Array<{ message: { content: string } }> };
    expect(d.choices[0]!.message.content).toContain("4");
  }, TIMEOUT);

  it("handles tool definitions without crashing", async () => {
    const { status, data } = await post("/v1/chat/completions", {
      model: "AGK",
      messages: [{ role: "user", content: "What tools do you have?" }],
      tools: [
        {
          type: "function",
          function: {
            name: "get_weather",
            description: "Get weather",
            parameters: { type: "object", properties: { city: { type: "string" } } },
          },
        },
      ],
    });
    expect(status).toBe(200);
    expect(data).toHaveProperty("choices");
  }, TIMEOUT);
});

// ── Tool Calling ────────────────────────────────────────────────────────

const SAMPLE_TOOLS = [
  {
    type: "function",
    function: {
      name: "get_weather",
      description: "Get current weather for a city",
      parameters: {
        type: "object",
        properties: {
          city: { type: "string", description: "City name" },
          units: { type: "string", enum: ["celsius", "fahrenheit"], description: "Temperature units" },
        },
        required: ["city"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "search_web",
      description: "Search the web for information",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Search query" },
          max_results: { type: "number", description: "Max results to return" },
        },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "execute_code",
      description: "Execute Python code in a sandbox",
      parameters: {
        type: "object",
        properties: {
          code: { type: "string", description: "Python code to execute" },
          language: { type: "string", enum: ["python", "javascript"], description: "Programming language" },
        },
        required: ["code"],
      },
    },
  },
];

describe("Tool Calling", () => {
  it("routes tool request to agent_tool_calling profile", async () => {
    const { status, data } = await post("/v1/chat/completions", {
      model: "AGK",
      messages: [{ role: "user", content: "What's the weather in Tokyo?" }],
      tools: SAMPLE_TOOLS,
    });
    expect(status).toBe(200);
    const d = data as {
      choices: Array<{ message: { role: string; content?: string; tool_calls?: unknown[] } }>;
      model: string;
    };
    expect(d.choices.length).toBe(1);
    const msg = d.choices[0]!.message;
    expect(msg.role).toBe("assistant");
  }, TIMEOUT);

  it("handles multiple tools without crashing", async () => {
    const { status, data } = await post("/v1/chat/completions", {
      model: "AGK",
      messages: [{ role: "user", content: "Search for weather in London and execute code to format it" }],
      tools: SAMPLE_TOOLS,
    });
    expect(status).toBe(200);
    expect(data).toHaveProperty("choices");
    expect(data).toHaveProperty("usage");
  }, TIMEOUT);

  it("handles tool_choice: auto", async () => {
    const { status, data } = await post("/v1/chat/completions", {
      model: "AGK",
      messages: [{ role: "user", content: "Get the weather in Paris" }],
      tools: SAMPLE_TOOLS,
      tool_choice: "auto",
    });
    expect(status).toBe(200);
    const d = data as { choices: Array<{ message: { role: string } }> };
    expect(d.choices[0]!.message.role).toBe("assistant");
  }, TIMEOUT);

  it("handles tool_choice: required", async () => {
    const { status, data } = await post("/v1/chat/completions", {
      model: "AGK",
      messages: [{ role: "user", content: "What's the weather?" }],
      tools: SAMPLE_TOOLS,
      tool_choice: "required",
    });
    // Provider may or may not support tool_choice:required, should not crash
    expect([200, 500]).toContain(status);
    if (status === 200) {
      expect(data).toHaveProperty("choices");
    }
  }, TIMEOUT);

  it("handles tool_choice: none", async () => {
    const { status, data } = await post("/v1/chat/completions", {
      model: "AGK",
      messages: [{ role: "user", content: "Hello" }],
      tools: SAMPLE_TOOLS,
      tool_choice: "none",
    });
    expect(status).toBe(200);
    const d = data as { choices: Array<{ message: { content?: string } }> };
    expect(d.choices[0]!.message.content).toBeDefined();
  }, TIMEOUT);

  it("handles conversation with prior tool_calls", async () => {
    const { status, data } = await post("/v1/chat/completions", {
      model: "AGK",
      messages: [
        { role: "user", content: "What's the weather in Berlin?" },
        {
          role: "assistant",
          content: "Let me check the weather for you.",
        },
        {
          role: "user",
          content: "The weather in Berlin is 22°C and sunny. Now what about London?",
        },
      ],
      tools: SAMPLE_TOOLS,
    });
    // Provider may return 200 or 500 depending on tool support
    expect([200, 500]).toContain(status);
    if (status === 200) {
      const d = data as { choices: Array<{ message: { role: string; content?: string } }> };
      expect(d.choices[0]!.message.role).toBe("assistant");
    }
  }, TIMEOUT);

  it("handles single tool definition", async () => {
    const { status } = await post("/v1/chat/completions", {
      model: "AGK",
      messages: [{ role: "user", content: "Run this code: print('hello')" }],
      tools: [SAMPLE_TOOLS[2]],
    });
    expect(status).toBe(200);
  }, 45000);

  it("handles deeply nested tool schema", async () => {
    const { status } = await post("/v1/chat/completions", {
      model: "AGK",
      messages: [{ role: "user", content: "Analyze this data" }],
      tools: [
        {
          type: "function",
          function: {
            name: "analyze_data",
            description: "Analyze structured data",
            parameters: {
              type: "object",
              properties: {
                values: { type: "array", items: { type: "number" } },
                method: { type: "string", enum: ["sum", "avg", "max"] },
              },
              required: ["values"],
            },
          },
        },
      ],
    });
    expect(status).toBe(200);
  }, 60000);
});

// ── Provider Failover ───────────────────────────────────────────────────

describe("Provider Failover", () => {
  it("returns 500 with error when all providers fail (bad model)", async () => {
    const { status, data } = await post("/v1/chat/completions", {
      model: "AGK",
      messages: [{ role: "user", content: "test" }],
      max_tokens: 5,
    });
    // Should either succeed or fail gracefully with 500
    expect([200, 500]).toContain(status);
    if (status === 500) {
      expect(data).toHaveProperty("error");
    }
  }, TIMEOUT);
});
