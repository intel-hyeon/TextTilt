export type PresetId = 'proposal' | 'speech' | 'report';

export interface SampleDocument {
  id: string;
  title: string;
  preset: PresetId;
  categoryLabel: string;
  description: string;
  content: string;
}

export interface BasicTextStats {
  charCount: number;
  charCountNoSpaces: number;
  wordCount: number;
  paragraphCount: number;
}

export interface HealthResponse {
  status: 'ok';
  service: string;
  version: string;
  timestamp: string;
  port: number;
  lanUrls: string[];
}
