import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Bot,
  Check,
  FileCheck2,
  FolderOpen,
  Pencil,
  RefreshCw,
  Save,
  Trash2,
  X
} from 'lucide-react';
import type {
  AnalysisResult,
  DiagnosisReport,
  DiagnosisReportSummary,
  PresetId,
  SkillFinding
} from '@texttilt/core';
import { SectionRefText } from './SectionRefText.js';

type ReportSourceType = 'agent_skill' | 'deterministic_snapshot';

interface ReportViewerProps {
  currentText: string;
  currentPreset: PresetId;
  currentSensitivity: number;
  currentSourceDocId: string;
  currentAnalysis: AnalysisResult | null;
  onLoadReportSource: (report: DiagnosisReport) => void;
  onJumpToSkillFinding: (report: DiagnosisReport, finding: SkillFinding) => void;
}

const UNTITLED_BASE = '이름 없는 리포트';

function getNextUntitledReportName(reports: DiagnosisReportSummary[]): string {
  const existingTitles = new Set(reports.map((r) => r.title.trim()));
  if (!existingTitles.has(UNTITLED_BASE)) {
    return UNTITLED_BASE;
  }
  let index = 1;
  while (existingTitles.has(`${UNTITLED_BASE} (${index})`)) {
    index += 1;
  }
  return `${UNTITLED_BASE} (${index})`;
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
  currentAnalysis,
  onLoadReportSource,
  onJumpToSkillFinding
}: ReportViewerProps) {
  const [reports, setReports] = useState<DiagnosisReportSummary[]>([]);
  const [selectedReport, setSelectedReport] = useState<DiagnosisReport | null>(
    null
  );
  const [loadingList, setLoadingList] = useState(false);

  // 리포트 작성 상태 (유형 선택 + 기본 이름 자동 부여)
  const defaultReportName = getNextUntitledReportName(reports);
  const [draftType, setDraftType] = useState<ReportSourceType>('agent_skill');
  const [draftTitle, setDraftTitle] = useState<string>(UNTITLED_BASE);
  const [isCustomDraftTitle, setIsCustomDraftTitle] = useState(false);
  const [draftDiagnosisNote, setDraftDiagnosisNote] = useState('');
  const [saving, setSaving] = useState(false);

  // 저장된 리포트 이름 수정 상태
  const [isRenaming, setIsRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const [renaming, setRenaming] = useState(false);

  // 삭제 상태
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);
  const [deletingAll, setDeletingAll] = useState(false);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  // 사용자가 이름을 직접 고치지 않았다면 "이름 없는 리포트", "이름 없는 리포트 (1)"... 자동 동기화
  useEffect(() => {
    if (!isCustomDraftTitle) {
      setDraftTitle(defaultReportName);
    }
  }, [defaultReportName, isCustomDraftTitle]);

  const loadReportDetail = useCallback(async (reportId: string) => {
    setErrorMsg(null);
    setIsRenaming(false);
    try {
      const res = await fetch(`/api/reports/${encodeURIComponent(reportId)}`, {
        cache: 'no-store'
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const detail = (await res.json()) as DiagnosisReport;
      setSelectedReport(detail);
      setRenameValue(detail.title);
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

        if (data.reports.length === 0) {
          setSelectedReport(null);
          setConfirmDeleteAll(false);
          setIsRenaming(false);
          return;
        }

        if (autoSelectId) {
          await loadReportDetail(autoSelectId);
        } else {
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

  const handleSaveReport = async () => {
    if (!currentText.trim() || !currentAnalysis) return;
    const resolvedTitle = draftTitle.trim() || defaultReportName;

    setSaving(true);
    setErrorMsg(null);
    setStatusNotice(null);
    setConfirmDeleteAll(false);
    try {
      const res = await fetch('/api/reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: resolvedTitle,
          sourceDocumentId: currentSourceDocId,
          sourceType: draftType,
          sourceText: currentText,
          preset: currentPreset,
          sensitivity: currentSensitivity,
          overallDiagnosis:
            draftType === 'agent_skill' && draftDiagnosisNote.trim()
              ? draftDiagnosisNote.trim()
              : undefined
        })
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const saved = (await res.json()) as DiagnosisReport;
      const typeLabel =
        saved.sourceType === 'agent_skill'
          ? 'Agent Skill 진단'
          : '결정론적 스냅샷';
      setStatusNotice(`[${typeLabel}] "${saved.title}" 리포트가 저장되었습니다.`);
      setDraftDiagnosisNote('');
      setIsCustomDraftTitle(false);
      await fetchReports(saved.reportId);
    } catch {
      setErrorMsg('현재 분석 리포트를 저장하지 못했습니다.');
    } finally {
      setSaving(false);
    }
  };

  const handleStartRename = () => {
    if (!selectedReport) return;
    setRenameValue(selectedReport.title);
    setIsRenaming(true);
    setErrorMsg(null);
  };

  const handleSubmitRename = async () => {
    if (!selectedReport) return;
    const trimmed = renameValue.trim();
    if (!trimmed) {
      setErrorMsg('리포트 이름을 비워둘 수 없습니다.');
      return;
    }

    setRenaming(true);
    setErrorMsg(null);
    setStatusNotice(null);
    try {
      const res = await fetch(
        `/api/reports/${encodeURIComponent(selectedReport.reportId)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title: trimmed })
        }
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const updated = (await res.json()) as DiagnosisReport;
      setSelectedReport(updated);
      setReports((prev) =>
        prev.map((item) =>
          item.reportId === updated.reportId
            ? { ...item, title: updated.title }
            : item
        )
      );
      setIsRenaming(false);
      setStatusNotice(`리포트 이름이 "${updated.title}"(으)로 수정되었습니다.`);
    } catch {
      setErrorMsg('리포트 이름을 수정하지 못했습니다.');
    } finally {
      setRenaming(false);
    }
  };

  const handleDeleteOne = async (reportId: string, title: string) => {
    setDeletingId(reportId);
    setErrorMsg(null);
    setStatusNotice(null);
    setConfirmDeleteAll(false);
    try {
      const res = await fetch(`/api/reports/${encodeURIComponent(reportId)}`, {
        method: 'DELETE'
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setStatusNotice(`리포트 "${title}"이(가) 삭제되었습니다.`);
      if (selectedReport?.reportId === reportId) {
        setSelectedReport(null);
        setIsRenaming(false);
      }
      await fetchReports();
    } catch {
      setErrorMsg('리포트를 삭제하지 못했습니다.');
    } finally {
      setDeletingId(null);
    }
  };

  const handleDeleteAll = async () => {
    setDeletingAll(true);
    setErrorMsg(null);
    setStatusNotice(null);
    try {
      const res = await fetch('/api/reports', { method: 'DELETE' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { deletedCount: number };
      setConfirmDeleteAll(false);
      setSelectedReport(null);
      setIsRenaming(false);
      setReports([]);
      setStatusNotice(`저장된 리포트 ${data.deletedCount}건을 모두 삭제했습니다.`);
    } catch {
      setErrorMsg('리포트 전체 삭제 중 오류가 발생했습니다.');
    } finally {
      setDeletingAll(false);
    }
  };

  return (
    <div className="report-viewer">
      {/* 리포트 작성 폼: 유형 선택 + 이름 설정 */}
      <div className="report-composer">
        <div className="report-composer-row">
          <div
            className="report-type-toggle"
            role="group"
            aria-label="작성할 리포트 유형 선택"
          >
            <button
              type="button"
              className={`report-type-btn ${draftType === 'agent_skill' ? 'active' : ''}`}
              onClick={() => setDraftType('agent_skill')}
            >
              <Bot size={15} />
              Agent Skill 진단
            </button>
            <button
              type="button"
              className={`report-type-btn ${draftType === 'deterministic_snapshot' ? 'active' : ''}`}
              onClick={() => setDraftType('deterministic_snapshot')}
            >
              <FileCheck2 size={15} />
              결정론적 스냅샷
            </button>
          </div>
        </div>

        <div className="report-name-row">
          <label htmlFor="report-title-input" className="sr-only">
            리포트 이름
          </label>
          <input
            id="report-title-input"
            type="text"
            className="report-title-input"
            value={draftTitle}
            onChange={(e) => {
              setDraftTitle(e.target.value);
              setIsCustomDraftTitle(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleSaveReport();
              }
            }}
            placeholder={defaultReportName}
          />
          <button
            type="button"
            className="btn-primary-navy"
            onClick={() => void handleSaveReport()}
            disabled={saving || !currentText.trim() || !currentAnalysis}
          >
            <Save size={15} />
            {saving ? '작성 중...' : '리포트 작성'}
          </button>
        </div>

        {draftType === 'agent_skill' && (
          <input
            type="text"
            className="report-note-input"
            value={draftDiagnosisNote}
            onChange={(e) => setDraftDiagnosisNote(e.target.value)}
            placeholder="종합 진단 요약 메모(비워두면 자동 생성)"
          />
        )}
      </div>

      {/* 목록 관리 액션 바 */}
      <div className="report-actions-bar">
        <button
          type="button"
          className="btn-clear"
          onClick={() => void fetchReports()}
          disabled={loadingList}
        >
          <RefreshCw size={14} />
          {loadingList ? '불러오는 중...' : 'MCP 리포트 새로고침'}
        </button>

        <button
          type="button"
          className="btn-danger-outline"
          onClick={() => {
            setStatusNotice(null);
            setConfirmDeleteAll(true);
          }}
          disabled={reports.length === 0 || deletingAll}
        >
          <Trash2 size={14} />
          전체 삭제
        </button>
      </div>

      {confirmDeleteAll && (
        <div
          className="delete-confirm-banner"
          role="alertdialog"
          aria-label="리포트 전체 삭제 경고"
        >
          <div className="delete-confirm-text">
            <AlertTriangle size={18} color="#e11d48" />
            <div>
              <strong>
                저장된 리포트 {reports.length}건을 모두 삭제하시겠습니까?
              </strong>
              <p>삭제한 리포트 파일은 복구할 수 없습니다.</p>
            </div>
          </div>
          <div className="delete-confirm-actions">
            <button
              type="button"
              className="btn-clear"
              onClick={() => setConfirmDeleteAll(false)}
              disabled={deletingAll}
            >
              취소
            </button>
            <button
              type="button"
              className="btn-danger-solid"
              onClick={() => void handleDeleteAll()}
              disabled={deletingAll}
            >
              <Trash2 size={14} />
              {deletingAll ? '삭제 중...' : '전체 삭제 실행'}
            </button>
          </div>
        </div>
      )}

      {statusNotice && <div className="report-notice">{statusNotice}</div>}
      {errorMsg && <div className="report-error">{errorMsg}</div>}

      {reports.length === 0 ? (
        <div className="placeholder-box">
          <strong>저장된 리포트가 아직 없습니다</strong>
          <span>
            위 작성 패널에서 유형과 이름을 지정해 리포트를 저장하거나, MCP
            서버의 <code>save_diagnosis_report</code> 도구로 저장하면 이곳에
            표시됩니다.
          </span>
        </div>
      ) : (
        <>
          <div
            className="report-list"
            role="list"
            aria-label="저장된 진단 리포트 목록"
          >
            {reports.map((item) => {
              const isSelected = selectedReport?.reportId === item.reportId;
              const isDeleting = deletingId === item.reportId;
              return (
                <div
                  key={item.reportId}
                  role="listitem"
                  className={`report-list-row ${isSelected ? 'selected' : ''}`}
                >
                  <button
                    type="button"
                    className="report-list-select"
                    onClick={() => void loadReportDetail(item.reportId)}
                  >
                    <div className="report-item-top">
                      <span
                        className={`report-source-badge ${
                          item.sourceType === 'agent_skill'
                            ? 'skill'
                            : 'snapshot'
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

                  <button
                    type="button"
                    className="report-delete-btn"
                    onClick={() => void handleDeleteOne(item.reportId, item.title)}
                    disabled={isDeleting || deletingAll}
                    aria-label={`${item.title} 삭제`}
                    title="이 리포트 삭제"
                  >
                    <Trash2 size={15} />
                    <span>{isDeleting ? '삭제 중' : '삭제'}</span>
                  </button>
                </div>
              );
            })}
          </div>

          {selectedReport && (
            <div className="report-detail">
              <div className="report-detail-header">
                <div className="report-detail-title-col">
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
                  </div>

                  {isRenaming ? (
                    <div className="rename-inline-form">
                      <input
                        type="text"
                        className="rename-input"
                        value={renameValue}
                        onChange={(e) => setRenameValue(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void handleSubmitRename();
                          } else if (e.key === 'Escape') {
                            setIsRenaming(false);
                          }
                        }}
                        aria-label="새 리포트 이름"
                        autoFocus
                      />
                      <button
                        type="button"
                        className="btn-primary-navy btn-compact"
                        onClick={() => void handleSubmitRename()}
                        disabled={renaming}
                      >
                        <Check size={14} />
                        저장
                      </button>
                      <button
                        type="button"
                        className="btn-clear btn-compact"
                        onClick={() => setIsRenaming(false)}
                        disabled={renaming}
                      >
                        <X size={14} />
                        취소
                      </button>
                    </div>
                  ) : (
                    <div className="report-title-display-row">
                      <h3 className="report-detail-title">
                        {selectedReport.title}
                      </h3>
                      <button
                        type="button"
                        className="btn-rename-inline"
                        onClick={handleStartRename}
                        title="리포트 이름 수정"
                      >
                        <Pencil size={13} />
                        이름 수정
                      </button>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  className="btn-clear"
                  onClick={() => onLoadReportSource(selectedReport)}
                >
                  <FolderOpen size={14} />
                  원문을 본문 뷰어에 열기
                </button>
              </div>

              <div className="report-overall-box">
                <strong>종합 구조 진단 요약</strong>
                <p>
                  <SectionRefText text={selectedReport.overallDiagnosis} />
                </p>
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
                          {idx + 1}.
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
                          data-keep-focus="true"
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
                      <strong>지표 근거:</strong>{' '}
                      <SectionRefText text={finding.metricEvidence} />
                    </p>
                    <div className="diagnosis-guide">
                      <strong>개선 가이드:</strong>{' '}
                      <SectionRefText text={finding.revisionGuide} />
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
