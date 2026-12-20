import { describe, expect, it } from 'vitest';
import {
  SAMPLE_DOCUMENTS,
  analyzeText,
  buildDeterministicFindings,
  createAgentSkillReport,
  extractContentTokens,
  extractEndingPattern,
  resolveThresholds,
  splitSections,
  splitSentences,
  toPortableReport,
  validateDiagnosisReportJson
} from '../index.js';

describe('@texttilt/core deterministic tokenizer & segmenter (2-1)', () => {
  it('splits Korean/English mixed text into sections and sentences without breaking versions or domains', () => {
    const sample = `1. 환경 점검
Node.js v24.16.0과 Vite 7.3.8 환경에서 테스트를 수행했다. 응답 지연은 3.14ms로 매우 빨랐다!

2. 결론
TextTilt는 결정론적으로 동작합니다.`;

    const sections = splitSections(sample);
    expect(sections).toHaveLength(2);
    expect(sections[0].label).toBe('구간 1');
    expect(sections[1].label).toBe('구간 2');

    const firstSentences = splitSentences(sections[0]);
    expect(firstSentences).toHaveLength(2);
    expect(firstSentences[0].text).toContain('Node.js v24.16.0');
    expect(firstSentences[1].text).toContain('3.14ms');

    const tokens = extractContentTokens(sections[0].text, 0).map(
      (t) => t.normalized
    );
    expect(tokens).toContain('node.js');
    expect(tokens).toContain('vite');
    expect(tokens).toContain('테스트');
    expect(tokens).toContain('응답');
  });

  it('extracts normalized Korean sentence ending patterns', () => {
    expect(extractEndingPattern('결정론적 알고리즘으로 계산합니다.')).toBe('~합니다');
    expect(extractEndingPattern('모바일 화면을 구현했습니다.')).toBe('~했습니다');
    expect(extractEndingPattern('응답 속도를 확보하였다.')).toBe('~하였다');
  });
});

describe('@texttilt/core deterministic analysis engine (2-2 ~ 2-5, 2-7)', () => {
  it('handles empty and whitespace-only input safely without NaN', () => {
    const emptyResult = analyzeText('   \n\n\t  ');
    expect(emptyResult.summary.overallTiltScore).toBe(0);
    expect(emptyResult.summary.grade).toBe('균형');
    expect(emptyResult.summary.totalSections).toBe(0);
    expect(emptyResult.summary.totalSentences).toBe(0);
    expect(emptyResult.lengthSkew.score).toBe(0);
    expect(emptyResult.repetition.score).toBe(0);
    expect(emptyResult.monotony.score).toBe(0);
    expect(Number.isNaN(emptyResult.summary.overallTiltScore)).toBe(false);
  });

  it('handles a short single-section text without false inter-section skew', () => {
    const shortResult = analyzeText('짧은 한 문단 테스트입니다. 구조가 단순합니다.');
    expect(shortResult.summary.totalSections).toBe(1);
    expect(shortResult.lengthSkew.score).toBe(0);
    expect(shortResult.lengthSkew.flaggedSectionCount).toBe(0);
    expect(shortResult.lengthSkew.sections[0].status).toBe('normal');
  });

  it('guarantees 100% deterministic identical results for repeated identical inputs', () => {
    const proposal = SAMPLE_DOCUMENTS[0].content;
    const first = analyzeText(proposal, { preset: 'proposal', sensitivity: 50 });
    for (let i = 0; i < 5; i++) {
      const next = analyzeText(proposal, { preset: 'proposal', sensitivity: 50 });
      expect(next).toEqual(first);
    }
  });

  it('detects section length skew and keyword repetition in sample-proposal', () => {
    const proposal = SAMPLE_DOCUMENTS.find((d) => d.id === 'sample-proposal')!;
    const result = analyzeText(proposal.content, {
      preset: 'proposal',
      sensitivity: 50
    });

    expect(result.lengthSkew.sectionCount).toBe(4);
    expect(result.lengthSkew.dominantSectionIndex).toBe(1);
    expect(result.lengthSkew.sections[1].status).toBe('critical');
    expect(result.lengthSkew.maxAvgRatio).toBeGreaterThan(2.1);

    const topTerms = result.repetition.keywords.map((k) => k.term);
    expect(topTerms).toContain('자동화');
    expect(topTerms).toContain('일정');
    expect(result.repetition.flaggedKeywordCount).toBeGreaterThanOrEqual(2);
    expect(result.summary.status).toBe('critical');
  });

  it('detects consecutive sentence ending monotony in sample-speech', () => {
    const speech = SAMPLE_DOCUMENTS.find((d) => d.id === 'sample-speech')!;
    const result = analyzeText(speech.content, {
      preset: 'speech',
      sensitivity: 50
    });

    expect(result.monotony.endingRuns.length).toBeGreaterThanOrEqual(1);
    const techRun = result.monotony.endingRuns.find(
      (r) => r.sectionIndex === 2 && r.pattern === '~했습니다'
    );
    expect(techRun).toBeDefined();
    expect(techRun!.length).toBeGreaterThanOrEqual(5);
    expect(techRun!.status).toBe('critical');
  });

  it('detects keyword clustering and length skew in sample-report', () => {
    const report = SAMPLE_DOCUMENTS.find((d) => d.id === 'sample-report')!;
    const result = analyzeText(report.content, {
      preset: 'report',
      sensitivity: 50
    });

    expect(result.lengthSkew.dominantSectionIndex).toBe(2);
    expect(result.lengthSkew.sections[2].status).not.toBe('normal');
    expect(result.repetition.clusteredKeywordCount).toBeGreaterThanOrEqual(1);
  });

  it('adjusts thresholds deterministically by preset and sensitivity slider', () => {
    const relaxed = resolveThresholds('proposal', 15);
    const balanced = resolveThresholds('proposal', 50);
    const strict = resolveThresholds('proposal', 85);

    expect(strict.sectionSkewWarning).toBeLessThan(balanced.sectionSkewWarning);
    expect(balanced.sectionSkewWarning).toBeLessThan(relaxed.sectionSkewWarning);
    expect(strict.keywordRateWarning).toBeLessThan(balanced.keywordRateWarning);
    expect(strict.endingRunWarning).toBeLessThanOrEqual(balanced.endingRunWarning);

    const speechBase = resolveThresholds('speech', 50);
    const reportBase = resolveThresholds('report', 50);
    expect(speechBase.sectionSkewWarning).toBeLessThan(reportBase.sectionSkewWarning);
  });

  it('builds prioritized deterministic diagnosis findings without rewriting text', () => {
    const proposal = SAMPLE_DOCUMENTS.find((d) => d.id === 'sample-proposal')!;
    const analysis = analyzeText(proposal.content, {
      preset: 'proposal',
      sensitivity: 50
    });
    const findings = buildDeterministicFindings(analysis);

    expect(findings.length).toBeGreaterThanOrEqual(3);
    expect(findings[0].severity).toBe('critical');
    expect(findings.some((f) => f.metricCategory === 'length_skew')).toBe(true);
    expect(
      findings.some((f) => f.metricCategory === 'repetition_diversity')
    ).toBe(true);
  });

  it('exports compact report JSON without redundant analysis and deterministically recomputes metrics on import', () => {
    const proposal = SAMPLE_DOCUMENTS[0];
    const analysis = analyzeText(proposal.content, {
      preset: 'proposal',
      sensitivity: 50
    });
    const report = createAgentSkillReport({
      reportId: 'valid-check',
      title: '유효성 테스트 리포트',
      sourceDocumentId: proposal.id,
      sourceText: proposal.content,
      analysis
    });

    const portable = toPortableReport(report);
    expect('analysis' in portable).toBe(false);

    // 경량 JSON(analysis 미포함)을 불러와도 결정론적 분석 결과가 100% 동일하게 재계산되어야 함
    const okResult = validateDiagnosisReportJson(portable);
    expect(okResult.ok).toBe(true);
    if (okResult.ok) {
      expect(okResult.report.title).toBe('유효성 테스트 리포트');
      expect(okResult.report.analysis).toEqual(analysis);
    }

    // 경량 JSON 내 본문(sourceText)을 수정해 불러오면 점수가 수정된 본문에 맞게 재계산되어야 함
    const editedResult = validateDiagnosisReportJson({
      ...portable,
      sourceText: '짧은 균형 문단입니다.\n\n두 번째 균형 문단입니다.'
    });
    expect(editedResult.ok).toBe(true);
    if (editedResult.ok) {
      expect(editedResult.report.analysis.summary.overallTiltScore).not.toBe(
        analysis.summary.overallTiltScore
      );
      expect(editedResult.report.overallDiagnosis).toBe(report.overallDiagnosis);
    }

    expect(validateDiagnosisReportJson(null).ok).toBe(false);
    expect(validateDiagnosisReportJson({ hello: 'world' }).ok).toBe(false);
    expect(
      validateDiagnosisReportJson({
        ...portable,
        findings: [{ invalid: true }]
      }).ok
    ).toBe(false);
  });
});
