import type { AnalysisResult, SeverityLevel } from './types.js';

export type MetricCategoryId =
  | 'overall_tilt'
  | 'length_skew'
  | 'repetition_diversity'
  | 'sentence_monotony';

export interface DeterministicFinding {
  id: string;
  metricCategory: MetricCategoryId;
  metricLabel: string;
  severity: SeverityLevel;
  title: string;
  evidence: string;
  revisionGuide: string;
  sectionIndex?: number;
  keywordTerm?: string;
}

const SEVERITY_ORDER: Record<SeverityLevel, number> = {
  critical: 0,
  warning: 1,
  normal: 2
};

/**
 * 결정론적 분석 결과에서 임계치를 초과한 항목을 우선순위별 구조 개선 진단으로 변환합니다.
 * 원문을 대필하지 않고 수치 근거와 구조 수정 방향만 제시합니다.
 */
export function buildDeterministicFindings(
  analysis: AnalysisResult
): DeterministicFinding[] {
  const findings: DeterministicFinding[] = [];

  // 1. 구간 분량 편중 진단
  for (const section of analysis.lengthSkew.sections) {
    if (section.status === 'normal') continue;
    findings.push({
      id: `length-skew-section-${section.index}`,
      metricCategory: 'length_skew',
      metricLabel: '구간 분량 편중',
      severity: section.status,
      title: `${section.label} 구간의 분량이 과도하게 집중됨`,
      evidence: `전체 문서의 ${(section.shareRatio * 100).toFixed(1)}%를 차지하며 평균 구간 대비 ${section.avgRatio.toFixed(2)}배입니다 (${section.charCountNoSpaces}자 / 평균 ${analysis.lengthSkew.meanSectionChars.toFixed(0)}자).`,
      revisionGuide:
        '이 구간을 핵심 목적별로 2개 이상의 하위 문단으로 분할하거나, 부연 설명을 별도 항목·요약 목록으로 분리해 전후 구간과 분량 균형을 맞추세요.',
      sectionIndex: section.index
    });
  }

  // 2. 핵심 키워드 반복 · 구간 쏠림 진단
  for (const kw of analysis.repetition.keywords) {
    if (kw.status === 'normal') continue;

    const reasons: string[] = [];
    if (kw.repetitionStatus !== 'normal') {
      reasons.push(
        `문서 전체 내용어 중 ${(kw.rate * 100).toFixed(1)}%(${kw.count}회) 반복`
      );
    }
    if (kw.clusterStatus !== 'normal') {
      reasons.push(
        `전체 출현의 ${(kw.maxSectionShare * 100).toFixed(0)}%가 구간 #${kw.dominantSectionIndex + 1}에 집중`
      );
    }

    findings.push({
      id: `keyword-${kw.term}`,
      metricCategory: 'repetition_diversity',
      metricLabel: '반복 · 어휘 다양성',
      severity: kw.status,
      title: `"${kw.term}" 표현의 ${kw.repetitionStatus !== 'normal' && kw.clusterStatus !== 'normal' ? '반복 및 구간 쏠림' : kw.repetitionStatus !== 'normal' ? '과다 반복' : '특정 구간 편향'}`,
      evidence: `${reasons.join(', ')} (표기 변형: ${kw.surfaceForms.slice(0, 4).join(', ')}).`,
      revisionGuide:
        '동일 핵심어가 연속 문장에 중복 등장하는 부분은 대명사·상위 개념어·구체적 동사로 분산하거나, 중복 수식을 제거해 문장 밀도를 높이세요.',
      sectionIndex: kw.dominantSectionIndex,
      keywordTerm: kw.term
    });
  }

  // 3. 문장 패턴 단조로움 진단
  for (const run of analysis.monotony.endingRuns) {
    findings.push({
      id: `monotony-run-${run.sectionIndex}-${run.sentenceIndices[0]}`,
      metricCategory: 'sentence_monotony',
      metricLabel: '문장 패턴 단조로움',
      severity: run.status,
      title: `구간 #${run.sectionIndex + 1}에서 "${run.pattern}" 종결 패턴 ${run.length}문장 연속`,
      evidence: `연속된 ${run.length}개 문장이 동일한 종결 어미(${run.pattern})로 끝나 리듬이 단조로워졌습니다.`,
      revisionGuide:
        '연속된 문장 중 일부를 명사형 요약, 의문/전환 문장, 또는 앞뒤 문장 결합(복문)으로 변주해 읽기·말하기 리듬에 강약을 주세요.',
      sectionIndex: run.sectionIndex
    });
  }

  if (analysis.monotony.lowVarianceWarning) {
    findings.push({
      id: 'monotony-low-cv',
      metricCategory: 'sentence_monotony',
      metricLabel: '문장 패턴 단조로움',
      severity: 'warning',
      title: '문장 길이 변화 폭(CV)이 낮아 호흡이 균일함',
      evidence: `문장 길이 변동계수(CV)가 ${(analysis.monotony.lengthCv * 100).toFixed(1)}%로 기준치(${(analysis.thresholds.lengthCvWarning * 100).toFixed(1)}%) 이하입니다 (평균 ${analysis.monotony.meanSentenceChars.toFixed(1)}자).`,
      revisionGuide:
        '핵심 결론 문장은 짧고 단호하게 끊고, 근거 설명 문장은 연결해 짧은 문장과 긴 문장의 대비를 만들어 보세요.'
    });
  }

  // 4. 종합 기울기 요약 경고 (개별 경고가 없을 때 점수가 높거나, 전체 균형 확인용)
  findings.sort((a, b) => {
    const sevDiff = SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity];
    if (sevDiff !== 0) return sevDiff;
    return a.id.localeCompare(b.id);
  });

  return findings;
}
