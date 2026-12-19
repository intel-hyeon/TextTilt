import { useMemo } from 'react';
import { ArrowUpRight, CheckCircle2 } from 'lucide-react';
import {
  buildDeterministicFindings,
  type AnalysisResult,
  type DeterministicFinding
} from '@texttilt/core';
import { SectionRefText } from './SectionRefText.js';

interface BasicDiagnosisPanelProps {
  analysis: AnalysisResult;
  onJumpToFinding: (finding: DeterministicFinding) => void;
}

export function BasicDiagnosisPanel({
  analysis,
  onJumpToFinding
}: BasicDiagnosisPanelProps) {
  const findings = useMemo(
    () => buildDeterministicFindings(analysis),
    [analysis]
  );

  if (analysis.summary.totalSections === 0) {
    return (
      <div className="placeholder-box">
        <strong>진단할 텍스트가 없습니다</strong>
        <span>
          문서를 입력하면 임계치를 초과한 구조적 편향만 선별해 수정 방향을
          안내합니다.
        </span>
      </div>
    );
  }

  if (findings.length === 0) {
    return (
      <div className="diagnosis-balanced">
        <CheckCircle2 size={22} color="#059669" />
        <div>
          <strong>현재 임계치 기준으로 균형 잡힌 문서 구조입니다</strong>
          <p>
            구간 분량, 키워드 반복·쏠림, 문장 종결 리듬 모두 설정된 기준 범위
            안에 있습니다. 더 세밀하게 점검하려면 위 민감도 슬라이더를 높여
            확인해 보세요.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="diagnosis-list">
      {findings.map((finding, index) => (
        <article
          key={finding.id}
          className={`diagnosis-card severity-${finding.severity}`}
        >
          <div className="diagnosis-card-top">
            <div className="diagnosis-badges">
              <span className="diagnosis-rank tabular-nums">{index + 1}.</span>
              <span
                className={`stage-badge ${
                  finding.severity === 'critical' ? 'coral' : 'amber'
                }`}
              >
                {finding.severity === 'critical' ? '심각' : '주의'}
              </span>
              <span className="diagnosis-metric-tag">{finding.metricLabel}</span>
            </div>

            {(finding.sectionIndex !== undefined ||
              finding.keywordTerm !== undefined) && (
              <button
                type="button"
                className="diagnosis-jump-btn"
                data-keep-focus="true"
                onClick={() => onJumpToFinding(finding)}
              >
                본문 위치 보기
                <ArrowUpRight size={14} />
              </button>
            )}
          </div>

          <h3 className="diagnosis-title">
            <SectionRefText text={finding.title} />
          </h3>
          <p className="diagnosis-evidence">
            <SectionRefText text={finding.evidence} />
          </p>
          <div className="diagnosis-guide">
            <strong>수정 방향:</strong>{' '}
            <SectionRefText text={finding.revisionGuide} />
          </div>
        </article>
      ))}
    </div>
  );
}
