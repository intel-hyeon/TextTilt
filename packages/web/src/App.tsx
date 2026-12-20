import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bot,
  FileText,
  FolderOpen,
  Grid2x2,
  Highlighter,
  RefreshCw,
  Scale,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Trash2,
  Upload,
  Wifi
} from 'lucide-react';
import {
  PRESET_DEFINITIONS,
  PRESET_LIST,
  SAMPLE_DOCUMENTS,
  getBasicTextStats,
  resolveThresholds,
  validateDiagnosisReportJson,
  type AnalysisResult,
  type DeterministicFinding,
  type DiagnosisReport,
  type HealthResponse,
  type LocalDocumentDetail,
  type LocalDocumentMeta,
  type PresetId,
  type SeverityLevel,
  type SkillFinding
} from '@texttilt/core';
import { BasicDiagnosisPanel } from './components/BasicDiagnosisPanel.js';
import { HighlightViewer } from './components/HighlightViewer.js';
import { KeywordHeatmap } from './components/KeywordHeatmap.js';
import { ReportViewer } from './components/ReportViewer.js';
import { SectionSkewChart } from './components/SectionSkewChart.js';

type MobileTab = 'input' | 'metrics' | 'document';
type ServerStatus = 'checking' | 'online' | 'offline';

function severityLabel(level: SeverityLevel): string {
  if (level === 'critical') return '심각';
  if (level === 'warning') return '주의';
  return '균형';
}

function severityBadgeClass(level: SeverityLevel): string {
  if (level === 'critical') return 'coral';
  if (level === 'warning') return 'amber';
  return 'emerald';
}

function severityAccentClass(level: SeverityLevel): string {
  if (level === 'critical') return 'accent-coral';
  if (level === 'warning') return 'accent-amber';
  return 'accent-emerald';
}

function sensitivityLabel(value: number): string {
  if (value >= 70) return `엄격 (${value})`;
  if (value <= 30) return `관대 (${value})`;
  return `표준 (${value})`;
}

const LOCAL_REPORT_STORAGE_KEY = 'texttilt:active-report:v1';

function readStoredActiveReport(): DiagnosisReport | null {
  try {
    const raw = window.localStorage.getItem(LOCAL_REPORT_STORAGE_KEY);
    if (!raw) return null;
    const validated = validateDiagnosisReportJson(JSON.parse(raw));
    return validated.ok ? validated.report : null;
  } catch {
    return null;
  }
}

export function App() {
  const [activeTab, setActiveTab] = useState<MobileTab>('input');
  const [selectedSampleId, setSelectedSampleId] = useState<string | null>(null);
  const [text, setText] = useState<string>('');
  const [preset, setPreset] = useState<PresetId>('proposal');
  const [sensitivity, setSensitivity] = useState<number>(50);

  const [activeReport, setActiveReport] = useState<DiagnosisReport | null>(() =>
    typeof window !== 'undefined' ? readStoredActiveReport() : null
  );
  const [importErrorFile, setImportErrorFile] = useState<string | null>(null);
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const reportFileInputRef = useRef<HTMLInputElement | null>(null);

  const [serverStatus, setServerStatus] = useState<ServerStatus>('checking');
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [showServerDrawer, setShowServerDrawer] = useState(false);

  const [analysis, setAnalysis] = useState<AnalysisResult | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);

  const [focusedSectionIndex, setFocusedSectionIndex] = useState<number | null>(
    null
  );
  const [focusedKeyword, setFocusedKeyword] = useState<string | null>(null);

  const [localDocs, setLocalDocs] = useState<LocalDocumentMeta[]>([]);
  const [activeLocalDocId, setActiveLocalDocId] = useState<string | null>(null);

  const checkServerHealth = useCallback(async () => {
    setServerStatus('checking');
    try {
      const response = await fetch('/api/health', { cache: 'no-store' });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const data = (await response.json()) as HealthResponse;
      setHealth(data);
      setServerStatus('online');
    } catch {
      setHealth(null);
      setServerStatus('offline');
    }
  }, []);

  useEffect(() => {
    void checkServerHealth();
  }, [checkServerHealth]);

  const fetchLocalDocs = useCallback(async () => {
    try {
      const response = await fetch('/api/documents', { cache: 'no-store' });
      if (!response.ok) return;
      const data = (await response.json()) as { documents: LocalDocumentMeta[] };
      setLocalDocs(data.documents);
    } catch {
      // ignore if server offline
    }
  }, []);

  useEffect(() => {
    void fetchLocalDocs();
  }, [fetchLocalDocs]);

  const runAnalysis = useCallback(
    async (
      targetText: string,
      targetPreset: PresetId,
      targetSensitivity: number,
      signal?: AbortSignal
    ) => {
      setAnalyzing(true);
      setAnalyzeError(null);
      try {
        const response = await fetch('/api/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: targetText,
            preset: targetPreset,
            sensitivity: targetSensitivity
          }),
          signal
        });
        if (!response.ok) {
          throw new Error(`분석 API 오류 (HTTP ${response.status})`);
        }
        const data = (await response.json()) as AnalysisResult;
        setAnalysis(data);
      } catch (error) {
        if ((error as Error).name === 'AbortError') return;
        setAnalyzeError(
          '로컬 API 서버(/api/analyze)와 통신하지 못했습니다. 서버 실행 상태를 확인해 주세요.'
        );
      } finally {
        if (!signal?.aborted) {
          setAnalyzing(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void runAnalysis(text, preset, sensitivity, controller.signal);
    }, 150);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [text, preset, sensitivity, runAnalysis]);

  const scrollToSection = useCallback((sectionIndex: number) => {
    setActiveTab('document');
    window.setTimeout(() => {
      const target = document.getElementById(`tilt-section-${sectionIndex}`);
      target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 40);
  }, []);

  const handleSelectSectionFromChart = useCallback(
    (sectionIndex: number) => {
      setFocusedSectionIndex(sectionIndex);
      setFocusedKeyword(null);
      scrollToSection(sectionIndex);
    },
    [scrollToSection]
  );

  const handleSelectKeywordCell = useCallback(
    (keywordTerm: string, sectionIndex: number) => {
      setFocusedKeyword(keywordTerm);
      setFocusedSectionIndex(sectionIndex);
      scrollToSection(sectionIndex);
    },
    [scrollToSection]
  );

  const handleJumpToFinding = useCallback(
    (finding: DeterministicFinding) => {
      setFocusedKeyword(finding.keywordTerm ?? null);
      if (finding.sectionIndex !== undefined) {
        setFocusedSectionIndex(finding.sectionIndex);
        scrollToSection(finding.sectionIndex);
      } else {
        setActiveTab('document');
      }
    },
    [scrollToSection]
  );

  const handleClearFocus = useCallback(() => {
    setFocusedSectionIndex(null);
    setFocusedKeyword(null);
  }, []);

  // PC 외부 클릭 및 모바일 스크롤 외 터치 시 키워드/구간 포커스 자동 해제 (6-5)
  useEffect(() => {
    if (focusedSectionIndex === null && focusedKeyword === null) return;

    const isInsideKeepFocus = (target: EventTarget | null): boolean => {
      if (!(target instanceof Element)) return false;
      return target.closest('[data-keep-focus="true"]') !== null;
    };

    let touchStartX = 0;
    let touchStartY = 0;
    let touchTracking = false;
    let handledByTouch = false;

    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) {
        touchTracking = false;
        return;
      }
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
      touchTracking = true;
    };

    const handleTouchEnd = (e: TouchEvent) => {
      if (!touchTracking || e.changedTouches.length === 0) return;
      touchTracking = false;
      const dx = e.changedTouches[0].clientX - touchStartX;
      const dy = e.changedTouches[0].clientY - touchStartY;
      if (Math.hypot(dx, dy) >= 10) return;
      if (!isInsideKeepFocus(e.target)) {
        handledByTouch = true;
        handleClearFocus();
        window.setTimeout(() => {
          handledByTouch = false;
        }, 350);
      }
    };

    const handleClick = (e: MouseEvent) => {
      if (handledByTouch) return;
      if (!isInsideKeepFocus(e.target)) {
        handleClearFocus();
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleClearFocus();
      }
    };

    document.addEventListener('touchstart', handleTouchStart, { passive: true });
    document.addEventListener('touchend', handleTouchEnd, { passive: true });
    document.addEventListener('click', handleClick);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('touchstart', handleTouchStart);
      document.removeEventListener('touchend', handleTouchEnd);
      document.removeEventListener('click', handleClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [focusedSectionIndex, focusedKeyword, handleClearFocus]);

  const stats = useMemo(() => getBasicTextStats(text), [text]);
  const previewThresholds = useMemo(
    () => resolveThresholds(preset, sensitivity),
    [preset, sensitivity]
  );

  const selectedSample = useMemo(
    () => SAMPLE_DOCUMENTS.find((doc) => doc.id === selectedSampleId) ?? null,
    [selectedSampleId]
  );

  const handleSelectSample = (sampleId: string) => {
    const sample = SAMPLE_DOCUMENTS.find((doc) => doc.id === sampleId);
    if (!sample) return;
    setSelectedSampleId(sample.id);
    setActiveLocalDocId(null);
    setPreset(sample.preset);
    setText(sample.content);
    setFocusedSectionIndex(null);
    setFocusedKeyword(null);
  };

  const handleLoadLocalDoc = async (docId: string) => {
    try {
      const response = await fetch(`/api/documents/${encodeURIComponent(docId)}`, {
        cache: 'no-store'
      });
      if (!response.ok) return;
      const detail = (await response.json()) as LocalDocumentDetail;
      setSelectedSampleId(null);
      setActiveLocalDocId(detail.id);
      if (detail.filename.includes('speech')) setPreset('speech');
      else if (detail.filename.includes('report')) setPreset('report');
      else setPreset('proposal');
      setText(detail.content);
      setFocusedSectionIndex(null);
      setFocusedKeyword(null);
    } catch {
      // ignore
    }
  };

  const handleChangeActiveReport = useCallback(
    (next: DiagnosisReport | null) => {
      setActiveReport(next);
      try {
        if (next) {
          window.localStorage.setItem(
            LOCAL_REPORT_STORAGE_KEY,
            JSON.stringify(next)
          );
        } else {
          window.localStorage.removeItem(LOCAL_REPORT_STORAGE_KEY);
        }
      } catch {
        // ignore storage quota errors
      }
    },
    []
  );

  const handleImportReportFile = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (!file) return;

      setImportNotice(null);
      try {
        const rawText = await file.text();
        const parsed: unknown = JSON.parse(rawText);
        const validated = validateDiagnosisReportJson(parsed);
        if (!validated.ok) {
          setImportErrorFile(file.name);
          return;
        }

        const report = validated.report;
        handleChangeActiveReport(report);
        setSelectedSampleId(null);
        setActiveLocalDocId(null);
        setPreset(report.preset);
        setSensitivity(report.sensitivity);
        setText(report.sourceText);
        setFocusedSectionIndex(null);
        setFocusedKeyword(null);
        setImportNotice(`"${report.title}" 리포트를 불러왔습니다.`);
      } catch {
        setImportErrorFile(file.name);
      }
    },
    [handleChangeActiveReport]
  );

  const handleLoadReportSource = useCallback((report: DiagnosisReport) => {
    setSelectedSampleId(null);
    setActiveLocalDocId(report.sourceDocumentId);
    setPreset(report.preset);
    setSensitivity(report.sensitivity);
    setText(report.sourceText);
    setFocusedSectionIndex(null);
    setFocusedKeyword(null);
    setActiveTab('document');
  }, []);

  const handleJumpToSkillFinding = useCallback(
    (report: DiagnosisReport, finding: SkillFinding) => {
      if (text !== report.sourceText) {
        setSelectedSampleId(null);
        setActiveLocalDocId(report.sourceDocumentId);
        setPreset(report.preset);
        setSensitivity(report.sensitivity);
        setText(report.sourceText);
      }
      setFocusedKeyword(finding.keywordTerm ?? null);
      if (finding.sectionIndex !== undefined) {
        setFocusedSectionIndex(finding.sectionIndex);
        scrollToSection(finding.sectionIndex);
      } else {
        setActiveTab('document');
      }
    },
    [scrollToSection, text]
  );

  const handleTextChange = (nextValue: string) => {
    setText(nextValue);
    setSelectedSampleId(null);
    setActiveLocalDocId(null);
  };

  const handleClear = () => {
    setText('');
    setSelectedSampleId(null);
    setActiveLocalDocId(null);
    setFocusedSectionIndex(null);
    setFocusedKeyword(null);
  };

  const statusLabel =
    serverStatus === 'online'
      ? '로컬 서버 연결됨'
      : serverStatus === 'checking'
        ? '서버 확인 중...'
        : '로컬 서버 오프라인';

  const currentOriginHint =
    typeof window !== 'undefined'
      ? window.location.origin
      : 'http://localhost:5173';

  const activeThresholds = analysis?.thresholds ?? previewThresholds;

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="header-inner">
          <div className="brand">
            <div className="brand-mark" aria-hidden="true">
              <Scale size={20} />
            </div>
            <div className="brand-text">
              <h1 className="brand-title">TextTilt</h1>
              <span className="brand-subtitle">
                결정론적 문서 기울기 · 반복 구조 진단 워크스페이스
              </span>
            </div>
          </div>

          <button
            type="button"
            className="server-pill"
            onClick={() => setShowServerDrawer((prev) => !prev)}
            aria-expanded={showServerDrawer}
          >
            <span className={`status-dot ${serverStatus}`} />
            <span>{statusLabel}</span>
          </button>
        </div>

        {showServerDrawer && (
          <div className="server-drawer">
            <div className="server-drawer-inner">
              <div className="server-drawer-row">
                <span>
                  <Wifi
                    size={15}
                    style={{ verticalAlign: 'middle', marginRight: 6 }}
                  />
                  {serverStatus === 'online' && health
                    ? `${health.service} (포트 ${health.port}) 정상 응답 중`
                    : '로컬 API 서버(포트 4000)에 연결할 수 없습니다. 터미널에서 npm run dev를 실행해 주세요.'}
                </span>
                <button
                  type="button"
                  className="btn-ghost-dark"
                  onClick={() => void checkServerHealth()}
                >
                  <RefreshCw size={14} />
                  다시 확인
                </button>
              </div>
              <div className="server-drawer-row">
                <span style={{ color: '#94a3b8' }}>
                  <Smartphone
                    size={14}
                    style={{ verticalAlign: 'middle', marginRight: 5 }}
                  />
                  현재 접속: {currentOriginHint}
                </span>
                {health && health.lanUrls.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    {health.lanUrls.map((lanUrl) => {
                      const webLanUrl = lanUrl.replace(
                        `:${health.port}`,
                        ':5173'
                      );
                      return (
                        <span key={lanUrl} className="lan-chip">
                          모바일 LAN: {webLanUrl}
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </header>

      {/* Mobile-first tab navigation (auto-hidden on >= 768px) */}
      <nav
        className="mobile-nav"
        aria-label="모바일 워크스페이스 탭"
        data-keep-focus="true"
      >
        <div className="mobile-tabs">
          <button
            type="button"
            className={`mobile-tab ${activeTab === 'input' ? 'active' : ''}`}
            onClick={() => setActiveTab('input')}
          >
            <FileText size={16} />
            입력
          </button>
          <button
            type="button"
            className={`mobile-tab ${activeTab === 'metrics' ? 'active' : ''}`}
            onClick={() => setActiveTab('metrics')}
          >
            <BarChart3 size={16} />
            지표·차트
          </button>
          <button
            type="button"
            className={`mobile-tab ${activeTab === 'document' ? 'active' : ''}`}
            onClick={() => setActiveTab('document')}
          >
            <Highlighter size={16} />
            본문·진단
          </button>
        </div>
      </nav>

      {/* Single vertical flow: Sample -> Text Input -> Threshold -> Metrics/Charts -> Highlights/Diagnosis */}
      <main className="workspace">
        {/* 1. Input & Threshold Section */}
        <section
          className={`section-group ${activeTab !== 'input' ? 'mobile-hidden' : ''}`}
          aria-label="문서 입력 및 분석 기준 설정"
        >
          <div className="card">
            <div className="card-header">
              <div className="card-title-group">
                <FileText size={20} color="#1e293b" />
                <h2 className="card-title">내장 샘플 문서</h2>
              </div>
            </div>
            <div className="card-body">
              <div className="sample-strip" role="list">
                {SAMPLE_DOCUMENTS.map((doc) => {
                  const isSelected = doc.id === selectedSampleId;
                  return (
                    <button
                      key={doc.id}
                      type="button"
                      className={`sample-chip ${isSelected ? 'selected' : ''}`}
                      onClick={() => handleSelectSample(doc.id)}
                    >
                      <span>{doc.categoryLabel}</span>
                    </button>
                  );
                })}
              </div>
              {selectedSample && (
                <p className="sample-desc">
                  <strong>{selectedSample.title}</strong> —{' '}
                  {selectedSample.description}
                </p>
              )}

              {localDocs.length > 0 && (
                <div className="local-docs-block">
                  <div className="local-docs-header">
                    <span>
                      <FolderOpen
                        size={14}
                        style={{ verticalAlign: 'middle', marginRight: 5 }}
                      />
                      로컬 파일 불러오기 (data/documents)
                    </span>
                    <span className="tabular-nums">{localDocs.length}개 파일</span>
                  </div>
                  <div className="sample-strip" role="list">
                    {localDocs.map((doc) => (
                      <button
                        key={doc.id}
                        type="button"
                        className={`sample-chip ${
                          activeLocalDocId === doc.id ? 'selected' : ''
                        }`}
                        onClick={() => void handleLoadLocalDoc(doc.id)}
                      >
                        <span>{doc.filename}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <div className="card-title-group">
                <Activity size={20} color="#1e293b" />
                <h2 className="card-title">분석 대상 텍스트</h2>
              </div>
              <div className="editor-header-actions">
                <input
                  ref={reportFileInputRef}
                  type="file"
                  accept=".json,application/json"
                  className="sr-only"
                  aria-label="진단 리포트 JSON 파일 선택"
                  onChange={(e) => void handleImportReportFile(e)}
                />
                <button
                  type="button"
                  className="btn-clear"
                  onClick={() => reportFileInputRef.current?.click()}
                >
                  <Upload size={15} />
                  리포트 불러오기
                </button>
                <button
                  type="button"
                  className="btn-clear"
                  onClick={handleClear}
                  disabled={
                    text.length === 0 &&
                    selectedSampleId === null &&
                    activeLocalDocId === null
                  }
                >
                  <Trash2 size={15} />
                  초기화
                </button>
              </div>
            </div>
            <div className="card-body">
              {importNotice && (
                <div className="report-notice" style={{ marginBottom: 12 }}>
                  {importNotice}
                </div>
              )}
              <div className="editor-toolbar">
                <label htmlFor="texttilt-input" className="editor-label">
                  기획서·보고서·발표 대본을 그대로 붙여넣으세요
                </label>
              </div>
              <textarea
                id="texttilt-input"
                className="text-input"
                value={text}
                onChange={(e) => handleTextChange(e.target.value)}
                placeholder="분석할 텍스트를 붙여넣거나 상단의 샘플 문서를 선택하세요. 문단은 빈 줄로 구분됩니다."
              />

              <div className="basic-stats-grid" aria-label="기본 분량 미리보기">
                <div className="stat-box">
                  <span className="stat-label">총 글자 수</span>
                  <span className="stat-value tabular-nums">
                    {stats.charCount.toLocaleString()}
                  </span>
                </div>
                <div className="stat-box">
                  <span className="stat-label">공백 제외</span>
                  <span className="stat-value tabular-nums">
                    {stats.charCountNoSpaces.toLocaleString()}
                  </span>
                </div>
                <div className="stat-box">
                  <span className="stat-label">어절 수</span>
                  <span className="stat-value tabular-nums">
                    {stats.wordCount.toLocaleString()}
                  </span>
                </div>
                <div className="stat-box">
                  <span className="stat-label">구간(문단)</span>
                  <span className="stat-value tabular-nums">
                    {stats.paragraphCount.toLocaleString()}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <div className="card-title-group">
                <SlidersHorizontal size={20} color="#1e293b" />
                <h2 className="card-title">임계치 프리셋 & 민감도</h2>
              </div>
            </div>
            <div className="card-body">
              <div
                className="preset-grid"
                role="group"
                aria-label="문서 유형 프리셋"
              >
                {PRESET_LIST.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`preset-btn ${preset === item.id ? 'selected' : ''}`}
                    onClick={() => setPreset(item.id)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <p className="preset-desc">
                {PRESET_DEFINITIONS[preset].description}
              </p>

              <div className="slider-block">
                <div className="slider-header">
                  <label htmlFor="sensitivity-slider" className="slider-label">
                    경고 탐지 민감도
                  </label>
                  <span className="slider-value tabular-nums">
                    {sensitivityLabel(sensitivity)}
                  </span>
                </div>
                <input
                  id="sensitivity-slider"
                  type="range"
                  className="sensitivity-range"
                  min={10}
                  max={90}
                  step={5}
                  value={sensitivity}
                  onChange={(e) => setSensitivity(Number(e.target.value))}
                />
                <div className="slider-scale">
                  <span>10 · 관대</span>
                  <span>50 · 표준</span>
                  <span>90 · 엄격</span>
                </div>
              </div>

              <div className="threshold-pills" aria-label="현재 적용 임계치">
                <span className="threshold-pill tabular-nums">
                  구간 편중 경고{' '}
                  <strong>
                    {activeThresholds.sectionSkewWarning.toFixed(2)}배+
                  </strong>
                </span>
                <span className="threshold-pill tabular-nums">
                  키워드 반복 경고{' '}
                  <strong>
                    {(activeThresholds.keywordRateWarning * 100).toFixed(1)}%+
                  </strong>
                </span>
                <span className="threshold-pill tabular-nums">
                  구간 쏠림 경고{' '}
                  <strong>
                    {Math.round(activeThresholds.keywordClusterWarning * 100)}%+
                  </strong>
                </span>
                <span className="threshold-pill tabular-nums">
                  연속 종결 경고{' '}
                  <strong>{activeThresholds.endingRunWarning}문장+</strong>
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* 2. Metrics & Visualizations Section (Below Text Input) */}
        <section
          className={`section-group ${activeTab !== 'metrics' ? 'mobile-hidden' : ''}`}
          aria-label="기울기 지표 및 시각화"
        >
          <div className="section-divider">
            기울기 지표 요약 · 시각화 {analyzing ? '(계산 중...)' : ''}
          </div>

          {analyzeError && (
            <div className="api-error-banner" role="alert">
              <span>
                <AlertTriangle
                  size={16}
                  style={{ verticalAlign: 'middle', marginRight: 6 }}
                />
                {analyzeError}
              </span>
              <button
                type="button"
                className="btn-clear"
                onClick={() => void runAnalysis(text, preset, sensitivity)}
              >
                재시도
              </button>
            </div>
          )}

          <div className="kpi-grid" aria-label="기울기 지표 요약">
            <div
              className={`kpi-card ${
                analysis
                  ? severityAccentClass(analysis.summary.status)
                  : 'accent-navy'
              }`}
            >
              <div className="kpi-top-row">
                <span className="kpi-label">전체 기울기 점수</span>
                {analysis && (
                  <span
                    className={`stage-badge ${severityBadgeClass(analysis.summary.status)}`}
                  >
                    {analysis.summary.grade}
                  </span>
                )}
              </div>
              <span className="kpi-value tabular-nums">
                {analysis
                  ? `${analysis.summary.overallTiltScore.toFixed(1)}점`
                  : '--'}
              </span>
              <span className="kpi-hint">
                {analysis
                  ? `심각 ${analysis.summary.criticalCount}건 · 주의 ${analysis.summary.warningCount}건 탐지`
                  : '결정론적 분석 대기 중'}
              </span>
              {analysis && (
                <div className="kpi-submetrics tabular-nums">
                  <span>
                    문장 <strong>{analysis.summary.totalSentences}개</strong>
                  </span>
                  <span>
                    구간 <strong>{analysis.summary.totalSections}개</strong>
                  </span>
                </div>
              )}
            </div>

            <div
              className={`kpi-card ${
                analysis
                  ? severityAccentClass(analysis.lengthSkew.status)
                  : 'accent-amber'
              }`}
            >
              <div className="kpi-top-row">
                <span className="kpi-label">구간 분량 편중</span>
                {analysis && (
                  <span
                    className={`stage-badge ${severityBadgeClass(analysis.lengthSkew.status)}`}
                  >
                    {severityLabel(analysis.lengthSkew.status)}
                  </span>
                )}
              </div>
              <span className="kpi-value tabular-nums">
                {analysis ? `${analysis.lengthSkew.score.toFixed(1)}점` : '--'}
              </span>
              <span className="kpi-hint">
                {analysis && analysis.lengthSkew.dominantSectionIndex >= 0 ? (
                  <>
                    최대{' '}
                    <strong className="section-ref-bold">
                      구간 {analysis.lengthSkew.dominantSectionIndex + 1}
                    </strong>{' '}
                    (평균 대비 {analysis.lengthSkew.maxAvgRatio.toFixed(2)}배)
                  </>
                ) : (
                  `${stats.paragraphCount}개 구간`
                )}
              </span>
              {analysis && (
                <div className="kpi-submetrics tabular-nums">
                  <span>
                    평균{' '}
                    <strong>
                      {analysis.lengthSkew.meanSectionChars.toFixed(0)}자
                    </strong>
                  </span>
                  <span>
                    경고 구간{' '}
                    <strong>{analysis.lengthSkew.flaggedSectionCount}개</strong>
                  </span>
                </div>
              )}
            </div>

            <div
              className={`kpi-card ${
                analysis
                  ? severityAccentClass(analysis.repetition.status)
                  : 'accent-coral'
              }`}
            >
              <div className="kpi-top-row">
                <span className="kpi-label">반복 · 어휘 다양성</span>
                {analysis && (
                  <span
                    className={`stage-badge ${severityBadgeClass(analysis.repetition.status)}`}
                  >
                    {severityLabel(analysis.repetition.status)}
                  </span>
                )}
              </div>
              <span className="kpi-value tabular-nums">
                {analysis ? `${analysis.repetition.score.toFixed(1)}점` : '--'}
              </span>
              <span className="kpi-hint">
                {analysis
                  ? `어휘 다양성(MATTR) ${(analysis.repetition.mattr * 100).toFixed(1)}% · 반복 경고 ${analysis.repetition.flaggedKeywordCount}개`
                  : '핵심 토큰 집중도 계산 대기 중'}
              </span>
              {analysis && (
                <div className="kpi-submetrics tabular-nums">
                  <span>
                    내용어{' '}
                    <strong>{analysis.repetition.totalContentTokens}개</strong>
                  </span>
                  <span>
                    구간 쏠림{' '}
                    <strong>{analysis.repetition.clusteredKeywordCount}개</strong>
                  </span>
                </div>
              )}
            </div>

            <div
              className={`kpi-card ${
                analysis
                  ? severityAccentClass(analysis.monotony.status)
                  : 'accent-navy'
              }`}
            >
              <div className="kpi-top-row">
                <span className="kpi-label">문장 패턴 단조로움</span>
                {analysis && (
                  <span
                    className={`stage-badge ${severityBadgeClass(analysis.monotony.status)}`}
                  >
                    {severityLabel(analysis.monotony.status)}
                  </span>
                )}
              </div>
              <span className="kpi-value tabular-nums">
                {analysis ? `${analysis.monotony.score.toFixed(1)}점` : '--'}
              </span>
              <span className="kpi-hint">
                {analysis
                  ? `평균 ${analysis.monotony.meanSentenceChars.toFixed(1)}자 · 길이 편차(CV) ${(analysis.monotony.lengthCv * 100).toFixed(1)}%`
                  : '문장 길이/종결 반복 계산 대기 중'}
              </span>
              {analysis && (
                <div className="kpi-submetrics tabular-nums">
                  <span>
                    연속 종결 반복{' '}
                    <strong>{analysis.monotony.endingRuns.length}곳</strong>
                  </span>
                  <span>
                    표시 문장{' '}
                    <strong>
                      {analysis.monotony.flaggedSentenceIndices.length}개
                    </strong>
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="viz-stack">
            <div className="card">
              <div className="card-header">
                <div className="card-title-group">
                  <BarChart3 size={20} color="#1e293b" />
                  <h2 className="card-title">구간별 분량 편중 차트</h2>
                </div>
                <span className="stage-badge">
                  {analysis ? `${analysis.lengthSkew.sectionCount}개 구간` : '대기'}
                </span>
              </div>
              <div className="card-body">
                {analysis ? (
                  <SectionSkewChart
                    analysis={analysis}
                    focusedSectionIndex={focusedSectionIndex}
                    onSelectSection={handleSelectSectionFromChart}
                  />
                ) : (
                  <div className="placeholder-box">
                    <strong>차트 데이터를 계산하는 중입니다...</strong>
                  </div>
                )}
              </div>
            </div>

            <div className="card">
              <div className="card-header">
                <div className="card-title-group">
                  <Grid2x2 size={20} color="#1e293b" />
                  <h2 className="card-title">키워드 위치 분포 맵</h2>
                </div>
                <span className="stage-badge">
                  {analysis
                    ? `상위 ${Math.min(10, analysis.repetition.keywords.length)}개`
                    : '대기'}
                </span>
              </div>
              <div className="card-body">
                {analysis ? (
                  <KeywordHeatmap
                    analysis={analysis}
                    focusedKeyword={focusedKeyword}
                    onSelectKeywordCell={handleSelectKeywordCell}
                  />
                ) : (
                  <div className="placeholder-box">
                    <strong>키워드 분포 데이터를 계산하는 중입니다...</strong>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* 3. Document Highlight & Diagnostics Section */}
        <section
          className={`section-group ${activeTab !== 'document' ? 'mobile-hidden' : ''}`}
          aria-label="본문 진단"
        >
          <div className="section-divider">본문 진단</div>

          <div className="card">
            <div className="card-header">
              <div className="card-title-group">
                <Highlighter size={20} color="#1e293b" />
                <h2 className="card-title">본문 진단</h2>
              </div>
              <span className="stage-badge amber">
                마우스 오버 · 터치로 4대 지표 확인
              </span>
            </div>
            <div className="card-body">
              {analysis ? (
                <HighlightViewer
                  analysis={analysis}
                  focusedSectionIndex={focusedSectionIndex}
                  focusedKeyword={focusedKeyword}
                />
              ) : (
                <div className="placeholder-box">
                  <strong>본문 진단을 준비하는 중입니다...</strong>
                </div>
              )}
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <div className="card-title-group">
                <Sparkles size={20} color="#1e293b" />
                <h2 className="card-title">기본 진단</h2>
              </div>
            </div>
            <div className="card-body">
              {analysis ? (
                <BasicDiagnosisPanel
                  analysis={analysis}
                  onJumpToFinding={handleJumpToFinding}
                />
              ) : (
                <div className="placeholder-box">
                  <strong>진단 항목을 계산하는 중입니다...</strong>
                </div>
              )}
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <div className="card-title-group">
                <Bot size={20} color="#1e293b" />
                <h2 className="card-title">진단 리포트</h2>
              </div>
            </div>
            <div className="card-body">
              <ReportViewer
                currentText={text}
                currentPreset={preset}
                currentSensitivity={sensitivity}
                currentSourceDocId={
                  activeLocalDocId ?? selectedSampleId ?? 'direct-input'
                }
                currentAnalysis={analysis}
                activeReport={activeReport}
                onChangeActiveReport={handleChangeActiveReport}
                onLoadReportSource={handleLoadReportSource}
                onJumpToSkillFinding={handleJumpToSkillFinding}
              />
            </div>
          </div>
        </section>
      </main>

      {/* 잘못된 형식의 리포트 파일 업로드 시 클릭/터치로 닫히는 작은 경고 팝업 */}
      {importErrorFile && (
        <div
          className="import-error-overlay"
          role="alertdialog"
          aria-modal="true"
          aria-label="리포트 불러오기 오류"
          onClick={() => setImportErrorFile(null)}
          onTouchEnd={(e) => {
            e.preventDefault();
            setImportErrorFile(null);
          }}
        >
          <div className="import-error-popup">
            <AlertTriangle size={20} color="#e11d48" />
            <p className="import-error-message">
              해당 <strong>{importErrorFile}</strong> 리포트를 불러올 수 없습니다.
            </p>
            <span className="import-error-hint">
              클릭하거나 터치하면 닫힙니다.
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
