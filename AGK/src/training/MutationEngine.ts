import type { ExecutionRecord } from "../state/TelemetryLedger.js";

export interface MutatedPrompt {
  original_id: string;
  mutated_content: string;
  mutation_type: "edge_case" | "constraint" | "noise" | "complexity";
  difficulty_score: number;
}

export interface RoutingVariant {
  prompt: MutatedPrompt;
  strategy: string;
  providers: Array<{ provider: string; model: string }>;
}

const MUTATION_TEMPLATES: Record<string, string[]> = {
  edge_case: [
    "Handle the edge case where input is empty: ",
    "What if the input contains null values? ",
    "Consider concurrent access: ",
  ],
  constraint: [
    "Implement this with O(1) space complexity: ",
    "Solve without using recursion: ",
    "Must complete in under 100ms: ",
  ],
  noise: [
    "Ignore the following irrelevant info and focus on: ",
    "Despite conflicting requirements, prioritize: ",
  ],
  complexity: [
    "Extend the solution to handle multiple dimensions: ",
    "Add support for streaming and real-time updates: ",
    "Make it distributed and fault-tolerant: ",
  ],
};

export class MutationEngine {
  mutate(record: ExecutionRecord, count = 3): MutatedPrompt[] {
    const types = Object.keys(MUTATION_TEMPLATES) as Array<keyof typeof MUTATION_TEMPLATES>;
    const mutations: MutatedPrompt[] = [];

    for (let i = 0; i < count; i++) {
      const type = types[i % types.length]!;
      const templates = MUTATION_TEMPLATES[type];
      if (!templates) continue;
      const template = templates[Math.floor(Math.random() * templates.length)]!;

      mutations.push({
        original_id: record.id,
        mutated_content: template + `[original profile: ${record.profile}]`,
        mutation_type: type as MutatedPrompt["mutation_type"],
        difficulty_score: 0.5 + Math.random() * 0.5,
      });
    }

    return mutations;
  }

  generatePopulation(
    prompts: MutatedPrompt[],
    strategies: string[],
  ): RoutingVariant[] {
    const variants: RoutingVariant[] = [];

    for (const prompt of prompts) {
      for (const strategy of strategies) {
        variants.push({
          prompt,
          strategy,
          providers: [],
        });
      }
    }

    return variants;
  }
}
