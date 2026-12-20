import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables
} from '@modelcontextprotocol/ext-apps';
import {
  normalizeKoreanToken,
  type AnalysisResult,
  type DeterministicFinding,
  type EndingRun,
  type KeywordMetric,
  type LocalDocumentMeta,
  type PresetId,
  type SampleDocument,
  type SectionMetric,
  type SentenceMetric,
  type SeverityLevel
} from '@texttilt/core';

interface AppBootstrapPayload {
  samples: SampleDocument[];
  documents: LocalDocumentMeta[];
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

const FOUR_INDICATORS: { key: IndicatorKey; label: string }[] = [
  { key: 'overall_tilt', label: '전체 기울기' },
  { key: 'length_skew', label: '구간 분량 편중' },
  { key: 'repetition_diversity', label: '반복·어휘 다양성' },
  { key: 'sentence_monotony', label: '문장 패턴 단조로움' }
];

const TOKEN_SCAN_REGEX = /[\p{L}\p{N}]+(?:[.-][\p{L}\p{N}]+)*/gu;

const state: {
  samples: SampleDocument[];
  documents: LocalDocumentMeta[];
  text: string;
  sourceDocId: string;
  selectedSampleId: string | null;
  selectedLocalDocId: string | null;
  preset: PresetId;
  sensitivity: number;
  analysis: AnalysisResult | null;
  findings: DeterministicFinding[];
  analyzing: boolean;
  saving: boolean;
  reportTitle: string;
  statusMsg: string;
  errorMsg: string;
  canSendMessage: boolean;
} = {
  samples: [],
  documents: [],
  text: '',
  sourceDocId: 'mcp-app-input',
  selectedSampleId: null,
  selectedLocalDocId: null,
  preset: 'proposal',
  sensitivity: 50,
  analysis: null,
  findings: [],
  analyzing: false,
  saving: false,
  reportTitle: '',
  statusMsg: '',
  errorMsg: '',
  canSendMessage: false
};

const app = new App({ name: 'TextTilt', version: '0.5.0' }, {});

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
  if (Array.isArray(data.samples)) state.samples = data.samples;
  if (Array.isArray(data.documents)) state.documents = data.documents;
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

async function runAnalyzeViaMcp() {
  const trimmed = state.text.trim();
  if (!trimmed) {
    state.analysis = null;
    state.findings = [];
    state.errorMsg = '분석할 텍스트를 붙여넣거나 샘플/로컬 문서를 선택하세요.';
    renderResults();
    renderAlerts();
    return;
  }

  state.analyzing = true;
  state.errorMsg = '';
  state.statusMsg = '';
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
  } catch (err) {
    state.errorMsg =
      (err as Error).message || 'MCP 서버 분석 호출에 실패했습니다.';
    renderAlerts();
  } finally {
    state.analyzing = false;
    updateAnalyzeBtn();
  }
}

async function loadLocalDocViaMcp(docId: string) {
  state.errorMsg = '';
  state.statusMsg = '';
  try {
    const res = await app.callServerTool({
      name: 'read_local_document',
      arguments: { documentId: docId }
    });
    const doc = parseToolJson<{ id: string; filename: string; content: string }>(
      res
    );
    if (!doc?.content) throw new Error('로컬 문서를 읽지 못했습니다.');

    state.text = doc.content;
    state.selectedSampleId = null;
    state.selectedLocalDocId = doc.id;
    state.sourceDocId = doc.id;
    if (doc.filename.includes('speech')) state.preset = 'speech';
    else if (doc.filename.includes('report')) state.preset = 'report';
    else state.preset = 'proposal';

    syncInputsFromState();
    renderChips();
    await runAnalyzeViaMcp();
  } catch (err) {
    state.errorMsg = (err as Error).message || '문서 로드에 실패했습니다.';
    renderAlerts();
  }
}

async function saveReportViaMcp() {
  if (!state.analysis || !state.text.trim()) return;
  state.saving = true;
  state.errorMsg = '';
  state.statusMsg = '';
  renderAlerts();

  try {
    const existingRes = await app.callServerTool({
      name: 'list_diagnosis_reports',
      arguments: {}
    });
    const existingList =
      parseToolJson<{ reports: { title: string }[] }>(existingRes)?.reports ?? [];
    const existingSet = new Set(existingList.map((r) => r.title.trim()));

    let title = state.reportTitle.trim();
    if (!title) {
      if (!existingSet.has('이름 없는 리포트')) {
        title = '이름 없는 리포트';
      } else {
        let idx = 1;
        while (existingSet.has(`이름 없는 리포트 (${idx})`)) idx += 1;
        title = `이름 없는 리포트 (${idx})`;
      }
    }

    const findingsPayload = state.findings.map((item) => ({
      sectionIndex: item.sectionIndex,
      keywordTerm: item.keywordTerm,
      targetType:
        item.metricCategory === 'sentence_monotony'
          ? 'sentence_monotony'
          : item.metricCategory === 'repetition_diversity'
            ? item.evidence.includes('집중')
              ? 'keyword_cluster'
              : 'keyword_repetition'
            : 'length_skew',
      metricLabel: item.metricLabel,
      severity: item.severity,
      metricEvidence: item.evidence,
      revisionGuide: item.revisionGuide
    }));

    const overallDiagnosis =
      state.findings.length === 0
        ? `전체 기울기 점수 ${state.analysis.summary.overallTiltScore.toFixed(1)}점(${state.analysis.summary.grade})으로 현재 임계치 기준에서 균형 잡힌 구조입니다.`
        : `전체 기울기 점수 ${state.analysis.summary.overallTiltScore.toFixed(1)}점(${state.analysis.summary.grade}, 심각 ${state.analysis.summary.criticalCount}건·주의 ${state.analysis.summary.warningCount}건)입니다. 최우선 점검 항목은 "${state.findings[0].title}"입니다.`;

    const saveRes = await app.callServerTool({
      name: 'save_diagnosis_report',
      arguments: {
        title,
        sourceText: state.text,
        preset: state.preset,
        sensitivity: state.sensitivity,
        overallDiagnosis,
        findings: findingsPayload
      }
    });

    if (saveRes.isError) {
      throw new Error('MCP 리포트 저장에 실패했습니다.');
    }

    state.statusMsg = `리포트 "${title}"이(가) data/reports/에 저장되었습니다.`;
    state.reportTitle = '';
    const titleEl = document.getElementById(
      'mcp-report-title'
    ) as HTMLInputElement | null;
    if (titleEl) titleEl.value = '';
    renderAlerts();
  } catch (err) {
    state.errorMsg = (err as Error).message || '리포트 저장 중 오류가 발생했습니다.';
    renderAlerts();
  } finally {
    state.saving = false;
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

function renderChips() {
  const sampleHost = document.getElementById('mcp-sample-chips');
  if (sampleHost) {
    sampleHost.innerHTML = state.samples
      .map(
        (s) =>
          `<button type="button" class="chip ${
            state.selectedSampleId === s.id ? 'active' : ''
          }" data-sample-id="${escapeHtml(s.id)}">${escapeHtml(s.categoryLabel)}</button>`
      )
      .join('');
  }

  const docHost = document.getElementById('mcp-local-chips');
  if (docHost) {
    docHost.innerHTML = state.documents
      .map(
        (d) =>
          `<button type="button" class="chip ${
            state.selectedLocalDocId === d.id ? 'active' : ''
          }" data-doc-id="${escapeHtml(d.id)}">${escapeHtml(d.filename)}</button>`
      )
      .join('');
  }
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
        <span>LLM 추론 없이 TextTilt MCP 결정론적 엔진이 4대 기울기 지표와 본문 하이라이트를 즉시 계산합니다.</span>
      </div>
    `;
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

    <div class="panel save-panel">
      <h3>MCP 리포트 저장</h3>
      <div class="save-row">
        <input id="mcp-report-title" type="text" value="${escapeHtml(state.reportTitle)}" placeholder="이름 없는 리포트 (비워두면 자동 순번)" />
        <button id="mcp-save-btn" type="button" class="btn-primary">리포트 저장</button>
        ${
          state.canSendMessage
            ? '<button id="mcp-ask-skill-btn" type="button" class="btn-ghost">대화창에 Skill 심화 진단 요청</button>'
            : ''
        }
      </div>
    </div>
  `;

  const titleInput = document.getElementById(
    'mcp-report-title'
  ) as HTMLInputElement | null;
  titleInput?.addEventListener('input', () => {
    state.reportTitle = titleInput.value;
  });

  document
    .getElementById('mcp-save-btn')
    ?.addEventListener('click', () => void saveReportViaMcp());

  document
    .getElementById('mcp-ask-skill-btn')
    ?.addEventListener('click', () => void askAgentDeepDiagnosis());
}

function renderAll() {
  syncInputsFromState();
  renderChips();
  renderAlerts();
  renderResults();
}

function bindStaticListeners() {
  const textarea = document.getElementById(
    'mcp-textarea'
  ) as HTMLTextAreaElement | null;
  textarea?.addEventListener('input', () => {
    state.text = textarea.value;
    state.selectedSampleId = null;
    state.selectedLocalDocId = null;
    state.sourceDocId = 'mcp-app-input';
    syncInputsFromState();
    renderChips();
  });

  document
    .getElementById('mcp-clear-btn')
    ?.addEventListener('click', () => {
      state.text = '';
      state.selectedSampleId = null;
      state.selectedLocalDocId = null;
      state.analysis = null;
      state.findings = [];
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

  document
    .getElementById('mcp-sample-chips')
    ?.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>(
        '[data-sample-id]'
      );
      if (!btn) return;
      const sample = state.samples.find((s) => s.id === btn.dataset.sampleId);
      if (!sample) return;
      state.text = sample.content;
      state.preset = sample.preset;
      state.selectedSampleId = sample.id;
      state.selectedLocalDocId = null;
      state.sourceDocId = sample.id;
      syncInputsFromState();
      renderChips();
      void runAnalyzeViaMcp();
    });

  document.getElementById('mcp-local-chips')?.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>(
      '[data-doc-id]'
    );
    if (!btn || !btn.dataset.docId) return;
    void loadLocalDocViaMcp(btn.dataset.docId);
  });

  // Delegated hover & click tooltip for highlighter marks/sentences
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
  if (state.analysis) renderResults();
}

void init();
