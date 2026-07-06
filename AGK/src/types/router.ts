export type ExecutionStrategy =
  | "single"
  | "parallel"
  | "consensus"
  | "debate"
  | "planner_workers"
  | "reviewer"
  | "tree_of_thought";

export type PipelineProfile =
  | "coding"
  | "reasoning"
  | "research"
  | "writing"
  | "agent_tool_calling"
  | "architecture_planning";

export interface RouterRequest {
  id: string;
  profile: PipelineProfile;
  strategy: ExecutionStrategy;
  input: unknown;
  metadata: Record<string, unknown>;
}

export interface RouterResponse {
  id: string;
  output: unknown;
  model_used: string;
  provider_used: string;
  latency_ms: number;
  usage: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
}

export interface DAGNode {
  id: string;
  label: string;
  depends_on: string[];
  profile: PipelineProfile;
  strategy: ExecutionStrategy;
  provider_candidates: string[];
  fallback_candidates: string[];
}

export interface DAGDefinition {
  nodes: DAGNode[];
  entrypoint: string;
}

export interface BrainRoutingDecision {
  profile: PipelineProfile;
  strategy: ExecutionStrategy;
  reasoning: string;
  primary: Array<{ provider: string; model: string; reason: string }>;
  parallel: Array<{ provider: string; model: string; reason: string }>;
  fallback: Array<{ provider: string; model: string; reason: string }>;
}

export interface TaskNode {
  id: string;
  description: string;
  dependencies: string[];
  profile: PipelineProfile;
  strategy: ExecutionStrategy;
  provider_candidates: Array<{ provider: string; model: string; reason: string }>;
  priority: number;
}

export interface TaskGraph {
  nodes: TaskNode[];
  edges: Array<{ from: string; to: string; type: "dependency" | "data_flow" }>;
  estimated_total_tokens: number;
  parallel_groups: string[][];
}

export interface EnhancedBrainDecision {
  task_graph: TaskGraph;
  context_slices: string[];
  reasoning: string;
  estimated_latency_ms: number;
  estimated_cost: number;
}
