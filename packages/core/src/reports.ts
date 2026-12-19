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
