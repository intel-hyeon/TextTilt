import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  FileText,
  Grid2x2,
  Highlighter,
  RefreshCw,
  Scale,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Trash2,
  Wifi
} from 'lucide-react';
import {
  SAMPLE_DOCUMENTS,
  getBasicTextStats,
  type HealthResponse
} from '@texttilt/core';

type MobileTab = 'input' | 'metrics' | 'document';
type ServerStatus = 'checking' | 'online' | 'offline';

export function App() {
  const [activeTab, setActiveTab] = useState<MobileTab>('input');
  const [selectedSampleId, setSelectedSampleId] = useState<string | null>(
    SAMPLE_DOCUMENTS[0].id
  );
  const [text, setText] = useState<string>(SAMPLE_DOCUMENTS[0].content);

  const [serverStatus, setServerStatus] = useState<ServerStatus>('checking');
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [showServerDrawer, setShowServerDrawer] = useState(false);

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

  const stats = useMemo(() => getBasicTextStats(text), [text]);

  const paragraphs = useMemo(() => {
    const trimmed = text.replace(/\r\n/g, '\n').trim();
    if (!trimmed) return [];
    return trimmed
      .split(/\n\s*\n+/)
      .map((item) => item.trim())
      .filter(Boolean);
  }, [text]);

  const selectedSample = useMemo(
    () => SAMPLE_DOCUMENTS.find((doc) => doc.id === selectedSampleId) ?? null,
    [selectedSampleId]
  );

  const handleSelectSample = (sampleId: string) => {
    const sample = SAMPLE_DOCUMENTS.find((doc) => doc.id === sampleId);
    if (!sample) return;
    setSelectedSampleId(sample.id);
    setText(sample.content);
  };

  const handleTextChange = (nextValue: string) => {
    setText(nextValue);
    setSelectedSampleId(null);
  };

  const handleClear = () => {
    setText('');
    setSelectedSampleId(null);
  };

  const statusLabel =
    serverStatus === 'online'
      ? '로컬 서버 연결됨'
      : serverStatus === 'checking'
        ? '서버 확인 중...'
        : '로컬 서버 오프라인';

  const currentOriginHint =
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost:5173';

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
      <nav className="mobile-nav" aria-label="모바일 워크스페이스 탭">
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
        {/* 1. Input Section */}
        <section
          className={`section-group ${activeTab !== 'input' ? 'mobile-hidden' : ''}`}
          aria-label="문서 입력 및 샘플 선택"
        >
          <div className="card">
            <div className="card-header">
              <div className="card-title-group">
                <FileText size={20} color="#1e293b" />
                <h2 className="card-title">내장 샘플 문서</h2>
              </div>
              <span className="stage-badge">3종 즉시 체험</span>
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
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <div className="card-title-group">
                <Activity size={20} color="#1e293b" />
                <h2 className="card-title">분석 대상 텍스트</h2>
              </div>
              <button
                type="button"
                className="btn-clear"
                onClick={handleClear}
                disabled={text.length === 0}
              >
                <Trash2 size={15} />
                초기화
              </button>
            </div>
            <div className="card-body">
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
              <span className="stage-badge amber">2단계 연결 예정</span>
            </div>
            <div className="card-body">
              <div className="placeholder-box">
                <strong>문서 유형 프리셋 및 민감도 슬라이더 영역</strong>
                <span>
                  2단계에서 기획서·발표 대본·보고서 기본 임계치와 민감도 조절
                  슬라이더가 이 패널에 활성화됩니다.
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
          <div className="section-divider">기울기 지표 요약 · 시각화</div>

          <div className="kpi-grid" aria-label="기울기 지표 요약">
            <div className="kpi-card accent-navy">
              <span className="kpi-label">전체 기울기 점수</span>
              <span className="kpi-value tabular-nums">--</span>
              <span className="kpi-hint">2단계 결정론적 계산 예정</span>
            </div>
            <div className="kpi-card accent-amber">
              <span className="kpi-label">구간 분량 편중</span>
              <span className="kpi-value tabular-nums">
                {stats.paragraphCount}개 구간
              </span>
              <span className="kpi-hint">평균 대비 편중 배수 계산 예정</span>
            </div>
            <div className="kpi-card accent-coral">
              <span className="kpi-label">반복 · 어휘 다양성</span>
              <span className="kpi-value tabular-nums">--</span>
              <span className="kpi-hint">핵심 토큰 집중도 계산 예정</span>
            </div>
            <div className="kpi-card accent-navy">
              <span className="kpi-label">문장 패턴 단조로움</span>
              <span className="kpi-value tabular-nums">--</span>
              <span className="kpi-hint">문장 길이/종결 반복 예정</span>
            </div>
          </div>

          <div className="viz-stack">
            <div className="card">
              <div className="card-header">
                <div className="card-title-group">
                  <BarChart3 size={20} color="#1e293b" />
                  <h2 className="card-title">구간별 분량 편중 차트</h2>
                </div>
                <span className="stage-badge amber">3단계</span>
              </div>
              <div className="card-body">
                <div className="placeholder-box">
                  <strong>구간별 비중 & 경고 임계선 시각화</strong>
                  <span>
                    현재 입력된 {stats.paragraphCount}개 구간의 분량 편중을
                    막대 차트와 앰버/코랄 경고선으로 표시합니다.
                  </span>
                </div>
              </div>
            </div>

            <div className="card">
              <div className="card-header">
                <div className="card-title-group">
                  <Grid2x2 size={20} color="#1e293b" />
                  <h2 className="card-title">키워드 위치 분포 맵</h2>
                </div>
                <span className="stage-badge coral">3단계</span>
              </div>
              <div className="card-body">
                <div className="placeholder-box">
                  <strong>키워드 × 구간 히트맵 시각화</strong>
                  <span>
                    핵심 단어가 특정 구간에 몰려 있는지 격자 히트맵으로
                    드러냅니다.
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 3. Document Highlight & Diagnostics Section */}
        <section
          className={`section-group ${activeTab !== 'document' ? 'mobile-hidden' : ''}`}
          aria-label="본문 하이라이트 및 진단"
        >
          <div className="section-divider">본문 하이라이트 · 진단</div>

          <div className="card">
            <div className="card-header">
              <div className="card-title-group">
                <Highlighter size={20} color="#1e293b" />
                <h2 className="card-title">본문 구간 미리보기 & 하이라이트</h2>
              </div>
              <span className="stage-badge">
                {paragraphs.length}개 문단 인식됨
              </span>
            </div>
            <div className="card-body">
              {paragraphs.length === 0 ? (
                <div className="placeholder-box">
                  <strong>표시할 본문이 없습니다</strong>
                  <span>
                    입력 영역에 텍스트를 붙여넣거나 샘플 문서를 선택하면
                    구간별로 분리되어 표시됩니다.
                  </span>
                </div>
              ) : (
                <div className="paragraph-list">
                  {paragraphs.map((paragraph, index) => (
                    <article key={index} className="paragraph-item">
                      <div className="paragraph-meta">
                        <span>구간 #{index + 1}</span>
                        <span className="tabular-nums">
                          {paragraph.length.toLocaleString()}자
                        </span>
                      </div>
                      <p className="paragraph-text">{paragraph}</p>
                    </article>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <div className="card-title-group">
                <Sparkles size={20} color="#1e293b" />
                <h2 className="card-title">
                  규칙 기반 진단 & Agent Skill 리포트
                </h2>
              </div>
              <span className="stage-badge">3~4단계 연동</span>
            </div>
            <div className="card-body">
              <div className="placeholder-box">
                <strong>임계치 초과 구간 진단 요약 및 수정 가이드</strong>
                <span>
                  3단계에서 규칙 기반 기본 진단 카드가, 4단계에서 로컬 MCP
                  서버와 표준 Agent Skill(<code>SKILLS.md</code>)로 저장한
                  진단 리포트 뷰어가 연결됩니다.
                </span>
              </div>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
