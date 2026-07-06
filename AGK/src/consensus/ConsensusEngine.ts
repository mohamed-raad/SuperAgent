import type { ChatChoice } from "../types/index.js";
import type { RouterResponse, RouterRequest } from "../types/index.js";
import { globalBus } from "../events/index.js";

export interface ConsensusMerge {
  merged_content: ChatChoice;
  confidence_score: number;
  sources: string[];
}

function extractContent(output: unknown): string {
  if (output && typeof output === "object" && "message" in output) {
    return String((output as { message: { content?: string } }).message.content ?? "");
  }
  return String(output);
}

function similarity(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length === 0 || b.length === 0) return 0;
  const a_words = new Set(a.toLowerCase().split(/\s+/));
  const b_words = new Set(b.toLowerCase().split(/\s+/));
  let intersection = 0;
  for (const w of a_words) {
    if (b_words.has(w)) intersection++;
  }
  const union = a_words.size + b_words.size - intersection;
  return union > 0 ? intersection / union : 0;
}

export class ConsensusEngine {
  merge(responses: RouterResponse[], request: RouterRequest): RouterResponse {
    globalBus.emit("consensus:merge", { request_id: request.id, response_count: responses.length });

    if (responses.length === 0) throw new Error("No responses to merge");
    if (responses.length === 1) return responses[0]!;

    const texts = responses.map(r => extractContent(r.output));
    const merged = this.smartMerge(texts, responses);

    return {
      id: request.id,
      output: merged.merged_content,
      model_used: responses.map(r => r.model_used).join("+"),
      provider_used: responses.map(r => r.provider_used).join("+"),
      latency_ms: Math.max(...responses.map(r => r.latency_ms)),
      usage: {
        prompt_tokens: responses.reduce((a, r) => a + r.usage.prompt_tokens, 0),
        completion_tokens: Math.max(...responses.map(r => r.usage.completion_tokens)),
        total_tokens: responses.reduce((a, r) => a + r.usage.total_tokens, 0),
      },
    };
  }

  private smartMerge(
    texts: string[],
    responses: RouterResponse[],
  ): ConsensusMerge {
    if (texts.length === 2) {
      return this.mergeTwo(texts[0]!, texts[1]!, responses);
    }
    return this.mergeMultiple(texts, responses);
  }

  private mergeTwo(
    a: string,
    b: string,
    responses: RouterResponse[],
  ): ConsensusMerge {
    const sim = similarity(a, b);

    // High similarity — responses agree, pick the more detailed one
    if (sim > 0.7) {
      const primary = a.length >= b.length ? a : b;
      const primary_idx = a.length >= b.length ? 0 : 1;
      return {
        merged_content: {
          index: 0,
          message: { role: "assistant", content: primary },
          finish_reason: "stop",
        },
        confidence_score: Math.round(sim * 100),
        sources: [`${responses[primary_idx]!.provider_used}/${responses[primary_idx]!.model_used}`],
      };
    }

    // Medium similarity — merge unique segments from both
    if (sim > 0.3) {
      const segments_a = this.splitIntoSegments(a);
      const segments_b = this.splitIntoSegments(b);
      const merged_segments: string[] = [];
      const seen = new Set<string>();

      for (const seg of segments_a) {
        const key = seg.toLowerCase().trim();
        if (!seen.has(key)) {
          merged_segments.push(seg);
          seen.add(key);
        }
      }
      for (const seg of segments_b) {
        const key = seg.toLowerCase().trim();
        if (!seen.has(key)) {
          merged_segments.push(seg);
          seen.add(key);
        }
      }

      return {
        merged_content: {
          index: 0,
          message: { role: "assistant", content: merged_segments.join("\n\n") },
          finish_reason: "stop",
        },
        confidence_score: Math.round((1 - sim) * 60 + 40),
        sources: responses.map(r => `${r.provider_used}/${r.model_used}`),
      };
    }

    // Low similarity — completely different approaches, concatenate both
    return {
      merged_content: {
        index: 0,
        message: {
          role: "assistant",
          content: `## Approach 1\n\n${a}\n\n## Approach 2\n\n${b}`,
        },
        finish_reason: "stop",
      },
      confidence_score: 50,
      sources: responses.map(r => `${r.provider_used}/${r.model_used}`),
    };
  }

  private mergeMultiple(
    texts: string[],
    responses: RouterResponse[],
  ): ConsensusMerge {
    const segments_per_text = texts.map(t => this.splitIntoSegments(t));
    const max_length = Math.max(...segments_per_text.map(s => s.length));
    const merged_segments: string[] = [];
    let agreements = 0;

    for (let i = 0; i < max_length; i++) {
      const segment_votes = segments_per_text
        .map(s => s[i])
        .filter((s): s is string => Boolean(s));

      if (segment_votes.length === 0) continue;

      // Group by similarity
      const groups: string[][] = [];
      const used = new Set<number>();

      for (let j = 0; j < segment_votes.length; j++) {
        if (used.has(j)) continue;
        const group = [segment_votes[j]!];
        used.add(j);
        for (let k = j + 1; k < segment_votes.length; k++) {
          if (used.has(k)) continue;
          if (similarity(segment_votes[j]!, segment_votes[k]!) > 0.5) {
            group.push(segment_votes[k]!);
            used.add(k);
          }
        }
        groups.push(group);
      }

      // Pick the largest group (majority agreement)
      groups.sort((a, b) => b.length - a.length);
      const best_group = groups[0]!;
      merged_segments.push(best_group[0]!);

      if (best_group.length > 1) {
        agreements++;
      }
    }

    const confidence = max_length > 0
      ? Math.round((agreements / max_length) * 100)
      : 50;

    return {
      merged_content: {
        index: 0,
        message: { role: "assistant", content: merged_segments.join("\n\n") },
        finish_reason: "stop",
      },
      confidence_score: confidence,
      sources: responses.map(r => `${r.provider_used}/${r.model_used}`),
    };
  }

  private splitIntoSegments(output: string): string[] {
    return output.split(/\n\n+/).filter(s => s.trim().length > 0);
  }
}

export const globalConsensus = new ConsensusEngine();
