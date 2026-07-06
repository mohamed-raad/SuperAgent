import type { ExecutionStrategy, PipelineProfile } from "../types/index.js";

export interface WeightedCandidate {
  provider: string;
  model: string;
  weight: number;
}

export interface ProfileDefinition {
  name: PipelineProfile;
  primary: WeightedCandidate[];
  parallel: WeightedCandidate[];
  fallback: WeightedCandidate[];
  default_strategy: ExecutionStrategy;
  confidence_threshold: number;
}

const defaults: Record<PipelineProfile, ProfileDefinition> = {
  coding: {
    name: "coding",
    primary: [],
    parallel: [],
    fallback: [],
    default_strategy: "consensus",
    confidence_threshold: 80,
  },
  reasoning: {
    name: "reasoning",
    primary: [],
    parallel: [],
    fallback: [],
    default_strategy: "single",
    confidence_threshold: 70,
  },
  research: {
    name: "research",
    primary: [],
    parallel: [],
    fallback: [],
    default_strategy: "parallel",
    confidence_threshold: 60,
  },
  writing: {
    name: "writing",
    primary: [],
    parallel: [],
    fallback: [],
    default_strategy: "single",
    confidence_threshold: 70,
  },
  agent_tool_calling: {
    name: "agent_tool_calling",
    primary: [],
    parallel: [],
    fallback: [],
    default_strategy: "planner_workers",
    confidence_threshold: 85,
  },
  architecture_planning: {
    name: "architecture_planning",
    primary: [],
    parallel: [],
    fallback: [],
    default_strategy: "consensus",
    confidence_threshold: 80,
  },
};

export class PipelineProfiles {
  private profiles = new Map<PipelineProfile, ProfileDefinition>();

  constructor() {
    for (const [key, def] of Object.entries(defaults)) {
      this.profiles.set(key as PipelineProfile, { ...def });
    }
  }

  get(profile: PipelineProfile): ProfileDefinition {
    const existing = this.profiles.get(profile);
    if (!existing) throw new Error(`Unknown profile: ${profile}`);
    return { ...existing };
  }

  configure(profile: PipelineProfile, def: Partial<ProfileDefinition>): void {
    const existing = this.profiles.get(profile);
    if (!existing) throw new Error(`Unknown profile: ${profile}`);
    Object.assign(existing, def);
    this.profiles.set(profile, existing);
  }

  getAll(): ProfileDefinition[] {
    return Array.from(this.profiles.values());
  }

  setCandidate(
    profile: PipelineProfile,
    tier: "primary" | "parallel" | "fallback",
    provider: string,
    model: string,
    weight = 1,
  ): void {
    const existing = this.profiles.get(profile);
    if (!existing) return;
    existing[tier].push({ provider, model, weight });
  }
}

export const globalProfiles = new PipelineProfiles();
