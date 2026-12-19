import { clampSensitivity, resolveThresholds } from './presets.js';
import {
  extractContentTokens,
  normalizeNewlines,
  splitSections,
  splitSentences
} from './tokenizer.js';
import type {
  AnalysisResult,
  AnalyzeOptions,
  EndingRun,
  KeywordMetric,
  LengthSkewMetrics,
  MonotonyMetrics,
  RepetitionMetrics,
  SectionMetric,
  SentenceMetric,
  SeverityLevel,
  ThresholdConfig
} from './types.js';

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function clampScore(value: number): number {
  return round1(Math.max(0, Math.min(100, value)));
}

function maxSeverity(a: SeverityLevel, b: SeverityLevel): SeverityLevel {
  const rank: Record<SeverityLevel, number> = {
    normal: 0,
    warning: 1,
    critical: 2
  };
  return rank[a] >= rank[b] ? a : b;
}

function scoreToSeverity(score: number): SeverityLevel {
  if (score >= 60) return 'critical';
  if (score >= 30) return 'warning';
  return 'normal';
}

function computeStdDev(values: number[], mean: number): number {
  if (values.length <= 1) return 0;
  const variance =
    values.reduce((acc, v) => acc + (v - mean) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

/**
 * Moving-Average Type-Token Ratio (결정론적 어휘 다양성, 문서 길이 편차 보정)
 */
function computeMattr(tokens: string[], windowSize = 40): number {
  if (tokens.length === 0) return 0;
  if (tokens.length <= windowSize) {
    return round3(new Set(tokens).size / tokens.length);
  }

  let sumTtr = 0;
  const windowCount = tokens.length - windowSize + 1;
  const counts = new Map<string, number>();

  for (let i = 0; i < windowSize; i++) {
    const t = tokens[i];
    counts.set(t, (counts.get(t) ?? 0) + 1);
  }
  sumTtr += counts.size / windowSize;

  for (let i = windowSize; i < tokens.length; i++) {
    const outToken = tokens[i - windowSize];
    const nextOut = (counts.get(outToken) ?? 1) - 1;
    if (nextOut <= 0) counts.delete(outToken);
    else counts.set(outToken, nextOut);

    const inToken = tokens[i];
    counts.set(inToken, (counts.get(inToken) ?? 0) + 1);
    sumTtr += counts.size / windowSize;
  }

  return round3(sumTtr / windowCount);
}

function computeLengthSkew(
  sectionMetrics: SectionMetric[],
  thresholds: ThresholdConfig
): LengthSkewMetrics {
  const sectionCount = sectionMetrics.length;
  if (sectionCount === 0) {
    return {
      score: 0,
      status: 'normal',
      sectionCount: 0,
      meanSectionChars: 0,
      maxAvgRatio: 0,
      dominantSectionIndex: -1,
      flaggedSectionCount: 0,
      sections: []
    };
  }

  const lengths = sectionMetrics.map((s) => s.charCountNoSpaces);
  const totalChars = lengths.reduce((acc, v) => acc + v, 0);
  const mean = totalChars / sectionCount;
  const stdDev = computeStdDev(lengths, mean);
  const cv = mean > 0 ? stdDev / mean : 0;

  let maxAvgRatio = 0;
  let dominantSectionIndex = 0;
  let flaggedSectionCount = 0;
  let worstStatus: SeverityLevel = 'normal';

  const enriched: SectionMetric[] = sectionMetrics.map((section) => {
    const shareRatio = totalChars > 0 ? round3(section.charCountNoSpaces / totalChars) : 0;
    const avgRatio = mean > 0 ? round3(section.charCountNoSpaces / mean) : 1;

    if (avgRatio > maxAvgRatio) {
      maxAvgRatio = avgRatio;
      dominantSectionIndex = section.index;
    }

    let status: SeverityLevel = 'normal';
    if (sectionCount >= 2) {
      if (avgRatio >= thresholds.sectionSkewCritical) {
        status = 'critical';
      } else if (avgRatio >= thresholds.sectionSkewWarning) {
        status = 'warning';
      }
    }

    if (status !== 'normal') {
      flaggedSectionCount += 1;
      worstStatus = maxSeverity(worstStatus, status);
    }

    return {
      ...section,
      shareRatio,
      avgRatio,
      status
    };
  });

  // 구간이 1개뿐이면 구간 간 분량 편중은 0점
  const rawScore =
    sectionCount <= 1
      ? 0
      : cv * 55 + Math.max(0, maxAvgRatio - 1) * 28;
  const score = clampScore(rawScore);

  return {
    score,
    status: maxSeverity(worstStatus, scoreToSeverity(score)),
    sectionCount,
    meanSectionChars: round1(mean),
    maxAvgRatio: round3(maxAvgRatio),
    dominantSectionIndex,
    flaggedSectionCount,
    sections: enriched
  };
}

function computeRepetition(
  allTokens: { normalized: string; surface: string; sectionIndex: number }[],
  sectionCount: number,
  thresholds: ThresholdConfig
): RepetitionMetrics {
  const totalContentTokens = allTokens.length;
  if (totalContentTokens === 0) {
    return {
      score: 0,
      status: 'normal',
      totalContentTokens: 0,
      uniqueContentTokens: 0,
      ttr: 0,
      mattr: 0,
      flaggedKeywordCount: 0,
      clusteredKeywordCount: 0,
      keywords: []
    };
  }

  const termMap = new Map<
    string,
    { count: number; surfaces: Set<string>; sectionCounts: number[] }
  >();

  for (const token of allTokens) {
    let entry = termMap.get(token.normalized);
    if (!entry) {
      entry = {
        count: 0,
        surfaces: new Set<string>(),
        sectionCounts: Array.from({ length: Math.max(1, sectionCount) }, () => 0)
      };
      termMap.set(token.normalized, entry);
    }
    entry.count += 1;
    entry.surfaces.add(token.surface);
    if (token.sectionIndex < entry.sectionCounts.length) {
      entry.sectionCounts[token.sectionIndex] += 1;
    }
  }

  const uniqueContentTokens = termMap.size;
  const ttr = round3(uniqueContentTokens / totalContentTokens);
  const mattr = computeMattr(allTokens.map((t) => t.normalized));

  const keywords: KeywordMetric[] = Array.from(termMap.entries())
    .filter(([, data]) => data.count >= 2)
    .map(([term, data]) => {
      const rate = round3(data.count / totalContentTokens);
      let dominantSectionIndex = 0;
      let maxInSection = 0;

      for (let i = 0; i < data.sectionCounts.length; i++) {
        if (data.sectionCounts[i] > maxInSection) {
          maxInSection = data.sectionCounts[i];
          dominantSectionIndex = i;
        }
      }

      const maxSectionShare = round3(maxInSection / data.count);

      // 최소 3회 이상 반복 시 비율 임계치로 경고 판정 (짧은 글 오탐 방지)
      let repetitionStatus: SeverityLevel = 'normal';
      if (data.count >= 3) {
        if (rate >= thresholds.keywordRateCritical) {
          repetitionStatus = 'critical';
        } else if (rate >= thresholds.keywordRateWarning) {
          repetitionStatus = 'warning';
        }
      }

      // 2개 이상 구간 문서에서 3회 이상 등장한 키워드가 한 구간에 쏠린 경우 집중 편향 판정
      let clusterStatus: SeverityLevel = 'normal';
      if (sectionCount >= 2 && data.count >= 3) {
        if (maxSectionShare >= thresholds.keywordClusterCritical) {
          clusterStatus = 'critical';
        } else if (maxSectionShare >= thresholds.keywordClusterWarning) {
          clusterStatus = 'warning';
        }
      }

      return {
        term,
        surfaceForms: Array.from(data.surfaces).sort(),
        count: data.count,
        rate,
        sectionCounts: data.sectionCounts,
        dominantSectionIndex,
        maxSectionShare,
        repetitionStatus,
        clusterStatus,
        status: maxSeverity(repetitionStatus, clusterStatus)
      };
    })
    .sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return a.term.localeCompare(b.term, 'ko');
    })
    .slice(0, 12);

  let flaggedKeywordCount = 0;
  let clusteredKeywordCount = 0;
  let worstStatus: SeverityLevel = 'normal';

  for (const kw of keywords) {
    if (kw.repetitionStatus !== 'normal') flaggedKeywordCount += 1;
    if (kw.clusterStatus !== 'normal') clusteredKeywordCount += 1;
    worstStatus = maxSeverity(worstStatus, kw.status);
  }

  const maxKeywordRate = keywords[0]?.rate ?? 0;
  const diversityPenalty = Math.max(0, 0.78 - mattr) * 90;
  const ratePenalty =
    Math.max(0, maxKeywordRate - thresholds.keywordRateWarning * 0.7) * 520;
  const clusterPenalty = clusteredKeywordCount * 9;

  const score = clampScore(diversityPenalty + ratePenalty + clusterPenalty);

  return {
    score,
    status: maxSeverity(worstStatus, scoreToSeverity(score)),
    totalContentTokens,
    uniqueContentTokens,
    ttr,
    mattr,
    flaggedKeywordCount,
    clusteredKeywordCount,
    keywords
  };
}

function computeMonotony(
  sentences: SentenceMetric[],
  thresholds: ThresholdConfig
): MonotonyMetrics {
  const sentenceCount = sentences.length;
  if (sentenceCount === 0) {
    return {
      score: 0,
      status: 'normal',
      sentenceCount: 0,
      meanSentenceChars: 0,
      stdDevSentenceChars: 0,
      lengthCv: 0,
      lowVarianceWarning: false,
      endingRuns: [],
      flaggedSentenceIndices: []
    };
  }

  const lengths = sentences.map((s) => s.charCountNoSpaces);
  const mean = lengths.reduce((acc, v) => acc + v, 0) / sentenceCount;
  const stdDev = computeStdDev(lengths, mean);
  const lengthCv = mean > 0 ? round3(stdDev / mean) : 0;

  // 문장 4개 이상일 때만 길이 변동계수(CV) 단조로움 경고 판정
  const lowVarianceWarning =
    sentenceCount >= 4 && lengthCv <= thresholds.lengthCvWarning;

  // 동일 구간 내 연속 종결 패턴 반복 탐지
  const endingRuns: EndingRun[] = [];
  const flaggedSet = new Set<number>();
  let worstStatus: SeverityLevel = lowVarianceWarning ? 'warning' : 'normal';

  let runStart = 0;
  while (runStart < sentences.length) {
    const base = sentences[runStart];
    let runEnd = runStart;

    while (
      runEnd + 1 < sentences.length &&
      sentences[runEnd + 1].sectionIndex === base.sectionIndex &&
      sentences[runEnd + 1].endingPattern !== '' &&
      sentences[runEnd + 1].endingPattern === base.endingPattern
    ) {
      runEnd += 1;
    }

    const runLen = runEnd - runStart + 1;
    if (base.endingPattern && runLen >= thresholds.endingRunWarning) {
      const status: SeverityLevel =
        runLen >= thresholds.endingRunCritical ? 'critical' : 'warning';
      const indices: number[] = [];
      for (let idx = runStart; idx <= runEnd; idx++) {
        indices.push(sentences[idx].sentenceIndex);
        flaggedSet.add(sentences[idx].sentenceIndex);
      }
      endingRuns.push({
        pattern: base.endingPattern,
        sectionIndex: base.sectionIndex,
        sentenceIndices: indices,
        length: runLen,
        status
      });
      worstStatus = maxSeverity(worstStatus, status);
    }

    runStart = runEnd + 1;
  }

  const flaggedRatio = sentenceCount > 0 ? flaggedSet.size / sentenceCount : 0;
  const cvPenalty =
    sentenceCount >= 4
      ? Math.max(0, thresholds.lengthCvWarning + 0.12 - lengthCv) * 140
      : 0;
  const runPenalty =
    flaggedRatio * 65 + endingRuns.reduce((acc, r) => acc + (r.length - 2) * 7, 0);

  const score = clampScore(cvPenalty + runPenalty);

  return {
    score,
    status: maxSeverity(worstStatus, scoreToSeverity(score)),
    sentenceCount,
    meanSentenceChars: round1(mean),
    stdDevSentenceChars: round1(stdDev),
    lengthCv,
    lowVarianceWarning,
    endingRuns,
    flaggedSentenceIndices: Array.from(flaggedSet).sort((a, b) => a - b)
  };
}

/**
 * TextTilt 핵심 결정론적 분석 함수
 * 동일한 (text, options) 입력에 대해 항상 100% 동일한 AnalysisResult JSON을 반환합니다.
 */
export function analyzeText(
  text: string,
  options: AnalyzeOptions = {}
): AnalysisResult {
  const preset = options.preset ?? 'proposal';
  const sensitivity = clampSensitivity(options.sensitivity);
  const thresholds = resolveThresholds(preset, sensitivity);
  const normalized = normalizeNewlines(text);

  const rawSections = splitSections(normalized);
  const sentences: SentenceMetric[] = [];
  const allTokens: { normalized: string; surface: string; sectionIndex: number }[] =
    [];

  const baseSections: SectionMetric[] = rawSections.map((rawSection) => {
    const rawSentences = splitSentences(rawSection);
    for (const s of rawSentences) {
      const charCount = s.text.length;
      const charCountNoSpaces = s.text.replace(/\s/g, '').length;
      const wordCount = s.text.split(/\s+/).filter(Boolean).length;
      sentences.push({
        sentenceIndex: sentences.length,
        sectionIndex: rawSection.index,
        text: s.text,
        charCount,
        charCountNoSpaces,
        wordCount,
        endingPattern: s.endingPattern,
        startOffset: s.startOffset,
        endOffset: s.endOffset
      });
    }

    const sectionTokens = extractContentTokens(rawSection.text, rawSection.index);
    allTokens.push(...sectionTokens);

    return {
      index: rawSection.index,
      label: rawSection.label,
      text: rawSection.text,
      charCount: rawSection.text.length,
      charCountNoSpaces: rawSection.text.replace(/\s/g, '').length,
      wordCount: rawSection.text.split(/\s+/).filter(Boolean).length,
      sentenceCount: rawSentences.length,
      shareRatio: 0,
      avgRatio: 1,
      status: 'normal',
      startOffset: rawSection.startOffset,
      endOffset: rawSection.endOffset
    };
  });

  const lengthSkew = computeLengthSkew(baseSections, thresholds);
  const repetition = computeRepetition(
    allTokens,
    rawSections.length,
    thresholds
  );
  const monotony = computeMonotony(sentences, thresholds);

  const overallTiltScore = clampScore(
    lengthSkew.score * 0.4 + repetition.score * 0.35 + monotony.score * 0.25
  );

  // 경고/심각 건수 집계
  let warningCount = 0;
  let criticalCount = 0;

  const tally = (level: SeverityLevel) => {
    if (level === 'warning') warningCount += 1;
    else if (level === 'critical') criticalCount += 1;
  };

  for (const s of lengthSkew.sections) tally(s.status);
  for (const k of repetition.keywords) tally(k.status);
  for (const r of monotony.endingRuns) tally(r.status);
  if (monotony.lowVarianceWarning) tally('warning');

  const overallStatus: SeverityLevel =
    criticalCount > 0 || overallTiltScore >= 60
      ? 'critical'
      : warningCount > 0 || overallTiltScore >= 30
        ? 'warning'
        : 'normal';

  const grade: '균형' | '주의' | '편중 경고' =
    overallStatus === 'critical'
      ? '편중 경고'
      : overallStatus === 'warning'
        ? '주의'
        : '균형';

  const totalChars = normalized.length;
  const totalCharsNoSpaces = normalized.replace(/\s/g, '').length;
  const trimmed = normalized.trim();
  const totalWords = trimmed ? trimmed.split(/\s+/).filter(Boolean).length : 0;

  return {
    preset,
    sensitivity,
    thresholds,
    summary: {
      overallTiltScore,
      grade,
      status: overallStatus,
      totalChars,
      totalCharsNoSpaces,
      totalWords,
      totalSentences: sentences.length,
      totalSections: rawSections.length,
      warningCount,
      criticalCount
    },
    lengthSkew,
    repetition,
    monotony,
    sentences
  };
}
