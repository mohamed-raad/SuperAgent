import { globalBus } from "../events/index.js";

export interface ConfidenceInput {
  code: string;
  ast_valid: boolean;
  build_success: boolean;
  lint_passed: boolean;
  validator_agreement: number;
  weights?: ConfidenceWeights;
}

export interface ConfidenceWeights {
  ast: number;
  build: number;
  lint: number;
  validators: number;
}

export interface ConfidenceResult {
  score: number;
  passed: boolean;
  breakdown: {
    ast_score: number;
    build_score: number;
    lint_score: number;
    validator_score: number;
  };
}

const DEFAULT_WEIGHTS: ConfidenceWeights = {
  ast: 0.3,
  build: 0.3,
  lint: 0.2,
  validators: 0.2,
};

export class ConfidenceEngine {
  private weights: ConfidenceWeights;

  constructor(weights?: Partial<ConfidenceWeights>) {
    this.weights = { ...DEFAULT_WEIGHTS, ...weights };
  }

  evaluate(input: ConfidenceInput, threshold = 80): ConfidenceResult {
    const ast_score = input.ast_valid ? 100 : 0;
    const build_score = input.build_success ? 100 : 0;
    const lint_score = input.lint_passed ? 100 : 0;
    const validator_score = input.validator_agreement;

    const score = Math.round(
      ast_score * this.weights.ast
        + build_score * this.weights.build
        + lint_score * this.weights.lint
        + validator_score * this.weights.validators,
    );

    const result: ConfidenceResult = {
      score,
      passed: score >= threshold,
      breakdown: { ast_score, build_score, lint_score, validator_score },
    };

    globalBus.emit("confidence:evaluate", { score, threshold, passed: result.passed });
    return result;
  }
}

export const globalConfidence = new ConfidenceEngine();
