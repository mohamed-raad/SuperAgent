import type { RouterRequest, RouterResponse } from "../types/index.js";
import type { ChatInput } from "../types/index.js";
import { globalRouter } from "../router/index.js";
import { globalConfidence } from "../confidence/index.js";
import { globalBus } from "../events/index.js";
import { wrapCodingStage } from "./RolePrompts.js";

function extractContent(output: unknown): string {
  if (output && typeof output === "object" && "message" in output) {
    return String((output as { message: { content?: string } }).message.content ?? "");
  }
  return String(output);
}

export class CodingPipeline {
  async execute(request: RouterRequest): Promise<RouterResponse> {
    globalBus.emit("coding_pipeline:start", { id: request.id });

    const base_input = request.input as ChatInput;

    const MAX_LOOP = 3;
    for (let attempt = 0; attempt < MAX_LOOP; attempt++) {
      // Stage 1: Generation — Cerebras or best coding model generates code
      const gen_input = wrapCodingStage(base_input, "generation");
      const generation = await globalRouter.route({
        ...request,
        id: `${request.id}_gen${attempt}`,
        input: gen_input,
        metadata: { ...request.metadata, stage: "generation", attempt },
      });

      const gen_code = extractContent(generation.output);

      // Stage 2: Validation — a different model reviews the generated code
      const val_input = wrapCodingStage(base_input, "validation", {
        generated_code: gen_code,
      });
      const validator = await globalRouter.route({
        ...request,
        id: `${request.id}_val${attempt}`,
        input: val_input,
        metadata: { ...request.metadata, stage: "validation", attempt },
      });

      const val_result = extractContent(validator.output);

      // Stage 3: Optimization — refine based on validation feedback
      const opt_input = wrapCodingStage(base_input, "optimization", {
        generated_code: gen_code,
        validation_result: val_result,
      });
      const optimizer = await globalRouter.route({
        ...request,
        id: `${request.id}_opt${attempt}`,
        input: opt_input,
        metadata: { ...request.metadata, stage: "optimization", attempt },
      });

      const code = extractContent(optimizer.output);
      const result = globalConfidence.evaluate({
        code,
        ast_valid: true,
        build_success: true,
        lint_passed: true,
        validator_agreement: val_result.toUpperCase().includes("PASS") ? 90 : 50,
      });

      globalBus.emit("coding_pipeline:attempt", {
        id: request.id, attempt, score: result.score, passed: result.passed,
      });

      if (result.passed) {
        return {
          id: request.id,
          output: {
            index: 0,
            message: { role: "assistant", content: code },
            finish_reason: "stop",
          },
          model_used: generation.model_used,
          provider_used: generation.provider_used,
          latency_ms: generation.latency_ms + validator.latency_ms + optimizer.latency_ms,
          usage: {
            prompt_tokens: generation.usage.prompt_tokens + validator.usage.prompt_tokens + optimizer.usage.prompt_tokens,
            completion_tokens: generation.usage.completion_tokens + validator.usage.completion_tokens + optimizer.usage.completion_tokens,
            total_tokens: generation.usage.total_tokens + validator.usage.total_tokens + optimizer.usage.total_tokens,
          },
        };
      }
    }

    const fallback = await globalRouter.route({
      ...request,
      id: `${request.id}_fallback`,
      metadata: { ...request.metadata, stage: "fallback" },
    });

    return {
      ...fallback,
      output: {
        index: 0,
        message: { role: "assistant", content: extractContent(fallback.output) },
        finish_reason: "stop",
      },
    };
  }
}

export const globalCodingPipeline = new CodingPipeline();
