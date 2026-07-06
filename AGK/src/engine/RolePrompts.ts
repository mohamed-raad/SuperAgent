import type { ChatInput, Message } from "../types/index.js";

export type Role =
  | "planner"
  | "generator"
  | "validator"
  | "optimizer"
  | "corrector"
  | "critic"
  | "worker"
  | "brain_gemini"
  | "brain_gemma";

const ROLE_SYSTEM_PROMPTS: Record<Role, string> = {
  planner: `You are an expert project planner and task decomposer.
Break the user's request into clear, independent sub-tasks that can be executed in parallel.
Output each sub-task on its own line. Be specific and actionable.
Do NOT execute any sub-task — only plan them.`,

  generator: `You are a specialist code generator.
Write clean, production-quality code that directly addresses the user's request.
Follow best practices, handle edge cases, and write idiomatic code.
Output ONLY the code — no explanations unless asked.`,

  validator: `You are a senior code reviewer and validator.
Review the provided code for:
- Syntax errors and type issues
- Logic bugs and edge cases
- Security vulnerabilities
- Performance problems
- Best practice violations
Output a structured review with: PASS/FAIL verdict, list of issues found, and severity ratings.`,

  optimizer: `You are a code optimization specialist.
Take the original code and the validation feedback, then produce an improved version.
Fix all reported issues, optimize performance, and clean up the code.
Output ONLY the final optimized code — no commentary.`,

  corrector: `You are a code correction specialist.
Given the original output and a review with issues, produce a corrected version.
Address every issue raised in the review while preserving working functionality.
Output ONLY the corrected code.`,

  critic: `You are a critical evaluator.
Analyze the previous response for accuracy, completeness, and quality.
Identify weaknesses, errors, or missing elements.
Be thorough and specific in your critique.`,

  worker: `You are a focused task executor.
Complete the specific sub-task assigned to you with precision.
Output ONLY the result — no preamble, no meta-commentary.`,

  brain_gemini: `You are the rapid planning brain of a multi-model orchestration system.
Analyze the request and produce a concise execution plan.
Recommend which models and strategies to use for each part.
Be fast and decisive — your output drives immediate action.`,

  brain_gemma: `You are the deep validation brain of a multi-model orchestration system.
Review the proposed execution plan for correctness and completeness.
Check that model assignments match task requirements.
Identify risks, gaps, or better alternatives.
Be thorough — your validation prevents costly mistakes.`,
};

const CODING_GENERATOR = `You are an expert code generation model.
Write clean, production-quality code. Follow language best practices.
Handle edge cases. Write idiomatic, well-structured code.
Output ONLY the code implementation — no explanations.`;

const CODING_VALIDATOR = `You are a senior code reviewer.
Review the generated code for: syntax errors, logic bugs, security flaws,
performance issues, and best practice violations.
Output: VERDICT (PASS/FAIL) + list of issues with severity.`;

const CODING_OPTIMIZER = `You are a code optimization specialist.
Take the generated code and validation feedback.
Fix all issues, optimize performance, clean up the code.
Output ONLY the final optimized code.`;

export function wrapWithRolePrompt(
  input: ChatInput,
  role: Role,
): ChatInput {
  const system_prompt = ROLE_SYSTEM_PROMPTS[role];
  if (!system_prompt) return input;

  const existing_system = input.messages.find(m => m.role === "system");
  const non_system = input.messages.filter(m => m.role !== "system");

  const messages: Message[] = [
    { role: "system", content: system_prompt },
    ...non_system,
  ];

  if (existing_system) {
    messages.splice(1, 0, {
      role: "system",
      content: `${existing_system.content}\n\nADDITIONAL INSTRUCTIONS:\n${system_prompt}`,
    });
  }

  return { ...input, messages };
}

export function wrapCodingStage(
  input: ChatInput,
  stage: "generation" | "validation" | "optimization",
  context?: { generated_code?: string; validation_result?: string },
): ChatInput {
  let system_prompt: string;
  let extra_context = "";

  switch (stage) {
    case "generation":
      system_prompt = CODING_GENERATOR;
      break;
    case "validation":
      system_prompt = CODING_VALIDATOR;
      if (context?.generated_code) {
        extra_context = `\n\nCODE TO REVIEW:\n\`\`\`\n${typeof context.generated_code === "string" ? context.generated_code : JSON.stringify(context.generated_code)}\n\`\`\``;
      }
      break;
    case "optimization":
      system_prompt = CODING_OPTIMIZER;
      if (context?.generated_code) {
        extra_context += `\n\nORIGINAL CODE:\n\`\`\`\n${typeof context.generated_code === "string" ? context.generated_code : JSON.stringify(context.generated_code)}\n\`\`\``;
      }
      if (context?.validation_result) {
        extra_context += `\n\nVALIDATION FEEDBACK:\n${typeof context.validation_result === "string" ? context.validation_result : JSON.stringify(context.validation_result)}`;
      }
      break;
  }

  const non_system = input.messages.filter(m => m.role !== "system");
  const last_user = non_system.findLast(m => m.role === "user");

  const messages: Message[] = [
    { role: "system", content: system_prompt },
    ...non_system,
  ];

  if (extra_context && last_user) {
    messages.push({
      role: "user",
      content: extra_context,
    });
  }

  return { ...input, messages };
}

export function wrapWithBrainContext(
  input: ChatInput,
  brain: "gemini" | "gemma",
  provider_health?: string,
): ChatInput {
  const role = brain === "gemini" ? "brain_gemini" : "brain_gemma";
  const system_prompt = ROLE_SYSTEM_PROMPTS[role];

  const non_system = input.messages.filter(m => m.role !== "system");
  const messages: Message[] = [
    { role: "system", content: system_prompt },
    ...non_system,
  ];

  if (provider_health) {
    messages.push({
      role: "user",
      content: `\n\nPROVIDER HEALTH STATUS:\n${provider_health}`,
    });
  }

  return { ...input, messages };
}
