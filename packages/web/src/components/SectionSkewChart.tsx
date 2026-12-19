import type { AnalysisResult } from '@texttilt/core';

interface SectionSkewChartProps {
  analysis: AnalysisResult;
  focusedSectionIndex: number | null;
  onSelectSection: (sectionIndex: number) => void;
}

export function SectionSkewChart({
  analysis,
  focusedSectionIndex,
  onSelectSection
}: SectionSkewChartProps) {
  const { sections, maxAvgRatio } = analysis.lengthSkew;
  const { sectionSkewWarning, sectionSkewCritical } = analysis.thresholds;

  if (sections.length === 0) {
    return (
      <div className="placeholder-box">
        <strong>표시할 구간 데이터가 없습니다</strong>
        <span>텍스트를 입력하면 구간별 분량 편중 차트가 즉시 생성됩니다.</span>
      </div>
    );
  }

  // 차트 가로 스케일 상한 (평균 대비 배수 기준: 경고선과 최대 막대가 모두 겹치지 않게 여유 확보)
  const scaleMax = Math.max(
    sectionSkewCritical * 1.15,
    maxAvgRatio * 1.12,
    2.4
  );

  const avgLinePct = (1 / scaleMax) * 100;
  const warnLinePct = (sectionSkewWarning / scaleMax) * 100;
  const critLinePct = (sectionSkewCritical / scaleMax) * 100;

  return (
    <div className="skew-chart">
      <div className="chart-legend" aria-label="차트 기준선 범례">
        <span className="legend-item">
          <span className="legend-swatch swatch-avg" />
          평균(1.0배)
        </span>
        <span className="legend-item">
          <span className="legend-swatch swatch-warn" />
          주의 기준({sectionSkewWarning.toFixed(2)}배)
        </span>
        <span className="legend-item">
          <span className="legend-swatch swatch-crit" />
          심각 기준({sectionSkewCritical.toFixed(2)}배)
        </span>
      </div>

      <div className="skew-bars" role="list" aria-label="구간별 분량 막대 차트">
        {sections.map((section) => {
          const barWidthPct = Math.min(100, (section.avgRatio / scaleMax) * 100);
          const isFocused = focusedSectionIndex === section.index;

          return (
            <button
              key={section.index}
              type="button"
              role="listitem"
              className={`skew-bar-row ${isFocused ? 'focused' : ''}`}
              onClick={() => onSelectSection(section.index)}
              title={`${section.label} 클릭하여 본문 하이라이트로 이동`}
            >
              <div className="skew-row-header">
                <span className="skew-row-label">{section.label}</span>
                <span className="skew-row-meta tabular-nums">
                  <strong>{section.avgRatio.toFixed(2)}배</strong> ·{' '}
                  {(section.shareRatio * 100).toFixed(1)}% ·{' '}
                  {section.charCountNoSpaces.toLocaleString()}자
                </span>
              </div>

              <div className="skew-track">
                {/* 기준선 */}
                <span
                  className="skew-ref-line ref-avg"
                  style={{ left: `${avgLinePct}%` }}
                  aria-hidden="true"
                />
                <span
                  className="skew-ref-line ref-warn"
                  style={{ left: `${warnLinePct}%` }}
                  aria-hidden="true"
                />
                <span
                  className="skew-ref-line ref-crit"
                  style={{ left: `${critLinePct}%` }}
                  aria-hidden="true"
                />

                {/* 막대 */}
                <span
                  className={`skew-bar-fill status-${section.status}`}
                  style={{ width: `${Math.max(4, barWidthPct)}%` }}
                />
              </div>
            </button>
          );
        })}
      </div>

      <p className="chart-caption">
        각 구간 막대를 클릭(터치)하면 아래 <strong>본문 형광펜 뷰어</strong>의
        해당 구간으로 이동합니다.
      </p>
    </div>
  );
}
