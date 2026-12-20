import { analyzeText } from './analyzer.js';
import { buildDeterministicFindings } from './diagnosis.js';
import type { AnalysisResult, PresetId, SeverityLevel } from './types.js';

export type SkillTargetType =
  | 'length_skew'
  | 'keyword_repetition'
  | 'keyword_cluster'
  | 'sentence_monotony';

export interface SkillFinding {
  sectionIndex?: number;
  keywordTerm?: string;
  targetType: SkillTargetType;
  metricLabel: string;
  severity: SeverityLevel;
  metricEvidence: string;
  revisionGuide: string;
}

/**
 * JSON 파일 추출·보관용 경량 리포트 스키마
 * 결정론적 엔진으로 언제나 동일하게 재계산되는 analysis 지표를 제외하고
 * 원문(sourceText), 분석 기준(preset/sensitivity), 리포트 내용만 압축 저장합니다.
 */
export interface PortableDiagnosisReport {
  reportId: string;
  title: string;
  sourceDocumentId: string;
  sourceType: 'agent_skill' | 'deterministic_snapshot';
  createdAt: string;
  preset: PresetId;
  sensitivity: number;
  sourceText: string;
  overallDiagnosis: string;
  findings: SkillFinding[];
  preserveConstraint: {
    rewriteEntireDocument: false;
    note: string;
  };
}

export interface DiagnosisReport extends PortableDiagnosisReport {
  analysis: AnalysisResult;
}

export function toPortableReport(
  report: PortableDiagnosisReport | DiagnosisReport
): PortableDiagnosisReport {
  return {
    reportId: report.reportId,
    title: report.title,
    sourceDocumentId: report.sourceDocumentId,
    sourceType: report.sourceType,
    createdAt: report.createdAt,
    preset: report.preset,
    sensitivity: report.sensitivity,
    sourceText: report.sourceText,
    overallDiagnosis: report.overallDiagnosis,
    findings: report.findings,
    preserveConstraint: {
      rewriteEntireDocument: false,
      note: report.preserveConstraint?.note || '원문 전체 대필 금지 준수'
    }
  };
}

export function hydrateDiagnosisReport(
  portable: PortableDiagnosisReport
): DiagnosisReport {
  const clean = toPortableReport(portable);
  const analysis = analyzeText(clean.sourceText, {
    preset: clean.preset,
    sensitivity: clean.sensitivity
  });
  return {
    ...clean,
    analysis
  };
}

export interface DiagnosisReportSummary {
  reportId: string;
  title: string;
  sourceDocumentId: string;
  sourceType: 'agent_skill' | 'deterministic_snapshot';
  createdAt: string;
  preset: PresetId;
  overallTiltScore: number;
  grade: AnalysisResult['summary']['grade'];
  status: SeverityLevel;
  findingCount: number;
}

export interface LocalDocumentMeta {
  id: string;
  filename: string;
  title: string;
  sizeBytes: number;
  updatedAt: string;
  preview: string;
}

export interface LocalDocumentDetail extends LocalDocumentMeta {
  content: string;
}

export function createDeterministicSnapshotReport(params: {
  reportId: string;
  title: string;
  sourceDocumentId: string;
  sourceText: string;
  analysis: AnalysisResult;
  createdAt?: string;
}): DiagnosisReport {
  const deterministicFindings = buildDeterministicFindings(params.analysis);
  const findings: SkillFinding[] = deterministicFindings.map((item) => {
    let targetType: SkillTargetType = 'length_skew';
    if (item.metricCategory === 'sentence_monotony') {
      targetType = 'sentence_monotony';
    } else if (item.metricCategory === 'repetition_diversity') {
      targetType = item.evidence.includes('집중')
        ? 'keyword_cluster'
        : 'keyword_repetition';
    }
    return {
      sectionIndex: item.sectionIndex,
      keywordTerm: item.keywordTerm,
      targetType,
      metricLabel: item.metricLabel,
      severity: item.severity,
      metricEvidence: item.evidence,
      revisionGuide: item.revisionGuide
    };
  });

  const overallDiagnosis =
    findings.length === 0
      ? `전체 기울기 점수 ${params.analysis.summary.overallTiltScore.toFixed(1)}점(${params.analysis.summary.grade})으로 현재 임계치 기준에서 구조적 균형이 양호합니다.`
      : `전체 기울기 점수 ${params.analysis.summary.overallTiltScore.toFixed(1)}점(${params.analysis.summary.grade})이며, 심각 ${params.analysis.summary.criticalCount}건·주의 ${params.analysis.summary.warningCount}건의 편향이 탐지되었습니다. 최우선 개선 대상은 "${deterministicFindings[0].title}"입니다.`;

  return {
    reportId: params.reportId,
    title: params.title,
    sourceDocumentId: params.sourceDocumentId,
    sourceType: 'deterministic_snapshot',
    createdAt: params.createdAt ?? new Date().toISOString(),
    preset: params.analysis.preset,
    sensitivity: params.analysis.sensitivity,
    sourceText: params.sourceText,
    analysis: params.analysis,
    overallDiagnosis,
    findings,
    preserveConstraint: {
      rewriteEntireDocument: false,
      note: '원문을 자동 대필하지 않고 결정론적 기울기 지표 기반 수정 방향만 제시합니다.'
    }
  };
}

/**
 * texttilt-diagnose Agent Skill 표준 스키마에 맞춰 임계치 초과 항목 중심의
 * 구조 개선 진단 리포트를 생성합니다 (원문 전체 대필 금지 준수).
 */
export function createAgentSkillReport(params: {
  reportId: string;
  title: string;
  sourceDocumentId: string;
  sourceText: string;
  analysis: AnalysisResult;
  customOverallDiagnosis?: string;
  customFindings?: SkillFinding[];
  preserveNote?: string;
  createdAt?: string;
}): DiagnosisReport {
  const { analysis } = params;
  const generatedFindings: SkillFinding[] = [];

  for (const section of analysis.lengthSkew.sections) {
    if (section.status === 'normal') continue;
    const suggestedSplits = section.avgRatio >= 2.2 ? 3 : 2;
    generatedFindings.push({
      sectionIndex: section.index,
      targetType: 'length_skew',
      metricLabel: '구간 분량 편중',
      severity: section.status,
      metricEvidence: `구간 ${section.index + 1}이(가) 전체의 ${(section.shareRatio * 100).toFixed(1)}%(${section.charCountNoSpaces}자)로 평균 대비 ${section.avgRatio.toFixed(2)}배입니다.`,
      revisionGuide: `구간 ${section.index + 1}을(를) 주제·기능 단위로 ${suggestedSplits}개 하위 문단으로 분할하고, 세부 부연은 별도 요약 항목으로 분리해 앞뒤 구간과 분량 균형을 맞추세요.`
    });
  }

  for (const kw of analysis.repetition.keywords) {
    if (kw.status === 'normal') continue;
    const isCluster = kw.clusterStatus !== 'normal';
    const formsText = kw.surfaceForms.slice(0, 4).join(', ');
    generatedFindings.push({
      sectionIndex: kw.dominantSectionIndex,
      keywordTerm: kw.term,
      targetType: isCluster ? 'keyword_cluster' : 'keyword_repetition',
      metricLabel: '반복 · 어휘 다양성',
      severity: kw.status,
      metricEvidence: isCluster
        ? `"${kw.term}" ${kw.count}회 출현(${(kw.rate * 100).toFixed(1)}%), 이 중 ${(kw.maxSectionShare * 100).toFixed(0)}%가 구간 ${kw.dominantSectionIndex + 1}에 집중 (${formsText})`
        : `"${kw.term}" ${kw.count}회 반복 출현(전체 내용어 중 ${(kw.rate * 100).toFixed(1)}%, ${formsText})`,
      revisionGuide: `구간 ${kw.dominantSectionIndex + 1} 중심으로 중복된 "${kw.term}" 표현을 첫 정의 1회로 압축하고, 이후 문장에서는 구체적 행위·모듈명·지시어로 분산해 어휘 다양성(현재 MATTR ${(analysis.repetition.mattr * 100).toFixed(1)}%)을 높이세요.`
    });
  }

  for (const run of analysis.monotony.endingRuns) {
    generatedFindings.push({
      sectionIndex: run.sectionIndex,
      targetType: 'sentence_monotony',
      metricLabel: '문장 패턴 단조로움',
      severity: run.status,
      metricEvidence: `구간 ${run.sectionIndex + 1}에서 "${run.pattern}" 종결 패턴이 ${run.length}문장 연속 반복되었습니다.`,
      revisionGuide: `구간 ${run.sectionIndex + 1}의 연속 문장 중 1~2곳을 명사형 정리·전환 문장·복문 결합으로 변주해 단조로운 종결 리듬을 끊어 주세요.`
    });
  }

  if (analysis.monotony.lowVarianceWarning) {
    generatedFindings.push({
      targetType: 'sentence_monotony',
      metricLabel: '문장 패턴 단조로움',
      severity: 'warning',
      metricEvidence: `문장 길이 변동계수(CV)가 ${(analysis.monotony.lengthCv * 100).toFixed(1)}%로 기준치(${(analysis.thresholds.lengthCvWarning * 100).toFixed(1)}%) 이하입니다.`,
      revisionGuide:
        '핵심 주장 문장은 20자 안팎으로 짧게 끊고, 근거 문장은 연결해 문장 호흡의 강약을 만들어 보세요.'
    });
  }

  const severityRank = { critical: 0, warning: 1, normal: 2 };
  generatedFindings.sort(
    (a, b) => severityRank[a.severity] - severityRank[b.severity]
  );

  const findings =
    params.customFindings && params.customFindings.length > 0
      ? params.customFindings
      : generatedFindings;

  const topReasons: string[] = [];
  if (analysis.lengthSkew.flaggedSectionCount > 0) {
    topReasons.push(
      `구간 ${analysis.lengthSkew.dominantSectionIndex + 1} 분량 편중(${analysis.lengthSkew.maxAvgRatio.toFixed(2)}배)`
    );
  }
  const flaggedTerms = analysis.repetition.keywords
    .filter((k) => k.status !== 'normal')
    .slice(0, 2)
    .map((k) => `"${k.term}"`);
  if (flaggedTerms.length > 0) {
    topReasons.push(`${flaggedTerms.join('·')} 키워드 반복/쏠림`);
  }
  if (analysis.monotony.endingRuns.length > 0) {
    const firstRun = analysis.monotony.endingRuns[0];
    topReasons.push(
      `구간 ${firstRun.sectionIndex + 1} "${firstRun.pattern}" ${firstRun.length}문장 연속`
    );
  }

  const autoOverallDiagnosis =
    topReasons.length === 0
      ? `전체 기울기 점수 ${analysis.summary.overallTiltScore.toFixed(1)}점(${analysis.summary.grade})으로, 현재 프리셋 기준에서 구조적 불균형이나 과도한 반복이 탐지되지 않았습니다.`
      : `전체 기울기 점수 ${analysis.summary.overallTiltScore.toFixed(1)}점(${analysis.summary.grade})입니다. 주요 편향 원인은 ${topReasons.join(', ')}이며, 원문 의도를 유지한 채 아래 ${findings.length}건의 구조 수정 가이드 순서대로 다듬는 것을 권장합니다.`;

  const overallDiagnosis =
    params.customOverallDiagnosis && params.customOverallDiagnosis.trim()
      ? params.customOverallDiagnosis.trim()
      : autoOverallDiagnosis;

  return {
    reportId: params.reportId,
    title: params.title,
    sourceDocumentId: params.sourceDocumentId,
    sourceType: 'agent_skill',
    createdAt: params.createdAt ?? new Date().toISOString(),
    preset: analysis.preset,
    sensitivity: analysis.sensitivity,
    sourceText: params.sourceText,
    analysis,
    overallDiagnosis,
    findings,
    preserveConstraint: {
      rewriteEntireDocument: false,
      note:
        params.preserveNote && params.preserveNote.trim()
          ? params.preserveNote.trim()
          : 'texttilt-diagnose Agent Skill 스키마 기반 구조 진단 전용 (원문 전체 대필 금지)'
    }
  };
}

const VALID_PRESETS = new Set(['proposal', 'speech', 'report']);
const VALID_SOURCE_TYPES = new Set(['agent_skill', 'deterministic_snapshot']);
const VALID_TARGET_TYPES = new Set([
  'length_skew',
  'keyword_repetition',
  'keyword_cluster',
  'sentence_monotony'
]);
const VALID_SEVERITIES = new Set(['normal', 'warning', 'critical']);

export type ReportValidationResult =
  | { ok: true; report: DiagnosisReport }
  | { ok: false; reason: string };

/**
 * 불러온 JSON 객체가 TextTilt DiagnosisReport 표준 스키마와 일치하는지 엄격하게 검증합니다.
 */
export function validateDiagnosisReportJson(
  raw: unknown
): ReportValidationResult {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, reason: 'JSON 최상위 구조가 객체가 아닙니다.' };
  }

  const obj = raw as Record<string, unknown>;

  if (typeof obj.reportId !== 'string' || !obj.reportId.trim()) {
    return { ok: false, reason: 'reportId 필드가 누락되었거나 문자열이 아닙니다.' };
  }
  if (typeof obj.title !== 'string' || !obj.title.trim()) {
    return { ok: false, reason: 'title 필드가 누락되었거나 문자열이 아닙니다.' };
  }
  if (
    typeof obj.sourceType !== 'string' ||
    !VALID_SOURCE_TYPES.has(obj.sourceType)
  ) {
    return { ok: false, reason: 'sourceType 값이 올바르지 않습니다.' };
  }
  if (typeof obj.preset !== 'string' || !VALID_PRESETS.has(obj.preset)) {
    return { ok: false, reason: 'preset 값이 올바르지 않습니다.' };
  }
  if (
    typeof obj.sensitivity !== 'number' ||
    Number.isNaN(obj.sensitivity) ||
    obj.sensitivity < 10 ||
    obj.sensitivity > 90
  ) {
    return { ok: false, reason: 'sensitivity 값이 올바르지 않습니다.' };
  }
  if (typeof obj.sourceText !== 'string') {
    return { ok: false, reason: 'sourceText 필드가 문자열이 아닙니다.' };
  }
  if (
    typeof obj.overallDiagnosis !== 'string' ||
    !obj.overallDiagnosis.trim()
  ) {
    return { ok: false, reason: 'overallDiagnosis 필드가 누락되었습니다.' };
  }

  if (!Array.isArray(obj.findings)) {
    return { ok: false, reason: 'findings 필드가 배열이 아닙니다.' };
  }
  for (const item of obj.findings) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return { ok: false, reason: 'findings 항목 형식이 올바르지 않습니다.' };
    }
    const f = item as Record<string, unknown>;
    if (
      typeof f.targetType !== 'string' ||
      !VALID_TARGET_TYPES.has(f.targetType) ||
      typeof f.metricLabel !== 'string' ||
      !f.metricLabel.trim() ||
      typeof f.severity !== 'string' ||
      !VALID_SEVERITIES.has(f.severity) ||
      typeof f.metricEvidence !== 'string' ||
      !f.metricEvidence.trim() ||
      typeof f.revisionGuide !== 'string' ||
      !f.revisionGuide.trim()
    ) {
      return {
        ok: false,
        reason: 'findings 내부 필수 속성이 누락되었거나 형식이 다릅니다.'
      };
    }
  }

  const portable: PortableDiagnosisReport = {
    reportId: obj.reportId.trim(),
    title: obj.title.trim(),
    sourceDocumentId:
      typeof obj.sourceDocumentId === 'string' && obj.sourceDocumentId.trim()
        ? obj.sourceDocumentId.trim()
        : 'imported-json',
    sourceType: obj.sourceType as DiagnosisReport['sourceType'],
    createdAt:
      typeof obj.createdAt === 'string' && obj.createdAt.trim()
        ? obj.createdAt
        : new Date().toISOString(),
    preset: obj.preset as PresetId,
    sensitivity: obj.sensitivity,
    sourceText: obj.sourceText,
    overallDiagnosis: obj.overallDiagnosis.trim(),
    findings: obj.findings as SkillFinding[],
    preserveConstraint: {
      rewriteEntireDocument: false,
      note:
        typeof (obj.preserveConstraint as { note?: unknown } | undefined)
          ?.note === 'string'
          ? String((obj.preserveConstraint as { note: string }).note)
          : '원문 전체 대필 금지 준수'
    }
  };

  // 결정론적 엔진으로 원문(sourceText)에서 분석 지표를 항상 동일하게 재계산하여 복원
  return { ok: true, report: hydrateDiagnosisReport(portable) };
}
