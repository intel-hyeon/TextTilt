export type PresetId = 'proposal' | 'speech' | 'report';

export type SeverityLevel = 'normal' | 'warning' | 'critical';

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

export interface ThresholdConfig {
  sectionSkewWarning: number;
  sectionSkewCritical: number;
  keywordRateWarning: number;
  keywordRateCritical: number;
  keywordClusterWarning: number;
  keywordClusterCritical: number;
  endingRunWarning: number;
  endingRunCritical: number;
  lengthCvWarning: number;
}

export interface PresetDefinition {
  id: PresetId;
  label: string;
  description: string;
  thresholds: ThresholdConfig;
}

export interface AnalyzeOptions {
  preset?: PresetId;
  /** 10 (관대) ~ 90 (엄격), 기본값 50 */
  sensitivity?: number;
}

export interface SentenceMetric {
  sentenceIndex: number;
  sectionIndex: number;
  text: string;
  charCount: number;
  charCountNoSpaces: number;
  wordCount: number;
  endingPattern: string;
  startOffset: number;
  endOffset: number;
}

export interface SectionMetric {
  index: number;
  label: string;
  text: string;
  charCount: number;
  charCountNoSpaces: number;
  wordCount: number;
  sentenceCount: number;
  shareRatio: number;
  avgRatio: number;
  status: SeverityLevel;
  startOffset: number;
  endOffset: number;
}

export interface KeywordMetric {
  term: string;
  surfaceForms: string[];
  count: number;
  rate: number;
  sectionCounts: number[];
  dominantSectionIndex: number;
  maxSectionShare: number;
  repetitionStatus: SeverityLevel;
  clusterStatus: SeverityLevel;
  status: SeverityLevel;
}

export interface EndingRun {
  pattern: string;
  sectionIndex: number;
  sentenceIndices: number[];
  length: number;
  status: SeverityLevel;
}

export interface MonotonyMetrics {
  score: number;
  status: SeverityLevel;
  sentenceCount: number;
  meanSentenceChars: number;
  stdDevSentenceChars: number;
  lengthCv: number;
  lowVarianceWarning: boolean;
  endingRuns: EndingRun[];
  flaggedSentenceIndices: number[];
}

export interface RepetitionMetrics {
  score: number;
  status: SeverityLevel;
  totalContentTokens: number;
  uniqueContentTokens: number;
  ttr: number;
  mattr: number;
  flaggedKeywordCount: number;
  clusteredKeywordCount: number;
  keywords: KeywordMetric[];
}

export interface LengthSkewMetrics {
  score: number;
  status: SeverityLevel;
  sectionCount: number;
  meanSectionChars: number;
  maxAvgRatio: number;
  dominantSectionIndex: number;
  flaggedSectionCount: number;
  sections: SectionMetric[];
}

export interface AnalysisSummary {
  overallTiltScore: number;
  grade: '균형' | '주의' | '편중 경고';
  status: SeverityLevel;
  totalChars: number;
  totalCharsNoSpaces: number;
  totalWords: number;
  totalSentences: number;
  totalSections: number;
  warningCount: number;
  criticalCount: number;
}

export interface AnalysisResult {
  preset: PresetId;
  sensitivity: number;
  thresholds: ThresholdConfig;
  summary: AnalysisSummary;
  lengthSkew: LengthSkewMetrics;
  repetition: RepetitionMetrics;
  monotony: MonotonyMetrics;
  sentences: SentenceMetric[];
}
