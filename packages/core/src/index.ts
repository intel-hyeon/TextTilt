import type { BasicTextStats } from './types.js';

export * from './types.js';
export { SAMPLE_DOCUMENTS } from './samples.js';
export {
  PRESET_DEFINITIONS,
  PRESET_LIST,
  clampSensitivity,
  resolveThresholds
} from './presets.js';
export {
  extractContentTokens,
  extractEndingPattern,
  normalizeKoreanToken,
  normalizeNewlines,
  splitSections,
  splitSentences
} from './tokenizer.js';
export { analyzeText } from './analyzer.js';
export {
  buildDeterministicFindings,
  type DeterministicFinding,
  type MetricCategoryId
} from './diagnosis.js';
export {
  createAgentSkillReport,
  createDeterministicSnapshotReport,
  hydrateDiagnosisReport,
  toPortableReport,
  validateDiagnosisReportJson,
  type DiagnosisReport,
  type DiagnosisReportSummary,
  type LocalDocumentDetail,
  type LocalDocumentMeta,
  type PortableDiagnosisReport,
  type ReportValidationResult,
  type SkillFinding,
  type SkillTargetType
} from './reports.js';

/**
 * 1단계 기본 분량 미리보기 계산 (결정론적)
 */
export function getBasicTextStats(text: string): BasicTextStats {
  const normalized = text.replace(/\r\n/g, '\n');
  const trimmed = normalized.trim();
  if (!trimmed) {
    return {
      charCount: 0,
      charCountNoSpaces: 0,
      wordCount: 0,
      paragraphCount: 0
    };
  }

  const charCount = normalized.length;
  const charCountNoSpaces = normalized.replace(/\s/g, '').length;
  const wordCount = trimmed.split(/\s+/).filter(Boolean).length;
  const paragraphCount = trimmed
    .split(/\n\s*\n+/)
    .map((p) => p.trim())
    .filter(Boolean).length;

  return {
    charCount,
    charCountNoSpaces,
    wordCount,
    paragraphCount
  };
}
