import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables
} from '@modelcontextprotocol/ext-apps';
import {
  buildDeterministicFindings,
  createAgentSkillReport,
  createDeterministicSnapshotReport,
  normalizeKoreanToken,
  toPortableReport,
  validateDiagnosisReportJson,
  type AnalysisResult,
  type DeterministicFinding,
  type DiagnosisReport,
  type EndingRun,
  type KeywordMetric,
  type PresetId,
  type SectionMetric,
  type SentenceMetric,
  type SeverityLevel
} from '@texttilt/core';

interface AppBootstrapPayload {
  initialText?: string;
  preset?: PresetId;
  sensitivity?: number;
  analysis?: AnalysisResult | null;
  deterministicFindings?: DeterministicFinding[];
  documentId?: string;
}

interface AnalyzeToolPayload {
  documentId: string;
  analysis: AnalysisResult;
  deterministicFindings: DeterministicFinding[];
}

type IndicatorKey =
  | 'overall_tilt'
  | 'length_skew'
  | 'repetition_diversity'
  | 'sentence_monotony';

type ReportSourceType = 'agent_skill' | 'deterministic_snapshot';

const FOUR_INDICATORS: { key: IndicatorKey; label: string }[] = [
  { key: 'overall_tilt', label: '전체 기울기' },
  { key: 'length_skew', label: '구간 분량 편중' },
  { key: 'repetition_diversity', label: '반복·어휘 다양성' },
  { key: 'sentence_monotony', label: '문장 패턴 단조로움' }
];

const TOKEN_SCAN_REGEX = /[\p{L}\p{N}]+(?:[.-][\p{L}\p{N}]+)*/gu;
const UNTITLED_BASE = '이름 없는 리포트';

const state: {
  text: string;
  sourceDocId: string;
  preset: PresetId;
  sensitivity: number;
  analysis: AnalysisResult | null;
  findings: DeterministicFinding[];
  analyzing: boolean;
  draftType: ReportSourceType;
  draftTitle: string;
  isCustomDraftTitle: boolean;
  draftMemo: string;
  usedUntitled: string[];
  activeReport: DiagnosisReport | null;
  isRenaming: boolean;
  renameValue: string;
  statusMsg: string;
  errorMsg: string;
  importErrorFile: string | null;
  canSendMessage: boolean;
} = {
  text: '',
  sourceDocId: 'mcp-app-input',
  preset: 'proposal',
  sensitivity: 50,
  analysis: null,
  findings: [],
  analyzing: false,
  draftType: 'agent_skill',
  draftTitle: '',
  isCustomDraftTitle: false,
  draftMemo: '',
  usedUntitled: [],
  activeReport: null,
  isRenaming: false,
  renameValue: '',
  statusMsg: '',
  errorMsg: '',
  importErrorFile: null,
  canSendMessage: false
};

const app = new App({ name: 'TextTilt', version: '0.6.0' }, {});

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatSectionBold(raw: string): string {
  return escapeHtml(raw).replace(
    /구간\s*#?\s*(\d+)/g,
    '<strong class="sec-bold">구간 $1</strong>'
  );
}

function severityText(level: SeverityLevel): string {
  if (level === 'critical') return '심각';
  if (level === 'warning') return '주의';
  return '균형';
}

function getNextUntitledName(): string {
  const used = new Set(state.usedUntitled.map((t) => t.trim()));
  if (state.activeReport?.title?.trim()) {
    used.add(state.activeReport.title.trim());
  }
  if (!used.has(UNTITLED_BASE)) return UNTITLED_BASE;
  let seq = 1;
  while (used.has(`${UNTITLED_BASE} (${seq})`)) seq += 1;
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
  const portable = toPortableReport(report);
  const json = `${JSON.stringify(portable, null, 2)}\n`;
  const filename = `${sanitizeFilename(report.title)}.json`;
  try {
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch {
    const link = document.createElement('a');
    link.href = `data:application/json;charset=utf-8,${encodeURIComponent(json)}`;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }
}

function parseToolJson<T>(result: unknown): T | null {
  const res = result as {
    structuredContent?: unknown;
    content?: { type: string; text?: string }[];
  };
  if (res?.structuredContent && typeof res.structuredContent === 'object') {
    return res.structuredContent as T;
  }
  const textBlock = res?.content?.find((c) => c.type === 'text');
  if (textBlock?.text) {
    try {
      return JSON.parse(textBlock.text) as T;
    } catch {
      return null;
    }
  }
  return null;
}

function applyBootstrap(data: AppBootstrapPayload | null) {
  if (!data) return;
  if (typeof data.initialText === 'string' && data.initialText.length > 0) {
    state.text = data.initialText;
  }
  if (data.preset) state.preset = data.preset;
  if (typeof data.sensitivity === 'number') state.sensitivity = data.sensitivity;
  if (data.documentId) state.sourceDocId = data.documentId;
  if (data.analysis) state.analysis = data.analysis;
  if (Array.isArray(data.deterministicFindings)) {
    state.findings = data.deterministicFindings;
  }
  renderAll();
}

let analyzeSeq = 0;
let liveAnalyzeTimer: number | null = null;

async function runAnalyzeViaMcp(silentEmpty = false) {
  const trimmed = state.text.trim();
  if (!trimmed) {
    state.analysis = null;
    state.findings = [];
    state.errorMsg = silentEmpty ? '' : '분석할 텍스트를 붙여넣으세요.';
    renderResults();
    syncReportActionButtons();
    renderAlerts();
    return;
  }

  const reqSeq = ++analyzeSeq;
  state.analyzing = true;
  state.errorMsg = '';
  renderAlerts();
  updateAnalyzeBtn();

  try {
    const res = await app.callServerTool({
      name: 'analyze_document',
      arguments: {
        text: state.text,
        preset: state.preset,
        sensitivity: state.sensitivity
      }
    });

    if (reqSeq !== analyzeSeq) return;
    if (res.isError) {
      throw new Error('MCP analyze_document 호출이 오류를 반환했습니다.');
    }

    const parsed = parseToolJson<AnalyzeToolPayload>(res);
    if (!parsed?.analysis) {
      throw new Error('분석 응답 JSON을 해석하지 못했습니다.');
    }

    state.analysis = parsed.analysis;
    state.findings = parsed.deterministicFindings ?? [];
    renderResults();
    syncReportActionButtons();
  } catch (err) {
    if (reqSeq !== analyzeSeq) return;
    state.errorMsg =
      (err as Error).message || 'MCP 서버 분석 호출에 실패했습니다.';
    renderAlerts();
  } finally {
    if (reqSeq === analyzeSeq) {
      state.analyzing = false;
      updateAnalyzeBtn();
    }
  }
}

function scheduleLiveAnalyze() {
  if (liveAnalyzeTimer !== null) {
    window.clearTimeout(liveAnalyzeTimer);
  }
  liveAnalyzeTimer = window.setTimeout(() => {
    liveAnalyzeTimer = null;
    void runAnalyzeViaMcp(true);
  }, 220);
}

function syncReportActionButtons() {
  const disabled = !state.analysis || !state.text.trim();
  const createBtn = document.getElementById(
    'mcp-create-report-btn'
  ) as HTMLButtonElement | null;
  if (createBtn) createBtn.disabled = disabled;
  const askBtn = document.getElementById(
    'mcp-ask-skill-btn'
  ) as HTMLButtonElement | null;
  if (askBtn) askBtn.disabled = disabled;
}

function createLocalReport() {
  if (!state.analysis || !state.text.trim()) return;
  const fallbackTitle = getNextUntitledName();
  const title = state.draftTitle.trim() || fallbackTitle;
  const reportId = `local-mcp-${Date.now()}`;

  const report: DiagnosisReport =
    state.draftType === 'agent_skill'
      ? createAgentSkillReport({
          reportId,
          title,
          sourceDocumentId: state.sourceDocId,
          sourceText: state.text,
          analysis: state.analysis,
          customOverallDiagnosis: state.draftMemo.trim() || undefined
        })
      : createDeterministicSnapshotReport({
          reportId,
          title,
          sourceDocumentId: state.sourceDocId,
          sourceText: state.text,
          analysis: state.analysis
        });

  state.activeReport = report;
  state.isRenaming = false;
  state.renameValue = report.title;
  if (title === UNTITLED_BASE || /^이름 없는 리포트 \(\d+\)$/.test(title)) {
    if (!state.usedUntitled.includes(title)) {
      state.usedUntitled.push(title);
    }
  }
  state.draftMemo = '';
  state.isCustomDraftTitle = false;
  state.draftTitle = '';
  state.errorMsg = '';
  state.statusMsg = `"${report.title}" 리포트가 작성되었습니다. 보관하려면 JSON 다운로드를 눌러 저장하세요.`;
  renderAlerts();
  renderReportPanel();
}

async function handleImportReportFile(file: File) {
  state.errorMsg = '';
  state.statusMsg = '';
  try {
    const raw = await file.text();
    const parsed: unknown = JSON.parse(raw);
    const validated = validateDiagnosisReportJson(parsed);
    if (!validated.ok) {
      state.importErrorFile = file.name;
      renderImportErrorPopup();
      return;
    }

    const report = validated.report;
    state.activeReport = report;
    state.isRenaming = false;
    state.renameValue = report.title;
    state.text = report.sourceText;
    state.preset = report.preset;
    state.sensitivity = report.sensitivity;
    state.sourceDocId = report.sourceDocumentId;
    state.analysis = report.analysis;
    state.findings = buildDeterministicFindings(report.analysis);
    state.statusMsg = `"${report.title}" 리포트를 불러왔습니다.`;
    renderAll();
  } catch {
    state.importErrorFile = file.name;
    renderImportErrorPopup();
  }
}

async function askAgentDeepDiagnosis() {
  if (!state.canSendMessage || !state.analysis || !state.text.trim()) return;
  const snippet = state.text.slice(0, 1200);
  await app.sendMessage({
    role: 'user',
    content: [
      {
        type: 'text',
        text: `방금 TextTilt MCP 앱에서 분석한 텍스트(프리셋: ${state.preset}, 민감도: ${state.sensitivity}, 전체 기울기 ${state.analysis.summary.overallTiltScore.toFixed(1)}점)에 대해 texttilt-diagnose 스킬 기준으로 심화 구조 진단 리포트를 작성하고 저장해 줘.\n\n---\n${snippet}${state.text.length > 1200 ? '\n...(이하 생략)' : ''}`
      }
    ]
  });
}

// Tooltip handling for highlighted words & sentences
const tooltipRegistry = new Map<
  string,
  {
    title: string;
    severity: SeverityLevel;
    indicators: IndicatorKey[];
    reasons: string[];
  }
>();

function showTooltip(tipId: string, anchor: HTMLElement) {
  const data = tooltipRegistry.get(tipId);
  const el = document.getElementById('mcp-tooltip');
  if (!data || !el) return;

  const rect = anchor.getBoundingClientRect();
  const placeBelow = rect.top < 210;
  const left = Math.min(
    Math.max(170, rect.left + rect.width / 2),
    window.innerWidth - 170
  );
  const top = placeBelow ? rect.bottom + 8 : rect.top - 8;

  el.className = `hl-tooltip ${placeBelow ? 'below' : 'above'}`;
  el.style.left = `${left}px`;
  el.style.top = `${top}px`;
  el.innerHTML = `
    <div class="tip-head">
      <strong>${formatSectionBold(data.title)}</strong>
      <span class="badge sev-${data.severity}">${severityText(data.severity)}</span>
    </div>
    <div class="tip-label">네 지표 중 해당 항목</div>
    <div class="tip-grid">
      ${FOUR_INDICATORS.map((ind) => {
        const matched = data.indicators.includes(ind.key);
        return `<span class="tip-ind ${matched ? 'matched' : 'dim'}">${matched ? '●' : '○'} ${ind.label}</span>`;
      }).join('')}
    </div>
    <ul class="tip-reasons">
      ${data.reasons.map((r) => `<li>${formatSectionBold(r)}</li>`).join('')}
    </ul>
  `;
  el.hidden = false;
}

function hideTooltip() {
  const el = document.getElementById('mcp-tooltip');
  if (el) el.hidden = true;
}

function renderTokensHtml(
  fragment: string,
  section: SectionMetric,
  parentRun: EndingRun | undefined,
  keywordMap: Map<string, KeywordMetric>,
  overallStatus: SeverityLevel,
  idPrefix: string
): string {
  const regex = new RegExp(TOKEN_SCAN_REGEX.source, 'gu');
  let html = '';
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(fragment)) !== null) {
    const surface = match[0];
    const start = match.index;
    const end = start + surface.length;
    if (/^\d+(?:\.\d+)*$/.test(surface)) continue;

    const normalized = normalizeKoreanToken(surface);
    const kw = keywordMap.get(normalized);
    if (!kw || kw.status === 'normal') continue;

    if (start > lastIndex) {
      html += escapeHtml(fragment.slice(lastIndex, start));
    }

    const tipId = `${idPrefix}-w-${start}`;
    const indicators: IndicatorKey[] = ['repetition_diversity'];
    const reasons: string[] = [
      `핵심어 "${kw.term}" ${kw.count}회 출현 (${(kw.rate * 100).toFixed(1)}%)${
        kw.clusterStatus !== 'normal'
          ? ` · 구간 ${kw.dominantSectionIndex + 1}에 ${(kw.maxSectionShare * 100).toFixed(0)}% 집중`
          : ''
      }`
    ];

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
    if (overallStatus !== 'normal') {
      indicators.unshift('overall_tilt');
    }

    tooltipRegistry.set(tipId, {
      title: `"${surface}" (${kw.term})`,
      severity: kw.status,
      indicators,
      reasons
    });

    html += `<mark class="hl-mark hl-${kw.status}" data-tip-id="${tipId}" tabindex="0">${escapeHtml(surface)}</mark>`;
    lastIndex = end;
  }

  if (lastIndex < fragment.length) {
    html += escapeHtml(fragment.slice(lastIndex));
  }
  return html;
}

function renderSectionBodyHtml(
  section: SectionMetric,
  sentences: SentenceMetric[],
  runMap: Map<number, EndingRun>,
  keywordMap: Map<string, KeywordMetric>,
  overallStatus: SeverityLevel
): string {
  if (sentences.length === 0) {
    return renderTokensHtml(
      section.text,
      section,
      undefined,
      keywordMap,
      overallStatus,
      `s${section.index}`
    );
  }

  let html = '';
  let cursor = 0;

  for (const s of sentences) {
    const relStart = Math.max(0, s.startOffset - section.startOffset);
    const relEnd = Math.min(section.text.length, s.endOffset - section.startOffset);
    if (relStart > cursor) {
      html += renderTokensHtml(
        section.text.slice(cursor, relStart),
        section,
        undefined,
        keywordMap,
        overallStatus,
        `s${section.index}-g${cursor}`
      );
    }

    const slice = section.text.slice(relStart, relEnd);
    const run = runMap.get(s.sentenceIndex);
    const inner = renderTokensHtml(
      slice,
      section,
      run,
      keywordMap,
      overallStatus,
      `sent${s.sentenceIndex}`
    );

    if (run) {
      const tipId = `sent-tip-${s.sentenceIndex}`;
      const indicators: IndicatorKey[] = ['sentence_monotony'];
      const reasons: string[] = [
        `구간 ${section.index + 1}에서 "${run.pattern}" 종결 패턴이 ${run.length}문장 연속 반복됨 (${s.charCountNoSpaces}자)`
      ];
      if (section.status !== 'normal') {
        indicators.push('length_skew');
        reasons.push(
          `분량 편중 구간 ${section.index + 1} 내부 (평균 대비 ${section.avgRatio.toFixed(2)}배)`
        );
      }
      if (overallStatus !== 'normal') {
        indicators.unshift('overall_tilt');
      }
      tooltipRegistry.set(tipId, {
        title: `문장 ${s.sentenceIndex + 1} · 종결 패턴 반복 (${run.pattern})`,
        severity: run.status,
        indicators,
        reasons
      });
      html += `<span class="hl-sent hl-sent-${run.status}" data-tip-id="${tipId}" tabindex="0">${inner}</span>`;
    } else {
      html += inner;
    }

    cursor = Math.max(cursor, relEnd);
  }

  if (cursor < section.text.length) {
    html += renderTokensHtml(
      section.text.slice(cursor),
      section,
      undefined,
      keywordMap,
      overallStatus,
      `s${section.index}-tail`
    );
  }

  return html;
}

function updateAnalyzeBtn() {
  const btn = document.getElementById('mcp-analyze-btn') as HTMLButtonElement | null;
  if (!btn) return;
  btn.disabled = state.analyzing || !state.text.trim();
  btn.textContent = state.analyzing ? '분석 중...' : '기울기 분석 실행';
}

function syncInputsFromState() {
  const textarea = document.getElementById('mcp-textarea') as HTMLTextAreaElement | null;
  if (textarea && textarea.value !== state.text) {
    textarea.value = state.text;
  }
  const slider = document.getElementById('mcp-sensitivity') as HTMLInputElement | null;
  if (slider) slider.value = String(state.sensitivity);
  const sensLabel = document.getElementById('mcp-sens-val');
  if (sensLabel) sensLabel.textContent = `${state.sensitivity}`;

  document.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.preset === state.preset);
  });

  const statsEl = document.getElementById('mcp-basic-stats');
  if (statsEl) {
    const trimmed = state.text.replace(/\r\n/g, '\n').trim();
    const chars = state.text.replace(/\r\n/g, '\n').length;
    const noSpace = state.text.replace(/\s/g, '').length;
    const paras = trimmed ? trimmed.split(/\n\s*\n+/).filter((p) => p.trim()).length : 0;
    statsEl.textContent = `${chars.toLocaleString()}자 (공백 제외 ${noSpace.toLocaleString()}자) · ${paras}개 구간`;
  }
  updateAnalyzeBtn();
}

function renderAlerts() {
  const errEl = document.getElementById('mcp-error');
  const okEl = document.getElementById('mcp-status');
  if (errEl) {
    errEl.textContent = state.errorMsg;
    errEl.hidden = !state.errorMsg;
  }
  if (okEl) {
    okEl.textContent = state.statusMsg;
    okEl.hidden = !state.statusMsg;
  }
}

function renderImportErrorPopup() {
  const overlay = document.getElementById('mcp-import-error-overlay');
  const msgEl = document.getElementById('mcp-import-error-msg');
  if (!overlay || !msgEl) return;

  if (!state.importErrorFile) {
    overlay.hidden = true;
    return;
  }

  msgEl.innerHTML = `해당 <strong>${escapeHtml(state.importErrorFile)}</strong> 리포트를 불러올 수 없습니다.`;
  overlay.hidden = false;
}

function renderReportPanel() {
  const host = document.getElementById('mcp-report-panel');
  if (!host) return;

  const nextDefault = getNextUntitledName();

  const r = state.activeReport;
  const activeReportHtml = !r
    ? `<div class="empty-box"><strong>표시 중인 진단 리포트가 없습니다</strong><span>위에서 리포트를 작성하거나 상단의 <b>리포트 불러오기</b>로 JSON 파일을 열어 확인하세요.</span></div>`
    : `
      <div class="report-card">
        <div class="report-card-head">
          <div class="report-card-title-area">
            <span class="badge ${r.sourceType === 'agent_skill' ? 'badge-skill' : 'badge-snap'}">
              ${r.sourceType === 'agent_skill' ? 'Agent Skill (texttilt-diagnose)' : '결정론적 스냅샷'}
            </span>
            ${
              state.isRenaming
                ? `<div class="rename-row">
                    <input id="mcp-rename-input" type="text" value="${escapeHtml(state.renameValue)}" />
                    <button id="mcp-rename-save" type="button" class="btn-primary btn-sm">저장</button>
                    <button id="mcp-rename-cancel" type="button" class="btn-ghost btn-sm">취소</button>
                  </div>`
                : `<div class="title-row">
                    <h4 class="report-title">${escapeHtml(r.title)}</h4>
                    <button id="mcp-rename-start" type="button" class="btn-ghost btn-sm">이름 수정</button>
                  </div>`
            }
          </div>
          <div class="report-card-actions">
            <button id="mcp-download-btn" type="button" class="btn-primary btn-sm">JSON 다운로드</button>
            <button id="mcp-delete-report-btn" type="button" class="btn-danger btn-sm">삭제</button>
          </div>
        </div>

        <div class="overall-box">
          <strong>종합 구조 진단 요약</strong>
          <p>${formatSectionBold(r.overallDiagnosis)}</p>
        </div>

        <div class="finding-list">
          ${r.findings
            .map(
              (f, idx) => `
            <div class="finding-item f-${f.severity}">
              <div class="finding-head">
                <span class="badge sev-${f.severity}">${severityText(f.severity)}</span>
                <span class="metric-tag">${escapeHtml(f.metricLabel)}</span>
                <strong>${idx + 1}.</strong>
              </div>
              <p class="finding-ev"><b>지표 근거:</b> ${formatSectionBold(f.metricEvidence)}</p>
              <p class="finding-guide"><b>개선 가이드:</b> ${formatSectionBold(f.revisionGuide)}</p>
            </div>
          `
            )
            .join('')}
        </div>
      </div>
    `;

  host.innerHTML = `
    <div class="panel">
      <h3>진단 리포트</h3>
      <div class="type-toggle" role="group" aria-label="리포트 유형 선택">
        <button type="button" class="type-btn ${state.draftType === 'agent_skill' ? 'active' : ''}" data-rtype="agent_skill">Agent Skill 진단</button>
        <button type="button" class="type-btn ${state.draftType === 'deterministic_snapshot' ? 'active' : ''}" data-rtype="deterministic_snapshot">결정론적 스냅샷</button>
      </div>
      <div class="save-row">
        <input id="mcp-report-title" type="text" value="${escapeHtml(state.draftTitle)}" placeholder="${escapeHtml(nextDefault)}" />
        <button id="mcp-create-report-btn" type="button" class="btn-primary" ${!state.analysis || !state.text.trim() ? 'disabled' : ''}>리포트 작성</button>
        ${
          state.canSendMessage
            ? `<button id="mcp-ask-skill-btn" type="button" class="btn-ghost" ${!state.analysis || !state.text.trim() ? 'disabled' : ''}>대화창에 Skill 심화 진단 요청</button>`
            : ''
        }
      </div>
      ${
        state.draftType === 'agent_skill'
          ? `<input id="mcp-report-memo" type="text" class="memo-input" value="${escapeHtml(state.draftMemo)}" placeholder="종합 진단 요약 메모(비워두면 자동 생성)" />`
          : ''
      }
      ${activeReportHtml}
    </div>
  `;

  host.querySelectorAll<HTMLButtonElement>('[data-rtype]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.draftType = btn.dataset.rtype as ReportSourceType;
      renderReportPanel();
    });
  });

  const titleInput = document.getElementById(
    'mcp-report-title'
  ) as HTMLInputElement | null;
  titleInput?.addEventListener('input', () => {
    state.draftTitle = titleInput.value;
    state.isCustomDraftTitle = true;
  });
  titleInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      createLocalReport();
    }
  });

  const memoInput = document.getElementById(
    'mcp-report-memo'
  ) as HTMLInputElement | null;
  memoInput?.addEventListener('input', () => {
    state.draftMemo = memoInput.value;
  });

  document
    .getElementById('mcp-create-report-btn')
    ?.addEventListener('click', () => createLocalReport());

  document
    .getElementById('mcp-ask-skill-btn')
    ?.addEventListener('click', () => void askAgentDeepDiagnosis());

  document
    .getElementById('mcp-download-btn')
    ?.addEventListener('click', () => {
      if (state.activeReport) downloadReportJson(state.activeReport);
    });

  document
    .getElementById('mcp-delete-report-btn')
    ?.addEventListener('click', () => {
      if (!state.activeReport) return;
      const oldTitle = state.activeReport.title;
      state.activeReport = null;
      state.isRenaming = false;
      state.statusMsg = `"${oldTitle}" 리포트가 삭제되었습니다.`;
      renderAlerts();
      renderReportPanel();
    });

  document
    .getElementById('mcp-rename-start')
    ?.addEventListener('click', () => {
      if (!state.activeReport) return;
      state.renameValue = state.activeReport.title;
      state.isRenaming = true;
      renderReportPanel();
    });

  const renameInput = document.getElementById(
    'mcp-rename-input'
  ) as HTMLInputElement | null;
  renameInput?.addEventListener('input', () => {
    state.renameValue = renameInput.value;
  });
  const submitRename = () => {
    if (!state.activeReport) return;
    const trimmed = state.renameValue.trim();
    if (!trimmed) {
      state.errorMsg = '리포트 이름을 비워둘 수 없습니다.';
      renderAlerts();
      return;
    }
    state.activeReport = { ...state.activeReport, title: trimmed };
    state.isRenaming = false;
    state.errorMsg = '';
    state.statusMsg = `리포트 이름이 "${trimmed}"(으)로 수정되었습니다.`;
    renderAlerts();
    renderReportPanel();
  };
  renameInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submitRename();
    } else if (e.key === 'Escape') {
      state.isRenaming = false;
      renderReportPanel();
    }
  });
  document
    .getElementById('mcp-rename-save')
    ?.addEventListener('click', submitRename);
  document
    .getElementById('mcp-rename-cancel')
    ?.addEventListener('click', () => {
      state.isRenaming = false;
      renderReportPanel();
    });
}

function renderResults() {
  const container = document.getElementById('mcp-results');
  if (!container) return;

  tooltipRegistry.clear();
  hideTooltip();

  const a = state.analysis;
  if (!a) {
    container.innerHTML = `
      <div class="empty-box">
        <strong>텍스트를 붙여넣고 "기울기 분석 실행"을 눌러보세요</strong>
      </div>
    `;
    syncReportActionButtons();
    return;
  }

  const keywordMap = new Map<string, KeywordMetric>();
  for (const kw of a.repetition.keywords) keywordMap.set(kw.term, kw);

  const runMap = new Map<number, EndingRun>();
  for (const run of a.monotony.endingRuns) {
    for (const idx of run.sentenceIndices) runMap.set(idx, run);
  }

  const sentBySec = new Map<number, SentenceMetric[]>();
  for (const s of a.sentences) {
    const arr = sentBySec.get(s.sectionIndex) ?? [];
    arr.push(s);
    sentBySec.set(s.sectionIndex, arr);
  }

  const scaleMax = Math.max(
    a.thresholds.sectionSkewCritical * 1.15,
    a.lengthSkew.maxAvgRatio * 1.12,
    2.4
  );

  const kpiHtml = `
    <div class="kpi-grid">
      <div class="kpi sev-border-${a.summary.status}">
        <div class="kpi-head">
          <span>전체 기울기 점수</span>
          <span class="badge sev-${a.summary.status}">${a.summary.grade}</span>
        </div>
        <div class="kpi-val">${a.summary.overallTiltScore.toFixed(1)}점</div>
        <div class="kpi-sub">심각 ${a.summary.criticalCount}건 · 주의 ${a.summary.warningCount}건</div>
      </div>
      <div class="kpi sev-border-${a.lengthSkew.status}">
        <div class="kpi-head">
          <span>구간 분량 편중</span>
          <span class="badge sev-${a.lengthSkew.status}">${severityText(a.lengthSkew.status)}</span>
        </div>
        <div class="kpi-val">${a.lengthSkew.score.toFixed(1)}점</div>
        <div class="kpi-sub">${
          a.lengthSkew.dominantSectionIndex >= 0
            ? `최대 <strong class="sec-bold">구간 ${a.lengthSkew.dominantSectionIndex + 1}</strong> (평균 대비 ${a.lengthSkew.maxAvgRatio.toFixed(2)}배)`
            : '구간 없음'
        }</div>
      </div>
      <div class="kpi sev-border-${a.repetition.status}">
        <div class="kpi-head">
          <span>반복 · 어휘 다양성</span>
          <span class="badge sev-${a.repetition.status}">${severityText(a.repetition.status)}</span>
        </div>
        <div class="kpi-val">${a.repetition.score.toFixed(1)}점</div>
        <div class="kpi-sub">MATTR ${(a.repetition.mattr * 100).toFixed(1)}% · 경고 키워드 ${a.repetition.flaggedKeywordCount}개</div>
      </div>
      <div class="kpi sev-border-${a.monotony.status}">
        <div class="kpi-head">
          <span>문장 패턴 단조로움</span>
          <span class="badge sev-${a.monotony.status}">${severityText(a.monotony.status)}</span>
        </div>
        <div class="kpi-val">${a.monotony.score.toFixed(1)}점</div>
        <div class="kpi-sub">길이 CV ${(a.monotony.lengthCv * 100).toFixed(1)}% · 연속 종결 ${a.monotony.endingRuns.length}곳</div>
      </div>
    </div>
  `;

  const barsHtml = a.lengthSkew.sections
    .map((sec) => {
      const pct = Math.min(100, Math.max(4, (sec.avgRatio / scaleMax) * 100));
      return `
        <div class="bar-row">
          <div class="bar-meta">
            <strong class="sec-bold">${escapeHtml(sec.label)}</strong>
            <span>${sec.avgRatio.toFixed(2)}배 · ${(sec.shareRatio * 100).toFixed(1)}% · ${sec.charCountNoSpaces}자</span>
          </div>
          <div class="bar-track">
            <div class="bar-fill fill-${sec.status}" style="width:${pct}%"></div>
          </div>
        </div>
      `;
    })
    .join('');

  const keywordsHtml =
    a.repetition.keywords.length === 0
      ? '<span class="muted">2회 이상 반복된 핵심어가 없습니다.</span>'
      : a.repetition.keywords
          .slice(0, 10)
          .map(
            (kw) =>
              `<span class="kw-pill kw-${kw.status}">${escapeHtml(kw.term)} <b>${kw.count}회</b> (${(kw.rate * 100).toFixed(1)}%)</span>`
          )
          .join('');

  const sectionsHtml = a.lengthSkew.sections
    .map((sec) => {
      const body = renderSectionBodyHtml(
        sec,
        sentBySec.get(sec.index) ?? [],
        runMap,
        keywordMap,
        a.summary.status
      );
      return `
        <article class="doc-sec sec-status-${sec.status}">
          <div class="doc-sec-head">
            <strong class="sec-bold">${escapeHtml(sec.label)}</strong>
            <span>${(sec.shareRatio * 100).toFixed(1)}% · 평균 대비 ${sec.avgRatio.toFixed(2)}배</span>
          </div>
          <p class="doc-sec-text">${body}</p>
        </article>
      `;
    })
    .join('');

  const findingsHtml =
    state.findings.length === 0
      ? '<div class="balanced-box">현재 임계치 기준으로 균형 잡힌 문서 구조입니다.</div>'
      : state.findings
          .map(
            (f, idx) => `
          <div class="finding-item f-${f.severity}">
            <div class="finding-head">
              <span class="badge sev-${f.severity}">${severityText(f.severity)}</span>
              <span class="metric-tag">${escapeHtml(f.metricLabel)}</span>
              <strong>${idx + 1}. ${formatSectionBold(f.title)}</strong>
            </div>
            <p class="finding-ev">${formatSectionBold(f.evidence)}</p>
            <p class="finding-guide"><b>수정 방향:</b> ${formatSectionBold(f.revisionGuide)}</p>
          </div>
        `
          )
          .join('');

  container.innerHTML = `
    ${kpiHtml}

    <div class="panel">
      <h3>구간별 분량 편중</h3>
      <div class="bars">${barsHtml}</div>
    </div>

    <div class="panel">
      <h3>상위 반복 · 집중 키워드</h3>
      <div class="kw-list">${keywordsHtml}</div>
    </div>

    <div class="panel">
      <div class="panel-head">
        <h3>본문 진단</h3>
        <span class="muted">하이라이트에 마우스를 올리면 4대 지표 근거가 표시됩니다</span>
      </div>
      <div class="doc-list">${sectionsHtml}</div>
    </div>

    <div class="panel">
      <h3>기본 진단</h3>
      <div class="finding-list">${findingsHtml}</div>
    </div>
  `;

  syncReportActionButtons();
}

function renderAll() {
  syncInputsFromState();
  renderAlerts();
  renderImportErrorPopup();
  renderResults();
  renderReportPanel();
}

function bindStaticListeners() {
  const textarea = document.getElementById(
    'mcp-textarea'
  ) as HTMLTextAreaElement | null;
  textarea?.addEventListener('input', () => {
    state.text = textarea.value;
    state.sourceDocId = 'mcp-app-input';
    syncInputsFromState();
    scheduleLiveAnalyze();
  });

  const fileInput = document.getElementById(
    'mcp-import-file'
  ) as HTMLInputElement | null;
  document
    .getElementById('mcp-import-btn')
    ?.addEventListener('click', () => fileInput?.click());
  fileInput?.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (file) void handleImportReportFile(file);
  });

  const errorOverlay = document.getElementById('mcp-import-error-overlay');
  errorOverlay?.addEventListener('click', () => {
    state.importErrorFile = null;
    renderImportErrorPopup();
  });
  errorOverlay?.addEventListener('touchend', (e) => {
    e.preventDefault();
    state.importErrorFile = null;
    renderImportErrorPopup();
  });

  document
    .getElementById('mcp-clear-btn')
    ?.addEventListener('click', () => {
      state.text = '';
      state.analysis = null;
      state.findings = [];
      state.activeReport = null;
      state.isRenaming = false;
      state.draftTitle = '';
      state.draftMemo = '';
      state.errorMsg = '';
      state.statusMsg = '';
      renderAll();
    });

  document
    .getElementById('mcp-analyze-btn')
    ?.addEventListener('click', () => void runAnalyzeViaMcp());

  document.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextPreset = btn.dataset.preset as PresetId;
      state.preset = nextPreset;
      syncInputsFromState();
      if (state.text.trim()) void runAnalyzeViaMcp();
    });
  });

  const slider = document.getElementById(
    'mcp-sensitivity'
  ) as HTMLInputElement | null;
  slider?.addEventListener('input', () => {
    state.sensitivity = Number(slider.value);
    syncInputsFromState();
  });
  slider?.addEventListener('change', () => {
    if (state.text.trim()) void runAnalyzeViaMcp();
  });

  const resultsEl = document.getElementById('mcp-results');
  resultsEl?.addEventListener('mouseover', (e) => {
    const target = (e.target as HTMLElement).closest<HTMLElement>('[data-tip-id]');
    if (!target?.dataset.tipId) return;
    showTooltip(target.dataset.tipId, target);
  });
  resultsEl?.addEventListener('mouseout', (e) => {
    const target = (e.target as HTMLElement).closest<HTMLElement>('[data-tip-id]');
    if (target) hideTooltip();
  });
  resultsEl?.addEventListener('click', (e) => {
    const target = (e.target as HTMLElement).closest<HTMLElement>('[data-tip-id]');
    if (target?.dataset.tipId) {
      e.stopPropagation();
      showTooltip(target.dataset.tipId, target);
    } else {
      hideTooltip();
    }
  });
}

// Register MCP App handlers BEFORE app.connect()
app.ontoolinput = ({ arguments: args }) => {
  const input = (args ?? {}) as {
    text?: string;
    preset?: PresetId;
    sensitivity?: number;
  };
  if (typeof input.text === 'string' && input.text.length > 0) {
    state.text = input.text;
  }
  if (input.preset) state.preset = input.preset;
  if (typeof input.sensitivity === 'number') {
    state.sensitivity = input.sensitivity;
  }
  syncInputsFromState();
};

app.ontoolresult = (result) => {
  const data = parseToolJson<AppBootstrapPayload>(result);
  applyBootstrap(data);
};

app.onhostcontextchanged = (ctx) => {
  if (ctx.theme) applyDocumentTheme(ctx.theme);
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
};

async function init() {
  bindStaticListeners();
  renderAll();
  await app.connect();
  const ctx = app.getHostContext();
  if (ctx?.theme) applyDocumentTheme(ctx.theme);
  if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  const caps = app.getHostCapabilities();
  state.canSendMessage = Boolean(caps?.message);
  renderReportPanel();
}

void init();
