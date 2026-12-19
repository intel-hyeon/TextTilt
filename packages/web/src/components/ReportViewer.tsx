import { useCallback, useEffect, useState } from 'react';
import {
  ArrowUpRight,
  Bot,
  FileCheck2,
  FolderOpen,
  RefreshCw,
  Save,
  ShieldCheck
} from 'lucide-react';
import type {
  AnalysisResult,
  DiagnosisReport,
  DiagnosisReportSummary,
  PresetId,
  SkillFinding
} from '@texttilt/core';

interface ReportViewerProps {
  currentText: string;
  currentPreset: PresetId;
  currentSensitivity: number;
  currentSourceDocId: string;
  currentTitle: string;
  currentAnalysis: AnalysisResult | null;
  onLoadReportSource: (report: DiagnosisReport) => void;
  onJumpToSkillFinding: (report: DiagnosisReport, finding: SkillFinding) => void;
}

function formatDateTime(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleString('ko-KR', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return iso;
  }
}

export function ReportViewer({
  currentText,
  currentPreset,
  currentSensitivity,
  currentSourceDocId,
  currentTitle,
  currentAnalysis,
  onLoadReportSource,
  onJumpToSkillFinding
}: ReportViewerProps) {
  const [reports, setReports] = useState<DiagnosisReportSummary[]>([]);
  const [selectedReport, setSelectedReport] = useState<DiagnosisReport | null>(
    null
  );
  const [loadingList, setLoadingList] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  const loadReportDetail = useCallback(async (reportId: string) => {
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/reports/${encodeURIComponent(reportId)}`, {
        cache: 'no-store'
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const detail = (await res.json()) as DiagnosisReport;
      setSelectedReport(detail);
    } catch {
      setErrorMsg('리포트 상세 내용을 불러오지 못했습니다.');
    }
  }, []);

  const fetchReports = useCallback(
    async (autoSelectId?: string) => {
      setLoadingList(true);
      setErrorMsg(null);
      try {
        const res = await fetch('/api/reports', { cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as { reports: DiagnosisReportSummary[] };
        setReports(data.reports);

        if (autoSelectId) {
          await loadReportDetail(autoSelectId);
        } else if (data.reports.length > 0) {
          setSelectedReport((prev) => {
            if (prev && data.reports.some((r) => r.reportId === prev.reportId)) {
              return prev;
            }
            void loadReportDetail(data.reports[0].reportId);
            return prev;
          });
        }
      } catch {
        setErrorMsg('저장된 리포트 목록을 불러오지 못했습니다.');
      } finally {
        setLoadingList(false);
      }
    },
    [loadReportDetail]
  );

  useEffect(() => {
    void fetchReports();
  }, [fetchReports]);

  const handleSaveSnapshot = async () => {
    if (!currentText.trim() || !currentAnalysis) return;
    setSaving(true);
    setErrorMsg(null);
    setSaveNotice(null);
    try {
      const res = await fetch('/api/reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: currentTitle || '직접 입력 분석 스냅샷',
          sourceDocumentId: currentSourceDocId,
          sourceType: 'deterministic_snapshot',
          sourceText: currentText,
          preset: currentPreset,
          sensitivity: currentSensitivity
        })
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const saved = (await res.json()) as DiagnosisReport;
      setSaveNotice(`리포트 "${saved.reportId}"가 data/reports/에 저장되었습니다.`);
      await fetchReports(saved.reportId);
    } catch {
      setErrorMsg('현재 분석 리포트를 저장하지 못했습니다.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="report-viewer">
      <div className="report-actions-bar">
        <button
          type="button"
          className="btn-primary-navy"
          onClick={() => void handleSaveSnapshot()}
          disabled={saving || !currentText.trim() || !currentAnalysis}
        >
          <Save size={15} />
          {saving ? '저장 중...' : '현재 분석 리포트 저장'}
        </button>

        <button
          type="button"
          className="btn-clear"
          onClick={() => void fetchReports()}
          disabled={loadingList}
        >
          <RefreshCw size={14} />
          {loadingList ? '불러오는 중...' : 'MCP 리포트 새로고침'}
        </button>
      </div>

      {saveNotice && <div className="report-notice">{saveNotice}</div>}
      {errorMsg && <div className="report-error">{errorMsg}</div>}

      {reports.length === 0 ? (
        <div className="placeholder-box">
          <strong>저장된 리포트가 아직 없습니다</strong>
          <span>
            위 버튼으로 현재 분석 스냅샷을 저장하거나, MCP 서버의{' '}
            <code>save_diagnosis_report</code> 도구로 Agent Skill 진단 결과를
            저장하면 이곳에 표시됩니다.
          </span>
        </div>
      ) : (
        <>
          <div className="report-list" role="list" aria-label="저장된 진단 리포트 목록">
            {reports.map((item) => {
              const isSelected = selectedReport?.reportId === item.reportId;
              return (
                <button
                  key={item.reportId}
                  type="button"
                  role="listitem"
                  className={`report-list-item ${isSelected ? 'selected' : ''}`}
                  onClick={() => void loadReportDetail(item.reportId)}
                >
                  <div className="report-item-top">
                    <span
                      className={`report-source-badge ${
                        item.sourceType === 'agent_skill' ? 'skill' : 'snapshot'
                      }`}
                    >
                      {item.sourceType === 'agent_skill' ? (
                        <>
                          <Bot size={13} />
                          Agent Skill 진단
                        </>
                      ) : (
                        <>
                          <FileCheck2 size={13} />
                          결정론적 스냅샷
                        </>
                      )}
                    </span>
                    <span className="report-item-score tabular-nums">
                      {item.overallTiltScore.toFixed(1)}점 ({item.grade})
                    </span>
                  </div>

                  <strong className="report-item-title">{item.title}</strong>

                  <div className="report-item-meta tabular-nums">
                    <span>원본: {item.sourceDocumentId}</span>
                    <span>진단 {item.findingCount}건</span>
                    <span>{formatDateTime(item.createdAt)}</span>
                  </div>
                </button>
              );
            })}
          </div>

          {selectedReport && (
            <div className="report-detail">
              <div className="report-detail-header">
                <div>
                  <div className="report-detail-badges">
                    <span
                      className={`report-source-badge ${
                        selectedReport.sourceType === 'agent_skill'
                          ? 'skill'
                          : 'snapshot'
                      }`}
                    >
                      {selectedReport.sourceType === 'agent_skill'
                        ? 'Agent Skill (texttilt-diagnose)'
                        : '결정론적 스냅샷'}
                    </span>
                    <span className="preserve-badge">
                      <ShieldCheck size={13} />
                      원문 전체 대필 금지 준수
                    </span>
                  </div>
                  <h3 className="report-detail-title">{selectedReport.title}</h3>
                </div>

                <button
                  type="button"
                  className="btn-clear"
                  onClick={() => onLoadReportSource(selectedReport)}
                >
                  <FolderOpen size={14} />
                  원문을 형광펜 뷰어에 열기
                </button>
              </div>

              <div className="report-overall-box">
                <strong>종합 구조 진단 요약</strong>
                <p>{selectedReport.overallDiagnosis}</p>
              </div>

              <div className="diagnosis-list">
                {selectedReport.findings.map((finding, idx) => (
                  <article
                    key={`${selectedReport.reportId}-f-${idx}`}
                    className={`diagnosis-card severity-${finding.severity}`}
                  >
                    <div className="diagnosis-card-top">
                      <div className="diagnosis-badges">
                        <span className="diagnosis-rank tabular-nums">
                          #{idx + 1}
                        </span>
                        <span
                          className={`stage-badge ${
                            finding.severity === 'critical' ? 'coral' : 'amber'
                          }`}
                        >
                          {finding.severity === 'critical' ? '심각' : '주의'}
                        </span>
                        <span className="diagnosis-metric-tag">
                          {finding.metricLabel}
                        </span>
                      </div>

                      {(finding.sectionIndex !== undefined ||
                        finding.keywordTerm !== undefined) && (
                        <button
                          type="button"
                          className="diagnosis-jump-btn"
                          onClick={() =>
                            onJumpToSkillFinding(selectedReport, finding)
                          }
                        >
                          본문 위치 보기
                          <ArrowUpRight size={14} />
                        </button>
                      )}
                    </div>

                    <p className="diagnosis-evidence">
                      <strong>지표 근거:</strong> {finding.metricEvidence}
                    </p>
                    <div className="diagnosis-guide">
                      <strong>개선 가이드:</strong> {finding.revisionGuide}
                    </div>
                  </article>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
