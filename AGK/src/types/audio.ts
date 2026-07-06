export interface AudioInput {
  model: string;
  file: Buffer;
  filename: string;
  mime_type: string;
  language?: string;
  response_format?: "json" | "text" | "vtt" | "srt";
  temperature?: number;
}

export interface AudioOutput {
  text: string;
  segments?: AudioSegment[];
  duration?: number;
}

export interface AudioSegment {
  start: number;
  end: number;
  text: string;
  id: number;
}
