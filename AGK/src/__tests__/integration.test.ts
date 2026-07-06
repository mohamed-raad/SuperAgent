import { describe, it, expect } from "vitest";

describe("Autonomous Gateway Kernel", () => {
  it("should have dataset module available", async () => {
    const { globalDataset } = await import("../dataset/index.js");
    expect(globalDataset).toBeDefined();
    expect(globalDataset.size).toBe(0);
  });

  it("should have dataset service available", async () => {
    const { globalDatasetService } = await import("../dataset/index.js");
    expect(globalDatasetService).toBeDefined();
  });

  it("should have all provider adapters importable", async () => {
    const { CerebrasAdapter } = await import("../providers/cerebras/index.js");
    const { GeminiAdapter } = await import("../providers/gemini/index.js");
    const { NvidiaAdapter } = await import("../providers/nvidia/index.js");
    const { MistralAdapter } = await import("../providers/mistral/index.js");

    expect(CerebrasAdapter).toBeDefined();
    expect(GeminiAdapter).toBeDefined();
    expect(NvidiaAdapter).toBeDefined();
    expect(MistralAdapter).toBeDefined();
  });

  it("should reject empty model name", async () => {
    const { globalAPI } = await import("../api/OpenAICompatibleAPI.js");
    await expect(globalAPI.chat({
      model: "",
      messages: [{ role: "user", content: "hello" }],
    })).rejects.toThrow("model is required");
  });

  it("should accept any model name", async () => {
    const { globalAPI } = await import("../api/OpenAICompatibleAPI.js");
    try {
      await globalAPI.chat({
        model: "AGK",
        messages: [{ role: "user", content: "hello" }],
      });
    } catch (error) {
      expect(String(error)).not.toContain("Unknown model");
    }
    try {
      await globalAPI.chat({
        model: "llama-3.3-70b",
        messages: [{ role: "user", content: "hello" }],
      });
    } catch (error) {
      expect(String(error)).not.toContain("Unknown model");
    }
  });

  it("should record datasets on request_complete events", async () => {
    const { globalBus } = await import("../events/index.js");
    const { globalDataset } = await import("../dataset/index.js");
    const initial = globalDataset.size;

    globalBus.emit("router:request_complete", {
      id: "test-1",
      provider: "nvidia",
      model: "z-ai/glm-5.2",
      profile: "coding",
      strategy: "single",
      latency_ms: 100,
      usage: { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30 },
    });

    expect(globalDataset.size).toBe(initial + 1);
    const all = globalDataset.all;
    expect(all[all.length - 1]?.model).toBe("z-ai/glm-5.2");
  });

  it("should export datasets by model", async () => {
    const { globalDataset } = await import("../dataset/index.js");
    const by_model = globalDataset.exportByModel();
    expect(by_model.size).toBeGreaterThan(0);
    const records = by_model.get("z-ai/glm-5.2");
    expect(records).toBeDefined();
    expect(records!.length).toBeGreaterThan(0);
  });

  it("should export dataset as JSONL", async () => {
    const { globalDataset } = await import("../dataset/index.js");
    const jsonl = globalDataset.exportJSONL();
    expect(jsonl.length).toBeGreaterThan(0);
    const lines = jsonl.split("\n").filter(l => l.length > 0);
    expect(lines.length).toBe(globalDataset.size);
    for (const line of lines) {
      const parsed = JSON.parse(line);
      expect(parsed).toHaveProperty("model");
      expect(parsed).toHaveProperty("provider");
    }
  });
});

describe("State Tracking", () => {
  it("should track provider state", async () => {
    const { globalState } = await import("../state/index.js");
    globalState.register("test-provider");
    const state = globalState.get("test-provider");
    expect(state).toBeDefined();
    expect(state!.quotas.rpm_remaining).toBe(0);

    globalState.recordLatency("test-provider", 50);
    expect(globalState.get("test-provider")!.latency_history_ms.length).toBe(1);

    globalState.recordTimeout("test-provider", 5000);
    expect(globalState.getTimeoutRate("test-provider")).toBeGreaterThan(0);
  });
});

describe("Registry", () => {
  it("should register and retrieve models", async () => {
    const { globalRegistry } = await import("../registry/index.js");
    globalRegistry.register({
      id: "test-model", provider: "test", context_window: 8192,
      supports_vision: false, supports_tools: true, supports_streaming: true,
      supports_structured_output: true, supports_thinking: false,
      input_price_per_1k: 0, output_price_per_1k: 0,
    });

    const model = globalRegistry.get("test-model");
    expect(model).toBeDefined();
    expect(model!.scores.coding).toBe(50);
    expect(model!.scores.tool_use).toBe(50);

    globalRegistry.updateScore("test-model", "coding", 95);
    expect(globalRegistry.get("test-model")!.scores.coding).toBe(95);
  });
});

describe("Confidence Engine", () => {
  it("should compute S_conf correctly", async () => {
    const { globalConfidence } = await import("../confidence/index.js");
    const result = globalConfidence.evaluate({
      code: "test",
      ast_valid: true,
      build_success: true,
      lint_passed: true,
      validator_agreement: 100,
    });

    expect(result.score).toBe(100);
    expect(result.passed).toBe(true);

    const failed = globalConfidence.evaluate({
      code: "test",
      ast_valid: false,
      build_success: false,
      lint_passed: false,
      validator_agreement: 0,
    }, 50);

    expect(failed.score).toBe(0);
    expect(failed.passed).toBe(false);
  });
});
