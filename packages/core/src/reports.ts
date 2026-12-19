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

export interface DiagnosisReport {
  reportId: string;
  title: string;
  sourceDocumentId: string;
  sourceType: 'agent_skill' | 'deterministic_snapshot';
  createdAt: string;
  preset: PresetId;
  sensitivity: number;
  sourceText: string;
  analysis: AnalysisResult;
  overallDiagnosis: string;
  findings: SkillFinding[];
  preserveConstraint: {
    rewriteEntireDocument: false;
    note: string;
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
