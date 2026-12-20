import { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  Bot,
  Check,
  Download,
  FileCheck2,
  FolderOpen,
  Pencil,
  Save,
  Trash2,
  X
} from 'lucide-react';
import {
  createAgentSkillReport,
  createDeterministicSnapshotReport,
  type AnalysisResult,
  type DiagnosisReport,
  type PresetId,
  type SkillFinding
} from '@texttilt/core';
import { SectionRefText } from './SectionRefText.js';

type ReportSourceType = 'agent_skill' | 'deterministic_snapshot';

interface ReportViewerProps {
  currentText: string;
  currentPreset: PresetId;
  currentSensitivity: number;
  currentSourceDocId: string;
  currentAnalysis: AnalysisResult | null;
  activeReport: DiagnosisReport | null;
  onChangeActiveReport: (next: DiagnosisReport | null) => void;
  onLoadReportSource: (report: DiagnosisReport) => void;
  onJumpToSkillFinding: (report: DiagnosisReport, finding: SkillFinding) => void;
}

const UNTITLED_BASE = '이름 없는 리포트';
const UNTITLED_HISTORY_KEY = 'texttilt:untitled-titles:v1';

function readUntitledHistory(): string[] {
  try {
    const raw = window.localStorage.getItem(UNTITLED_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string')
      : [];
  } catch {
    return [];
  }
}

function writeUntitledHistory(titles: string[]) {
  try {
    window.localStorage.setItem(UNTITLED_HISTORY_KEY, JSON.stringify(titles));
  } catch {
    // ignore quota errors
  }
}

function getNextUntitledName(usedTitles: string[], activeTitle?: string): string {
  const existing = new Set(usedTitles.map((t) => t.trim()));
  if (activeTitle?.trim()) existing.add(activeTitle.trim());
  if (!existing.has(UNTITLED_BASE)) return UNTITLED_BASE;
  let seq = 1;
  while (existing.has(`${UNTITLED_BASE} (${seq})`)) {
    seq += 1;
  }
  return `${UNTITLED_BASE} (${seq})`;
}

function sanitizeFilename(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '')
    .replace(/\s+/g, '-')
    .slice(0, 64);
  return cleaned || 'texttilt-report';
}

function downloadReportJson(report: DiagnosisReport) {
  const json = `${JSON.stringify(report, null, 2)}\n`;
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${sanitizeFilename(report.title)}.json`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ReportViewer({
  currentText,
  currentPreset,
  currentSensitivity,
  currentSourceDocId,
  currentAnalysis,
  activeReport,
  onChangeActiveReport,
  onLoadReportSource,
  onJumpToSkillFinding
}: ReportViewerProps) {
  const [usedUntitled, setUsedUntitled] = useState<string[]>(() =>
    typeof window !== 'undefined' ? readUntitledHistory() : []
  );

  const defaultReportName = getNextUntitledName(
    usedUntitled,
    activeReport?.title
  );

  const [draftType, setDraftType] = useState<ReportSourceType>('agent_skill');
  const [draftTitle, setDraftTitle] = useState<string>(defaultReportName);
  const [isCustomDraftTitle, setIsCustomDraftTitle] = useState(false);
  const [draftDiagnosisNote, setDraftDiagnosisNote] = useState('');

  const [isRenaming, setIsRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState('');

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!isCustomDraftTitle) {
      setDraftTitle(defaultReportName);
    }
  }, [defaultReportName, isCustomDraftTitle]);

  useEffect(() => {
    setIsRenaming(false);
    if (activeReport) {
      setRenameValue(activeReport.title);
    }
  }, [activeReport?.reportId]);

  const handleCreateReport = () => {
    if (!currentText.trim() || !currentAnalysis) return;
    const resolvedTitle = draftTitle.trim() || defaultReportName;
    const reportId = `local-${Date.now()}`;

    const report: DiagnosisReport =
      draftType === 'agent_skill'
        ? createAgentSkillReport({
            reportId,
            title: resolvedTitle,
            sourceDocumentId: currentSourceDocId,
            sourceText: currentText,
            analysis: currentAnalysis,
            customOverallDiagnosis: draftDiagnosisNote.trim() || undefined
          })
        : createDeterministicSnapshotReport({
            reportId,
            title: resolvedTitle,
            sourceDocumentId: currentSourceDocId,
            sourceText: currentText,
            analysis: currentAnalysis
          });

    onChangeActiveReport(report);

    if (
      resolvedTitle === UNTITLED_BASE ||
      /^이름 없는 리포트 \(\d+\)$/.test(resolvedTitle)
    ) {
      const nextHistory = Array.from(new Set([...usedUntitled, resolvedTitle]));
      setUsedUntitled(nextHistory);
      writeUntitledHistory(nextHistory);
    }

    const typeLabel =
      report.sourceType === 'agent_skill'
        ? 'Agent Skill 진단'
        : '결정론적 스냅샷';
    setErrorMsg(null);
    setStatusNotice(
      `[${typeLabel}] "${report.title}" 리포트가 이 기기에 저장되었습니다.`
    );
    setDraftDiagnosisNote('');
    setIsCustomDraftTitle(false);
  };

  const handleStartRename = () => {
    if (!activeReport) return;
    setRenameValue(activeReport.title);
    setIsRenaming(true);
    setErrorMsg(null);
  };

  const handleSubmitRename = () => {
    if (!activeReport) return;
    const trimmed = renameValue.trim();
    if (!trimmed) {
      setErrorMsg('리포트 이름을 비워둘 수 없습니다.');
      return;
    }

    const updated: DiagnosisReport = {
      ...activeReport,
      title: trimmed
    };
    onChangeActiveReport(updated);
    setIsRenaming(false);
    setErrorMsg(null);
    setStatusNotice(`리포트 이름이 "${updated.title}"(으)로 수정되었습니다.`);
  };

  const handleDeleteActive = () => {
    if (!activeReport) return;
    const deletedTitle = activeReport.title;
    onChangeActiveReport(null);
    setIsRenaming(false);
    setErrorMsg(null);
    setStatusNotice(`리포트 "${deletedTitle}"이(가) 이 기기에서 삭제되었습니다.`);
  };

  return (
    <div className="report-viewer">
      {/* 리포트 작성 폼: 유형 선택 + 이름 설정 (기기 로컬 저장) */}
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
                handleCreateReport();
              }
            }}
            placeholder={defaultReportName}
          />
          <button
            type="button"
            className="btn-primary-navy"
            onClick={handleCreateReport}
            disabled={!currentText.trim() || !currentAnalysis}
          >
            <Save size={15} />
            리포트 작성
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

      {statusNotice && <div className="report-notice">{statusNotice}</div>}
      {errorMsg && <div className="report-error">{errorMsg}</div>}

      {!activeReport ? (
        <div className="placeholder-box">
          <strong>표시 중인 진단 리포트가 없습니다</strong>
          <span>
            위에서 리포트를 작성하거나, 상단 <strong>분석 대상 텍스트</strong>의{' '}
            <strong>리포트 불러오기</strong>로 JSON 리포트 파일을 열어 확인할 수
            있습니다.
          </span>
        </div>
      ) : (
        <div className="report-detail">
          <div className="report-detail-header">
            <div className="report-detail-title-col">
              <div className="report-detail-badges">
                <span
                  className={`report-source-badge ${
                    activeReport.sourceType === 'agent_skill'
                      ? 'skill'
                      : 'snapshot'
                  }`}
                >
                  {activeReport.sourceType === 'agent_skill'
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
                        handleSubmitRename();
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
                    onClick={handleSubmitRename}
                  >
                    <Check size={14} />
                    저장
                  </button>
                  <button
                    type="button"
                    className="btn-clear btn-compact"
                    onClick={() => setIsRenaming(false)}
                  >
                    <X size={14} />
                    취소
                  </button>
                </div>
              ) : (
                <div className="report-title-display-row">
                  <h3 className="report-detail-title">{activeReport.title}</h3>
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

            <div className="report-detail-actions">
              <button
                type="button"
                className="btn-primary-navy btn-compact"
                onClick={() => downloadReportJson(activeReport)}
              >
                <Download size={14} />
                JSON 다운로드
              </button>

              <button
                type="button"
                className="btn-clear btn-compact"
                onClick={() => onLoadReportSource(activeReport)}
              >
                <FolderOpen size={14} />
                원문을 본문 뷰어에 열기
              </button>

              <button
                type="button"
                className="btn-danger-outline btn-compact"
                onClick={handleDeleteActive}
              >
                <Trash2 size={14} />
                삭제
              </button>
            </div>
          </div>

          <div className="report-overall-box">
            <strong>종합 구조 진단 요약</strong>
            <p>
              <SectionRefText text={activeReport.overallDiagnosis} />
            </p>
          </div>

          <div className="diagnosis-list">
            {activeReport.findings.map((finding, idx) => (
              <article
                key={`${activeReport.reportId}-f-${idx}`}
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
                        onJumpToSkillFinding(activeReport, finding)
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
    </div>
  );
}
