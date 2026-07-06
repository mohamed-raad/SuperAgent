export interface EmbeddingInput {
  model: string;
  input: string | string[];
  encoding_format?: "float" | "base64";
}

export interface EmbeddingOutput {
  object: "list";
  data: EmbeddingData[];
  model: string;
  usage: EmbeddingUsage;
}

export interface EmbeddingData {
  object: "embedding";
  index: number;
  embedding: number[];
}

export interface EmbeddingUsage {
  prompt_tokens: number;
  total_tokens: number;
}
