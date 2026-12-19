import { useMemo, useState, type MouseEvent, type ReactNode } from 'react';
import {
  normalizeKoreanToken,
  type AnalysisResult,
  type EndingRun,
  type KeywordMetric,
  type SectionMetric,
  type SentenceMetric,
  type SeverityLevel
} from '@texttilt/core';
import { SectionRefText } from './SectionRefText.js';

type IndicatorKey =
  | 'overall_tilt'
  | 'length_skew'
  | 'repetition_diversity'
  | 'sentence_monotony';

type FilterMode =
  | 'all'
  | 'length_skew'
  | 'repetition_diversity'
  | 'sentence_monotony';

interface TooltipPayload {
  title: string;
  severity: SeverityLevel;
  indicators: IndicatorKey[];
  reasons: string[];
  anchorX: number;
  anchorY: number;
  anchorBottom: number;
}

interface HighlightViewerProps {
  analysis: AnalysisResult;
  focusedSectionIndex: number | null;
  focusedKeyword: string | null;
}

const FOUR_INDICATORS: { key: IndicatorKey; label: string }[] = [
  { key: 'overall_tilt', label: '전체 기울기' },
  { key: 'length_skew', label: '구간 분량 편중' },
  { key: 'repetition_diversity', label: '반복·어휘 다양성' },
  { key: 'sentence_monotony', label: '문장 패턴 단조로움' }
];

const TOKEN_SCAN_REGEX = /[\p{L}\p{N}]+(?:[.-][\p{L}\p{N}]+)*/gu;

function severityBadgeText(level: SeverityLevel): string {
  if (level === 'critical') return '심각 편향';
  if (level === 'warning') return '주의 편향';
  return '탐색 포커스';
}

export function HighlightViewer({
  analysis,
  focusedSectionIndex,
  focusedKeyword
}: HighlightViewerProps) {
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [tooltip, setTooltip] = useState<TooltipPayload | null>(null);

  const keywordMap = useMemo(() => {
    const map = new Map<string, KeywordMetric>();
    for (const kw of analysis.repetition.keywords) {
      map.set(kw.term, kw);
    }
    return map;
  }, [analysis.repetition.keywords]);

  const sentenceRunMap = useMemo(() => {
    const map = new Map<number, EndingRun>();
    for (const run of analysis.monotony.endingRuns) {
      for (const idx of run.sentenceIndices) {
        map.set(idx, run);
      }
    }
    return map;
  }, [analysis.monotony.endingRuns]);

  const sentencesBySection = useMemo(() => {
    const map = new Map<number, SentenceMetric[]>();
    for (const s of analysis.sentences) {
      const list = map.get(s.sectionIndex) ?? [];
      list.push(s);
      map.set(s.sectionIndex, list);
    }
    return map;
  }, [analysis.sentences]);

  const openTooltipFromElement = (
    el: HTMLElement,
    payload: Omit<TooltipPayload, 'anchorX' | 'anchorY' | 'anchorBottom'>
  ) => {
    const rect = el.getBoundingClientRect();
    const anchorX = rect.left + rect.width / 2;
    const anchorY = rect.top;
    const anchorBottom = rect.bottom;
    setTooltip({
      ...payload,
      anchorX,
      anchorY,
      anchorBottom
    });
  };

  const showWordHighlights =
    filterMode === 'all' || filterMode === 'repetition_diversity';
  const showSentenceHighlights =
    filterMode === 'all' || filterMode === 'sentence_monotony';
  const showSectionHighlights =
    filterMode === 'all' || filterMode === 'length_skew';

  const renderTokensInFragment = (
    fragment: string,
    section: SectionMetric,
    parentRun: EndingRun | undefined,
    keyPrefix: string
  ): ReactNode[] => {
    if (!showWordHighlights && !focusedKeyword) {
      return [fragment];
    }

    const nodes: ReactNode[] = [];
    let lastIndex = 0;
    const regex = new RegExp(TOKEN_SCAN_REGEX.source, 'gu');
    let match: RegExpExecArray | null;

    while ((match = regex.exec(fragment)) !== null) {
      const surface = match[0];
      const matchStart = match.index;
      const matchEnd = matchStart + surface.length;

      if (/^\d+(?:\.\d+)*$/.test(surface)) continue;

      const normalized = normalizeKoreanToken(surface);
      const kw = keywordMap.get(normalized);
      const isFocusedTerm =
        focusedKeyword !== null && normalized === focusedKeyword;
      const isFlaggedWord = kw !== undefined && kw.status !== 'normal';

      if (!isFlaggedWord && !isFocusedTerm) continue;
      if (!showWordHighlights && !isFocusedTerm) continue;

      if (matchStart > lastIndex) {
        nodes.push(fragment.slice(lastIndex, matchStart));
      }

      const indicators: IndicatorKey[] = [];
      const reasons: string[] = [];

      if (kw) {
        if (kw.status !== 'normal' || isFocusedTerm) {
          indicators.push('repetition_diversity');
          const parts: string[] = [
            `핵심어 "${kw.term}" ${kw.count}회 출현 (전체 내용어 중 ${(kw.rate * 100).toFixed(1)}%)`
          ];
          if (kw.clusterStatus !== 'normal') {
            parts.push(
              `구간 ${kw.dominantSectionIndex + 1}에 ${(kw.maxSectionShare * 100).toFixed(0)}% 집중 쏠림`
            );
          }
          reasons.push(parts.join(' · '));
        }
      }

      if (section.status !== 'normal') {
        indicators.push('length_skew');
        reasons.push(
          `분량 편중 구간 ${section.index + 1} 내부 (평균 대비 ${section.avgRatio.toFixed(2)}배)`
        );
      }

      if (parentRun) {
        indicators.push('sentence_monotony');
        reasons.push(
          `연속 종결 어미("${parentRun.pattern}", ${parentRun.length}문장) 단조 구간 내부`
        );
      }

      if (analysis.summary.status !== 'normal' && indicators.length > 0) {
        indicators.unshift('overall_tilt');
      }

      const wordSeverity: SeverityLevel =
        kw && kw.status !== 'normal' ? kw.status : 'normal';
      const markClass = isFocusedTerm
        ? 'hl-mark hl-word-focused'
        : wordSeverity === 'critical'
          ? 'hl-mark hl-word-critical'
          : 'hl-mark hl-word-warning';

      const handleWordEnter = (e: MouseEvent<HTMLElement>) => {
        e.stopPropagation();
        openTooltipFromElement(e.currentTarget, {
          title: `"${surface}" (${kw?.term ?? normalized})`,
          severity: wordSeverity,
          indicators,
          reasons
        });
      };

      nodes.push(
        <mark
          key={`${keyPrefix}-tok-${matchStart}`}
          className={markClass}
          data-keep-focus="true"
          tabIndex={0}
          onMouseEnter={handleWordEnter}
          onMouseLeave={() => setTooltip(null)}
          onClick={handleWordEnter}
          onFocus={(e) =>
            openTooltipFromElement(e.currentTarget, {
              title: `"${surface}" (${kw?.term ?? normalized})`,
              severity: wordSeverity,
              indicators,
              reasons
            })
          }
          onBlur={() => setTooltip(null)}
        >
          {surface}
        </mark>
      );

      lastIndex = matchEnd;
    }

    if (lastIndex < fragment.length) {
      nodes.push(fragment.slice(lastIndex));
    }

    return nodes.length > 0 ? nodes : [fragment];
  };

  const renderSectionBody = (section: SectionMetric): ReactNode[] => {
    const sectionSentences = sentencesBySection.get(section.index) ?? [];
    if (sectionSentences.length === 0) {
      return renderTokensInFragment(
        section.text,
        section,
        undefined,
        `sec-${section.index}-raw`
      );
    }

    const nodes: ReactNode[] = [];
    let relCursor = 0;

    for (const sentence of sectionSentences) {
      const relStart = Math.max(0, sentence.startOffset - section.startOffset);
      const relEnd = Math.min(
        section.text.length,
        sentence.endOffset - section.startOffset
      );

      if (relStart > relCursor) {
        const between = section.text.slice(relCursor, relStart);
        nodes.push(
          <span key={`sec-${section.index}-gap-${relCursor}`}>
            {renderTokensInFragment(
              between,
              section,
              undefined,
              `sec-${section.index}-gap-${relCursor}`
            )}
          </span>
        );
      }

      const sentenceSlice = section.text.slice(relStart, relEnd);
      const run = sentenceRunMap.get(sentence.sentenceIndex);
      const isSentenceFlagged =
        showSentenceHighlights && run !== undefined;

      const innerContent = renderTokensInFragment(
        sentenceSlice,
        section,
        run,
        `sent-${sentence.sentenceIndex}`
      );

      if (isSentenceFlagged && run) {
        const sentIndicators: IndicatorKey[] = ['sentence_monotony'];
        const sentReasons: string[] = [
          `구간 ${section.index + 1}에서 "${run.pattern}" 종결 패턴이 ${run.length}문장 연속 반복됨 (${sentence.charCountNoSpaces}자)`
        ];

        if (section.status !== 'normal') {
          sentIndicators.push('length_skew');
          sentReasons.push(
            `분량 편중 구간 ${section.index + 1} 내부 (평균 대비 ${section.avgRatio.toFixed(2)}배)`
          );
        }
        if (analysis.summary.status !== 'normal') {
          sentIndicators.unshift('overall_tilt');
        }

        const handleSentEnter = (e: MouseEvent<HTMLSpanElement>) => {
          openTooltipFromElement(e.currentTarget, {
            title: `문장 ${sentence.sentenceIndex + 1} · 종결 패턴 반복 (${run.pattern})`,
            severity: run.status,
            indicators: sentIndicators,
            reasons: sentReasons
          });
        };

        nodes.push(
          <span
            key={`sent-${sentence.sentenceIndex}`}
            className={`hl-sentence hl-sentence-${run.status}`}
            data-keep-focus="true"
            tabIndex={0}
            onMouseEnter={handleSentEnter}
            onMouseLeave={() => setTooltip(null)}
            onClick={handleSentEnter}
            onFocus={(e) =>
              openTooltipFromElement(e.currentTarget, {
                title: `문장 ${sentence.sentenceIndex + 1} · 종결 패턴 반복 (${run.pattern})`,
                severity: run.status,
                indicators: sentIndicators,
                reasons: sentReasons
              })
            }
            onBlur={() => setTooltip(null)}
          >
            {innerContent}
          </span>
        );
      } else {
        nodes.push(
          <span key={`sent-${sentence.sentenceIndex}`}>{innerContent}</span>
        );
      }

      relCursor = Math.max(relCursor, relEnd);
    }

    if (relCursor < section.text.length) {
      const tail = section.text.slice(relCursor);
      nodes.push(
        <span key={`sec-${section.index}-tail`}>
          {renderTokensInFragment(
            tail,
            section,
            undefined,
            `sec-${section.index}-tail`
          )}
        </span>
      );
    }

    return nodes;
  };

  if (analysis.lengthSkew.sections.length === 0) {
    return (
      <div className="placeholder-box">
        <strong>표시할 본문이 없습니다</strong>
        <span>
          입력 영역에 텍스트를 붙여넣거나 샘플 문서를 선택하면 편향된 문장과
          단어에 하이라이트가 표시됩니다.
        </span>
      </div>
    );
  }

  return (
    <div className="hl-viewer">
      {/* 하이라이트 필터 & 포커스 상태 안내 바 */}
      <div className="hl-toolbar">
        <div
          className="hl-filter-group"
          role="group"
          aria-label="하이라이트 지표 필터"
          data-keep-focus="true"
        >
          {(
            [
              { id: 'all', label: '전체 하이라이트' },
              { id: 'length_skew', label: '구간 분량 편중' },
              { id: 'repetition_diversity', label: '반복·어휘 다양성' },
              { id: 'sentence_monotony', label: '문장 패턴 단조로움' }
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              className={`hl-filter-btn ${filterMode === item.id ? 'active' : ''}`}
              onClick={() => setFilterMode(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>

        {(focusedSectionIndex !== null || focusedKeyword !== null) && (
          <span className="hl-focus-hint">
            강조 중:
            {focusedKeyword ? ` "${focusedKeyword}"` : ''}
            {focusedSectionIndex !== null ? (
              <>
                {' '}
                <strong className="section-ref-bold">
                  구간 {focusedSectionIndex + 1}
                </strong>
              </>
            ) : null}
            {' · 다른 곳 클릭/터치 시 해제'}
          </span>
        )}
      </div>

      <div className="hl-legend" aria-label="하이라이트 색상 안내">
        <span className="hl-legend-chip">
          <mark className="hl-mark hl-word-critical">심각 반복·쏠림 단어</mark>
        </span>
        <span className="hl-legend-chip">
          <mark className="hl-mark hl-word-warning">주의 반복·쏠림 단어</mark>
        </span>
        <span className="hl-legend-chip">
          <span className="hl-sentence hl-sentence-warning">
            연속 종결 단조 문장
          </span>
        </span>
        <span className="hl-legend-tip">
          하이라이트 위에 마우스를 올리거나(모바일은 터치) 4대 지표 중 어디에
          해당하는지 확인하세요.
        </span>
      </div>

      {/* 본문 구간 목록 */}
      <div className="paragraph-list">
        {analysis.lengthSkew.sections.map((section) => {
          const isSkewHighlighted =
            showSectionHighlights && section.status !== 'normal';
          const isFocusedSection = focusedSectionIndex === section.index;

          const sectionIndicators: IndicatorKey[] =
            section.status !== 'normal'
              ? analysis.summary.status !== 'normal'
                ? ['overall_tilt', 'length_skew']
                : ['length_skew']
              : [];

          const handleSectionBadgeEnter = (e: MouseEvent<HTMLElement>) => {
            if (section.status === 'normal') return;
            openTooltipFromElement(e.currentTarget, {
              title: `${section.label} · 구간 분량 편중`,
              severity: section.status,
              indicators: sectionIndicators,
              reasons: [
                `전체 분량의 ${(section.shareRatio * 100).toFixed(1)}%를 차지 (평균 대비 ${section.avgRatio.toFixed(2)}배)`,
                `기준치: 주의 ${analysis.thresholds.sectionSkewWarning.toFixed(2)}배 / 심각 ${analysis.thresholds.sectionSkewCritical.toFixed(2)}배`
              ]
            });
          };

          return (
            <article
              key={section.index}
              id={`tilt-section-${section.index}`}
              className={`paragraph-item ${
                isSkewHighlighted ? `skew-${section.status}` : ''
              } ${isFocusedSection ? 'section-focused' : ''}`}
            >
              <div className="paragraph-meta">
                <strong className="paragraph-heading section-ref-bold">
                  {section.label}
                </strong>
                <div className="paragraph-meta-right">
                  {isSkewHighlighted && (
                    <button
                      type="button"
                      className={`skew-pill skew-pill-${section.status}`}
                      data-keep-focus="true"
                      onMouseEnter={handleSectionBadgeEnter}
                      onMouseLeave={() => setTooltip(null)}
                      onClick={handleSectionBadgeEnter}
                      onFocus={(e) =>
                        openTooltipFromElement(e.currentTarget, {
                          title: `${section.label} · 구간 분량 편중`,
                          severity: section.status,
                          indicators: sectionIndicators,
                          reasons: [
                            `전체 분량의 ${(section.shareRatio * 100).toFixed(1)}%를 차지 (평균 대비 ${section.avgRatio.toFixed(2)}배)`
                          ]
                        })
                      }
                      onBlur={() => setTooltip(null)}
                    >
                      구간 분량 편중 {section.avgRatio.toFixed(2)}배
                    </button>
                  )}
                  <span className="tabular-nums">
                    {(section.shareRatio * 100).toFixed(1)}% ·{' '}
                    {section.charCountNoSpaces.toLocaleString()}자
                  </span>
                </div>
              </div>

              <p className="paragraph-text">{renderSectionBody(section)}</p>
            </article>
          );
        })}
      </div>

      {/* 4대 지표 매핑 플로팅 툴팁 */}
      {tooltip && (
        <div
          className={`hl-tooltip ${tooltip.anchorY < 240 ? 'place-below' : 'place-above'}`}
          role="tooltip"
          data-keep-focus="true"
          style={{
            left: `${Math.min(
              Math.max(180, tooltip.anchorX),
              typeof window !== 'undefined' ? window.innerWidth - 180 : 600
            )}px`,
            top:
              tooltip.anchorY < 240
                ? `${tooltip.anchorBottom + 10}px`
                : `${tooltip.anchorY - 10}px`
          }}
        >
          <div className="hl-tooltip-header">
            <strong className="hl-tooltip-title">
              <SectionRefText text={tooltip.title} />
            </strong>
            <span className={`hl-tooltip-sev sev-${tooltip.severity}`}>
              {severityBadgeText(tooltip.severity)}
            </span>
          </div>

          <div className="hl-tooltip-section-label">네 지표 중 해당 항목</div>
          <div className="hl-tooltip-indicators">
            {FOUR_INDICATORS.map((ind) => {
              const matched = tooltip.indicators.includes(ind.key);
              return (
                <span
                  key={ind.key}
                  className={`hl-ind-chip ${matched ? 'matched' : 'dimmed'}`}
                >
                  {matched ? '● ' : '○ '}
                  {ind.label}
                </span>
              );
            })}
          </div>

          <ul className="hl-tooltip-reasons">
            {tooltip.reasons.map((reason, idx) => (
              <li key={idx}>
                <SectionRefText text={reason} />
              </li>
            ))}
          </ul>

          <button
            type="button"
            className="hl-tooltip-close-mobile"
            onClick={() => setTooltip(null)}
          >
            닫기
          </button>
        </div>
      )}
    </div>
  );
}
