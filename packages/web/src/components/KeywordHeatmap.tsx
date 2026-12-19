import type { AnalysisResult } from '@texttilt/core';

interface KeywordHeatmapProps {
  analysis: AnalysisResult;
  focusedKeyword: string | null;
  onSelectKeywordCell: (keywordTerm: string, sectionIndex: number) => void;
}

export function KeywordHeatmap({
  analysis,
  focusedKeyword,
  onSelectKeywordCell
}: KeywordHeatmapProps) {
  const { keywords } = analysis.repetition;
  const { sections } = analysis.lengthSkew;

  if (keywords.length === 0 || sections.length === 0) {
    return (
      <div className="placeholder-box">
        <strong>표시할 반복 키워드가 없습니다</strong>
        <span>
          2회 이상 등장한 핵심 내용어가 생기면 구간별 키워드 분포 맵이
          표시됩니다.
        </span>
      </div>
    );
  }

  const maxCellCount = Math.max(
    1,
    ...keywords.flatMap((kw) => kw.sectionCounts)
  );

  return (
    <div className="heatmap-wrapper">
      <div className="heatmap-scroll" data-keep-focus="true">
        <table className="heatmap-table" aria-label="키워드 구간 분포 히트맵">
          <thead>
            <tr>
              <th scope="col" className="heatmap-sticky-col">
                핵심 키워드
              </th>
              <th scope="col" className="heatmap-summary-col">
                합계 · 비중
              </th>
              {sections.map((section) => (
                <th key={section.index} scope="col" className="heatmap-sec-col">
                  <strong className="section-ref-bold">
                    구간 {section.index + 1}
                  </strong>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {keywords.slice(0, 10).map((kw) => {
              const isRowFocused = focusedKeyword === kw.term;
              return (
                <tr
                  key={kw.term}
                  className={isRowFocused ? 'heatmap-row-focused' : ''}
                >
                  <th scope="row" className="heatmap-sticky-col">
                    <button
                      type="button"
                      className={`heatmap-term-btn status-${kw.status}`}
                      onClick={() =>
                        onSelectKeywordCell(kw.term, kw.dominantSectionIndex)
                      }
                    >
                      <span>{kw.term}</span>
                      {kw.status !== 'normal' && (
                        <span className={`mini-dot dot-${kw.status}`} />
                      )}
                    </button>
                  </th>
                  <td className="heatmap-summary-col tabular-nums">
                    <strong>{kw.count}회</strong>{' '}
                    <span className="heatmap-rate">
                      ({(kw.rate * 100).toFixed(1)}%)
                    </span>
                  </td>
                  {sections.map((section) => {
                    const count = kw.sectionCounts[section.index] ?? 0;
                    const intensity = count / maxCellCount;
                    const isDominantCluster =
                      kw.clusterStatus !== 'normal' &&
                      kw.dominantSectionIndex === section.index &&
                      count > 0;

                    let bg = 'var(--slate-50)';
                    let color = 'var(--slate-400)';
                    if (count > 0) {
                      if (kw.status === 'critical') {
                        bg = `rgba(244, 63, 94, ${0.14 + intensity * 0.56})`;
                        color = intensity > 0.5 ? '#ffffff' : '#9f1239';
                      } else if (kw.status === 'warning') {
                        bg = `rgba(245, 158, 11, ${0.16 + intensity * 0.54})`;
                        color = intensity > 0.65 ? '#ffffff' : '#78350f';
                      } else {
                        bg = `rgba(30, 41, 59, ${0.1 + intensity * 0.5})`;
                        color = intensity > 0.55 ? '#ffffff' : '#1e293b';
                      }
                    }

                    return (
                      <td key={section.index} className="heatmap-cell-td">
                        <button
                          type="button"
                          className={`heatmap-cell ${isDominantCluster ? 'cell-cluster' : ''}`}
                          style={{ background: bg, color }}
                          disabled={count === 0}
                          onClick={() =>
                            onSelectKeywordCell(kw.term, section.index)
                          }
                          title={
                            count > 0
                              ? `"${kw.term}" — 구간 ${section.index + 1}에 ${count}회 등장 (클릭하여 본문에서 강조)`
                              : `"${kw.term}" — 구간 ${section.index + 1}에 등장 없음`
                          }
                        >
                          <span className="tabular-nums">
                            {count > 0 ? count : '·'}
                          </span>
                        </button>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <p className="chart-caption">
        키워드나 숫자 셀을 클릭(터치)하면 본문에서 해당 단어가 집중적으로
        강조되며, 다른 영역을 클릭(터치)하면 선택이 해제됩니다. 점선 테두리
        셀은 특정 구간 집중 편향 지점입니다.
      </p>
    </div>
  );
}
