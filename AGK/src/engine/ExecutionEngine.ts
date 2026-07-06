import type { DAGDefinition, RouterResponse, RouterRequest, BrainRoutingDecision } from "../types/index.js";
import type { ChatInput } from "../types/index.js";
import { globalRouter } from "../router/index.js";
import { globalConsensus } from "../consensus/ConsensusEngine.js";
import { globalConfidence } from "../confidence/index.js";
import { globalCodingPipeline } from "./CodingPipeline.js";
import { globalBrainRouter } from "../router/BrainRouter.js";
import { globalBus } from "../events/index.js";
import { wrapWithRolePrompt, wrapWithBrainContext } from "./RolePrompts.js";

function extractContent(output: unknown): string {
  if (output && typeof output === "object" && "message" in output) {
    return String((output as { message: { content?: string } }).message.content ?? "");
  }
  return String(output);
}

function brainToTiers(decision: BrainRoutingDecision): Array<Array<{ provider: string; model: string }>> {
  const primary = decision.primary.map(c => ({ provider: c.provider, model: c.model }));
  const parallel = decision.parallel.map(c => ({ provider: c.provider, model: c.model }));
  const fallback = decision.fallback.map(c => ({ provider: c.provider, model: c.model }));

  const tiers = [primary, parallel, fallback].filter(t => t.length > 0);
  return tiers.length > 0 ? tiers : [[{ provider: "gemini", model: "gemini-3.1-flash-lite" }]];
}

export class ExecutionEngine {
  async execute(request: RouterRequest): Promise<RouterResponse> {
    globalBus.emit("engine:execute", { id: request.id, strategy: request.strategy });

    const decision = await globalBrainRouter.route(request);

    console.log(`[Engine] Brain decision: profile=${decision.profile} strategy=${decision.strategy}`);
    console.log(`[Engine] Primary: ${decision.primary.map(c => `${c.provider}/${c.model}`).join(", ") || "(none)"}`);
    console.log(`[Engine] Parallel: ${decision.parallel.map(c => `${c.provider}/${c.model}`).join(", ") || "(none)"}`);
    console.log(`[Engine] Fallback: ${decision.fallback.map(c => `${c.provider}/${c.model}`).join(", ") || "(none)"}`);

    globalBus.emit("engine:brain_decision", {
      id: request.id,
      profile: decision.profile,
      strategy: decision.strategy,
      reasoning: decision.reasoning,
      primary: decision.primary.map(c => `${c.provider}/${c.model}`),
    });

    const routed: RouterRequest = {
      ...request,
      profile: decision.profile,
      strategy: decision.strategy,
      metadata: {
        ...request.metadata,
        brain_reasoning: decision.reasoning,
        brain_primary: decision.primary,
        brain_parallel: decision.parallel,
        brain_fallback: decision.fallback,
      },
    };

    if (decision.profile === "coding" && decision.strategy !== "single") {
      return globalCodingPipeline.execute(routed);
    }

    switch (decision.strategy) {
      case "single":
        return this.executeSingle(routed, decision);
      case "parallel":
        return this.executeParallel(routed, decision);
      case "consensus":
        return this.executeConsensus(routed, decision);
      case "debate":
        return this.executeDebate(routed, decision);
      case "planner_workers":
        return this.executePlannerWorkers(routed, decision);
      case "reviewer":
        return this.executeReviewer(routed, decision);
      case "tree_of_thought":
        return this.executeTreeOfThought(routed, decision);
      default:
        return this.executeSingle(routed, decision);
    }
  }

  async executeDAG(dag: DAGDefinition): Promise<RouterResponse[]> {
    return globalRouter.routeDAG(dag);
  }

  private async executeSingle(
    request: RouterRequest,
    decision: BrainRoutingDecision,
  ): Promise<RouterResponse> {
    const tiers = brainToTiers(decision);
    return globalRouter.routeWithTiers(request, tiers);
  }

  private async executeParallel(
    request: RouterRequest,
    decision: BrainRoutingDecision,
  ): Promise<RouterResponse> {
    const base_input = request.input as ChatInput;
    const primary = decision.primary.map(c => ({ provider: c.provider, model: c.model }));
    const parallel = decision.parallel.map(c => ({ provider: c.provider, model: c.model }));
    const all_candidates = [...primary, ...parallel];

    if (all_candidates.length < 2) {
      return globalRouter.routeWithTiers(request, [all_candidates]);
    }

    const requests = all_candidates.map((c, i) => ({
      ...request,
      id: `${request.id}_p${i}`,
      input: wrapWithRolePrompt(base_input, "generator"),
      metadata: { ...request.metadata, brain_candidate: c },
    }));

    const results = await Promise.all(
      requests.map((r, i) => globalRouter.routeWithTiers(r, [[all_candidates[i]!]])),
    );
    const best = results.sort((a, b) => a.latency_ms - b.latency_ms)[0];
    if (!best) throw new Error("Parallel execution produced no results");
    return best;
  }

  private async executeConsensus(
    request: RouterRequest,
    decision: BrainRoutingDecision,
  ): Promise<RouterResponse> {
    const base_input = request.input as ChatInput;
    const primary = decision.primary.map(c => ({ provider: c.provider, model: c.model }));
    const parallel = decision.parallel.map(c => ({ provider: c.provider, model: c.model }));
    const all_candidates = [...primary, ...parallel];

    const brains = all_candidates.length >= 2
      ? all_candidates.slice(0, 2)
      : [primary[0]!, primary[0]!];

    // Each brain gets a different perspective prompt
    const brain_roles: Array<"gemini" | "gemma"> = ["gemini", "gemma"];

    const requests = brains.map((c, i) => ({
      ...request,
      id: `${request.id}_brain${i}`,
      input: wrapWithBrainContext(base_input, brain_roles[i]!),
      metadata: { ...request.metadata, brain_candidate: c, brain_role: brain_roles[i] },
    }));

    const results = await Promise.all(
      requests.map((r, i) => globalRouter.routeWithTiers(r, [[brains[i]!]])),
    );
    return globalConsensus.merge(results, request);
  }

  private async executeDebate(
    request: RouterRequest,
    decision: BrainRoutingDecision,
  ): Promise<RouterResponse> {
    const base_input = request.input as ChatInput;
    const tiers = brainToTiers(decision);
    const rounds = 2;

    // Round 0: initial generation
    const gen_input = wrapWithRolePrompt(base_input, "generator");
    let current = await globalRouter.routeWithTiers({
      ...request,
      input: gen_input,
    }, tiers);

    for (let i = 0; i < rounds; i++) {
      // Critic reviews the previous output
      const critique_input = wrapWithRolePrompt(base_input, "critic");
      const critique_with_context: ChatInput = {
        ...critique_input,
        messages: [
          ...critique_input.messages,
          {
            role: "user",
            content: `\n\nPREVIOUS RESPONSE TO CRITIQUE:\n${extractContent(current.output)}`,
          },
        ],
      };

      current = await globalRouter.routeWithTiers({
        ...request,
        id: `${request.id}_critique${i}`,
        input: critique_with_context,
        metadata: { ...request.metadata, previous_output: current.output, debate_round: i },
      }, tiers);
    }

    return current;
  }

  private async executePlannerWorkers(
    request: RouterRequest,
    decision: BrainRoutingDecision,
  ): Promise<RouterResponse> {
    const base_input = request.input as ChatInput;
    const tiers = brainToTiers(decision);

    // Planner gets the planning role prompt
    const planner_input = wrapWithRolePrompt(base_input, "planner");
    const plan = await globalRouter.routeWithTiers({
      ...request,
      id: `${request.id}_planner`,
      input: planner_input,
      metadata: { ...request.metadata, role: "planner" },
    }, tiers);

    const plan_text = extractContent(plan.output);
    const sub_tasks = plan_text.split("\n").filter(l => l.trim().length > 0);

    // Each worker gets the worker role prompt + its specific sub-task
    const worker_results = await Promise.all(
      sub_tasks.map((task, i) => {
        const worker_input: ChatInput = {
          ...base_input,
          messages: [
            {
              role: "system" as const,
              content: `You are a focused task executor. Complete this specific sub-task with precision. Output ONLY the result.`,
            },
            ...base_input.messages.filter(m => m.role !== "system"),
            {
              role: "user" as const,
              content: `SUB-TASK ${i + 1}/${sub_tasks.length}: ${task}`,
            },
          ],
        };

        return globalRouter.routeWithTiers({
          ...request,
          id: `${request.id}_worker${i}`,
          input: worker_input,
          metadata: { ...request.metadata, role: "worker", task_index: i, sub_task: task },
        }, tiers);
      }),
    );

    const final_content = worker_results.map(r => extractContent(r.output)).join("\n");
    return {
      ...plan,
      output: {
        index: 0,
        message: { role: "assistant", content: final_content },
        finish_reason: "stop",
      },
      usage: worker_results.reduce(
        (acc, r) => ({
          prompt_tokens: acc.prompt_tokens + r.usage.prompt_tokens,
          completion_tokens: acc.completion_tokens + r.usage.completion_tokens,
          total_tokens: acc.total_tokens + r.usage.total_tokens,
        }),
        { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
      ),
    };
  }

  private async executeReviewer(
    request: RouterRequest,
    decision: BrainRoutingDecision,
  ): Promise<RouterResponse> {
    const base_input = request.input as ChatInput;
    const tiers = brainToTiers(decision);

    // Step 1: Generate with generator role
    const gen_input = wrapWithRolePrompt(base_input, "generator");
    const generated = await globalRouter.routeWithTiers({
      ...request,
      id: `${request.id}_generate`,
      input: gen_input,
      metadata: { ...request.metadata, role: "generator" },
    }, tiers);

    const gen_content = extractContent(generated.output);

    // Step 2: Review with validator role
    const review_input: ChatInput = {
      ...wrapWithRolePrompt(base_input, "validator"),
      messages: [
        ...wrapWithRolePrompt(base_input, "validator").messages,
        {
          role: "user",
          content: `\n\nCODE TO REVIEW:\n\`\`\`\n${gen_content}\n\`\`\``,
        },
      ],
    };

    const review = await globalRouter.routeWithTiers({
      ...request,
      id: `${request.id}_review`,
      input: review_input,
      metadata: { ...request.metadata, role: "reviewer" },
    }, tiers);

    const review_content = extractContent(review.output);

    // Step 3: Correct with corrector role
    const correction_input: ChatInput = {
      ...wrapWithRolePrompt(base_input, "corrector"),
      messages: [
        ...wrapWithRolePrompt(base_input, "corrector").messages,
        {
          role: "user",
          content: `\n\nORIGINAL CODE:\n\`\`\`\n${gen_content}\n\`\`\`\n\nREVIEW WITH ISSUES:\n${review_content}`,
        },
      ],
    };

    const correction = await globalRouter.routeWithTiers({
      ...request,
      id: `${request.id}_correct`,
      input: correction_input,
      metadata: { ...request.metadata, role: "corrector" },
    }, tiers);

    return correction;
  }

  private async executeTreeOfThought(
    request: RouterRequest,
    decision: BrainRoutingDecision,
  ): Promise<RouterResponse> {
    const base_input = request.input as ChatInput;
    const tiers = brainToTiers(decision);

    // Each branch gets a different reasoning perspective
    const perspectives = [
      "Approach this from a first-principles perspective. Break down the problem fundamentals.",
      "Approach this from a practical engineering perspective. Focus on implementation details.",
      "Approach this from a creative/alternative perspective. Consider unconventional solutions.",
    ];

    const branch_requests = perspectives.map((perspective, i) => {
      const branch_input: ChatInput = {
        ...base_input,
        messages: [
          {
            role: "system" as const,
            content: `You are a deep reasoning model. ${perspective}`,
          },
          ...base_input.messages.filter(m => m.role !== "system"),
        ],
      };

      return {
        ...request,
        id: `${request.id}_tot${i}`,
        input: branch_input,
        metadata: { ...request.metadata, branch: i, perspective },
      };
    });

    const branch_results = await Promise.all(
      branch_requests.map(r => globalRouter.routeWithTiers(r, tiers)),
    );

    const selected = globalConsensus.merge(branch_results, request);
    const sel_content = extractContent(selected.output);

    const score_input = {
      code: sel_content,
      ast_valid: true,
      build_success: true,
      lint_passed: true,
      validator_agreement: selected.usage.completion_tokens > 0 ? 70 : 50,
    };
    globalConfidence.evaluate(score_input);

    return {
      ...selected,
      latency_ms: Math.max(...branch_results.map(r => r.latency_ms)),
    };
  }
}

export const globalEngine = new ExecutionEngine();
