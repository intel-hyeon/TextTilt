import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function buildMcpAppHtml() {
  const entryFile = path.resolve(__dirname, 'ui/app.ts');
  const outDir = path.resolve(__dirname, '../assets');
  const outFile = path.join(outDir, 'analyzer.html');

  const bundled = await esbuild.build({
    entryPoints: [entryFile],
    bundle: true,
    write: false,
    format: 'iife',
    platform: 'browser',
    target: 'es2022',
    minify: true
  });

  const jsCode = bundled.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');

  const html = `<!doctype html>
<html lang="ko">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>TextTilt MCP 분석기</title>
  <style>
    :root {
      --bg: var(--color-background-primary, #f8fafc);
      --surface: var(--color-background-secondary, #ffffff);
      --surface-alt: var(--color-background-tertiary, #f1f5f9);
      --text: var(--color-text-primary, #0f172a);
      --muted: var(--color-text-secondary, #475569);
      --border: var(--color-border-primary, #cbd5e1);
      --accent: #0f172a;
      --amber: #f59e0b;
      --coral: #f43f5e;
      --emerald: #10b981;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 16px;
      background: var(--bg);
      color: var(--text);
      font-family: var(--font-sans, 'Pretendard', 'Noto Sans KR', system-ui, sans-serif);
      font-size: 14px;
      line-height: 1.55;
    }
    .wrap { max-width: 880px; margin: 0 auto; display: flex; flex-direction: column; gap: 14px; }
    .head {
      display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px;
      padding: 12px 14px; border-radius: 12px; background: #0f172a; color: #f8fafc;
    }
    .head h1 { margin: 0; font-size: 16px; font-weight: 800; }
    .head span { font-size: 12px; color: #94a3b8; }
    .panel {
      background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 14px;
      display: flex; flex-direction: column; gap: 10px;
    }
    .panel h3 { margin: 0; font-size: 14px; font-weight: 800; }
    .panel-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px; }
    .muted { font-size: 12px; color: var(--muted); }
    .row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
    .chip-bar { display: flex; flex-wrap: wrap; gap: 6px; }
    .chip {
      padding: 6px 11px; border-radius: 9px; border: 1px solid var(--border);
      background: var(--surface-alt); color: var(--text); font-size: 12px; font-weight: 700; cursor: pointer;
    }
    .chip.active { background: #0f172a; color: #fff; border-color: #0f172a; }
    textarea {
      width: 100%; min-height: 170px; padding: 12px; border-radius: 10px;
      border: 1.5px solid var(--border); background: var(--bg); color: var(--text);
      font: inherit; line-height: 1.65; resize: vertical;
    }
    textarea:focus, input[type="text"]:focus { outline: none; border-color: #1e293b; }
    .controls { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; }
    .preset-group { display: inline-flex; gap: 6px; }
    .sens-box { display: inline-flex; align-items: center; gap: 8px; font-size: 12px; font-weight: 700; }
    .btn-primary {
      padding: 9px 16px; border-radius: 10px; border: none; background: #0f172a; color: #fff;
      font-weight: 700; font-size: 13px; cursor: pointer;
    }
    .btn-primary:disabled { opacity: 0.45; cursor: not-allowed; }
    .btn-ghost {
      padding: 7px 12px; border-radius: 9px; border: 1px solid var(--border);
      background: var(--surface); color: var(--text); font-weight: 700; font-size: 12px; cursor: pointer;
    }
    .alert { padding: 10px 12px; border-radius: 10px; font-size: 13px; font-weight: 600; }
    .alert-err { background: #fff1f2; border: 1px solid #fecdd3; color: #be123c; }
    .alert-ok { background: #ecfdf5; border: 1px solid #a7f3d0; color: #065f46; }
    .empty-box {
      padding: 20px; border-radius: 12px; border: 1.5px dashed var(--border);
      background: var(--surface); display: flex; flex-direction: column; gap: 6px; color: var(--muted);
    }
    .empty-box strong { color: var(--text); }
    .kpi-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; }
    @media (min-width: 680px) { .kpi-grid { grid-template-columns: repeat(4, 1fr); } }
    .kpi {
      background: var(--surface); border: 1px solid var(--border); border-radius: 12px;
      padding: 12px; display: flex; flex-direction: column; gap: 4px;
    }
    .sev-border-normal { border-top: 3px solid var(--emerald); }
    .sev-border-warning { border-top: 3px solid var(--amber); }
    .sev-border-critical { border-top: 3px solid var(--coral); }
    .kpi-head { display: flex; justify-content: space-between; align-items: center; font-size: 12px; color: var(--muted); font-weight: 700; }
    .kpi-val { font-size: 20px; font-weight: 800; font-variant-numeric: tabular-nums; }
    .kpi-sub { font-size: 12px; color: var(--muted); }
    .badge { padding: 2px 7px; border-radius: 999px; font-size: 11px; font-weight: 700; }
    .sev-normal { background: #d1fae5; color: #065f46; }
    .sev-warning { background: #fef3c7; color: #92400e; }
    .sev-critical { background: #ffe4e6; color: #be123c; }
    .sec-bold { font-weight: 800; }
    .bars { display: flex; flex-direction: column; gap: 8px; }
    .bar-meta { display: flex; justify-content: space-between; font-size: 12px; margin-bottom: 3px; }
    .bar-track { height: 14px; border-radius: 6px; background: var(--surface-alt); overflow: hidden; }
    .bar-fill { height: 100%; border-radius: 6px; }
    .fill-normal { background: #334155; }
    .fill-warning { background: #f59e0b; }
    .fill-critical { background: #f43f5e; }
    .kw-list { display: flex; flex-wrap: wrap; gap: 6px; }
    .kw-pill {
      padding: 4px 10px; border-radius: 999px; font-size: 12px; border: 1px solid var(--border);
      background: var(--surface-alt);
    }
    .kw-warning { background: #fffbeb; border-color: #f59e0b; color: #92400e; }
    .kw-critical { background: #fff1f2; border-color: #f43f5e; color: #be123c; }
    .doc-list { display: flex; flex-direction: column; gap: 10px; }
    .doc-sec {
      padding: 12px; border-radius: 10px; border: 1px solid var(--border); background: var(--bg);
    }
    .sec-status-warning { border-left: 4px solid #f59e0b; }
    .sec-status-critical { border-left: 4px solid #f43f5e; }
    .doc-sec-head { display: flex; justify-content: space-between; font-size: 12px; color: var(--muted); margin-bottom: 6px; }
    .doc-sec-text { margin: 0; white-space: pre-wrap; line-height: 1.7; word-break: keep-all; }
    .hl-mark { color: inherit; padding: 1px 3px; border-radius: 4px; cursor: help; }
    .hl-warning { background: rgba(245, 158, 11, 0.3); box-shadow: inset 0 -2px 0 #d97706; }
    .hl-critical { background: rgba(244, 63, 94, 0.28); box-shadow: inset 0 -2px 0 #e11d48; }
    .hl-sent { padding: 1px 2px; border-radius: 4px; cursor: help; }
    .hl-sent-warning { background: rgba(254, 243, 199, 0.72); text-decoration: underline wavy #d97706; }
    .hl-sent-critical { background: rgba(255, 228, 230, 0.75); text-decoration: underline wavy #e11d48; }
    .finding-list { display: flex; flex-direction: column; gap: 8px; }
    .finding-item { padding: 10px 12px; border-radius: 10px; border: 1px solid var(--border); background: var(--bg); }
    .f-critical { border-left: 4px solid #f43f5e; }
    .f-warning { border-left: 4px solid #f59e0b; }
    .finding-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-bottom: 4px; }
    .metric-tag { background: #0f172a; color: #fff; padding: 2px 7px; border-radius: 6px; font-size: 11px; font-weight: 700; }
    .finding-ev, .finding-guide { margin: 4px 0 0; font-size: 12.5px; }
    .balanced-box { padding: 12px; border-radius: 10px; background: #ecfdf5; color: #065f46; font-weight: 600; }
    .save-row { display: flex; flex-wrap: wrap; gap: 8px; }
    .save-row input[type="text"], .memo-input, .rename-row input[type="text"] {
      flex: 1; min-width: 180px; padding: 8px 10px; border-radius: 9px;
      border: 1.5px solid var(--border); background: var(--bg); color: var(--text); font: inherit;
    }
    .save-row input[type="text"]::placeholder,
    .memo-input::placeholder,
    .rename-row input[type="text"]::placeholder {
      color: #94a3b8;
    }
    .memo-input { width: 100%; font-size: 12.5px; }
    .row-actions { display: inline-flex; flex-wrap: wrap; gap: 6px; }
    .type-toggle {
      display: grid; grid-template-columns: repeat(2, 1fr); gap: 5px;
      background: var(--surface-alt); padding: 4px; border-radius: 9px;
    }
    .type-btn {
      padding: 7px 10px; border: none; border-radius: 7px; background: transparent;
      color: var(--muted); font-size: 12.5px; font-weight: 700; cursor: pointer;
    }
    .type-btn.active { background: var(--surface); color: var(--text); box-shadow: 0 1px 2px rgba(15,23,42,0.08); }
    .report-card {
      padding: 12px; border-radius: 10px; border: 1px solid var(--border); background: var(--bg);
      display: flex; flex-direction: column; gap: 10px;
    }
    .report-card-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-start; gap: 8px; }
    .report-card-title-area { flex: 1; min-width: 180px; display: flex; flex-direction: column; gap: 6px; }
    .title-row, .rename-row, .report-card-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
    .report-title { margin: 0; font-size: 15px; font-weight: 800; }
    .badge-skill { background: #e0e7ff; color: #3730a3; }
    .badge-snap { background: #e2e8f0; color: #334155; }
    .btn-sm { padding: 6px 10px; font-size: 12px; }
    .btn-danger {
      padding: 6px 10px; border-radius: 9px; border: 1px solid #f43f5e;
      background: #fff; color: #e11d48; font-weight: 700; font-size: 12px; cursor: pointer;
    }
    .overall-box { padding: 11px 12px; border-radius: 10px; background: #0f172a; color: #f8fafc; }
    .overall-box > strong { display: block; font-size: 11.5px; color: #fde68a; margin-bottom: 4px; }
    .overall-box p { margin: 0; font-size: 13px; line-height: 1.55; }
    .import-overlay {
      position: fixed; inset: 0; z-index: 120; background: rgba(15,23,42,0.42);
      display: grid; place-items: center; padding: 16px; cursor: pointer;
    }
    .import-overlay[hidden] { display: none; }
    .import-popup {
      width: 100%; max-width: 340px; background: #fff; color: #0f172a;
      border: 1.5px solid #f43f5e; border-radius: 14px; padding: 18px 16px;
      text-align: center; box-shadow: 0 16px 36px rgba(15,23,42,0.28);
      display: flex; flex-direction: column; gap: 8px;
    }
    .import-popup p { margin: 0; font-size: 13.5px; word-break: keep-all; }
    .import-popup strong { color: #e11d48; }
    .import-popup span { font-size: 11.5px; color: #64748b; }
    .sr-only {
      position: absolute; width: 1px; height: 1px; overflow: hidden;
      clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0;
    }
    .hl-tooltip {
      position: fixed; z-index: 90; width: 320px; max-width: calc(100vw - 24px);
      background: #0f172a; color: #f8fafc; border: 1px solid rgba(148,163,184,0.35);
      border-radius: 12px; padding: 12px; box-shadow: 0 12px 28px rgba(15,23,42,0.35);
      pointer-events: none;
    }
    .hl-tooltip.above { transform: translate(-50%, -100%); }
    .hl-tooltip.below { transform: translate(-50%, 0); }
    .tip-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 6px; }
    .tip-label { font-size: 11px; color: #94a3b8; font-weight: 700; margin-bottom: 5px; }
    .tip-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 5px; margin-bottom: 8px; }
    .tip-ind { padding: 4px 7px; border-radius: 7px; font-size: 11px; font-weight: 700; }
    .tip-ind.matched { background: rgba(245,158,11,0.22); border: 1px solid rgba(251,191,36,0.65); color: #fde68a; }
    .tip-ind.dim { background: rgba(30,41,59,0.75); color: #94a3b8; font-weight: 500; }
    .tip-reasons { margin: 0; padding-left: 16px; font-size: 12px; color: #e2e8f0; }
  </style>
</head>
<body>
  <div class="wrap">
    <header class="head">
      <div>
        <h1>TextTilt MCP 분석기</h1>
        <span>텍스트를 붙여넣으면 해당 텍스트의 정보 기울기를 계산합니다</span>
      </div>
    </header>

    <section class="panel">
      <div class="row">
        <strong>분석 대상 텍스트</strong>
        <div class="row-actions">
          <input id="mcp-import-file" type="file" accept=".json,application/json" class="sr-only" />
          <button id="mcp-import-btn" type="button" class="btn-ghost">리포트 불러오기</button>
          <button id="mcp-clear-btn" type="button" class="btn-ghost">초기화</button>
        </div>
      </div>

      <textarea id="mcp-textarea" placeholder="여기에 분석할 텍스트를 붙여넣으세요. 문단은 빈 줄로 구분됩니다."></textarea>

      <div class="controls">
        <div class="preset-group" role="group" aria-label="문서 프리셋">
          <button type="button" class="chip active" data-preset="proposal">기획서</button>
          <button type="button" class="chip" data-preset="speech">발표 대본</button>
          <button type="button" class="chip" data-preset="report">보고서</button>
        </div>

        <label class="sens-box">
          <span>민감도</span>
          <input id="mcp-sensitivity" type="range" min="10" max="90" step="5" value="50" />
          <span id="mcp-sens-val">50</span>
        </label>

        <button id="mcp-analyze-btn" type="button" class="btn-primary" disabled>기울기 분석 실행</button>
      </div>
      <div id="mcp-basic-stats" class="muted"></div>
    </section>

    <div id="mcp-error" class="alert alert-err" hidden></div>
    <div id="mcp-status" class="alert alert-ok" hidden></div>

    <div id="mcp-results"></div>
    <div id="mcp-report-panel"></div>
  </div>

  <div id="mcp-tooltip" class="hl-tooltip" role="tooltip" hidden></div>
  <div id="mcp-import-error-overlay" class="import-overlay" role="alertdialog" aria-modal="true" hidden>
    <div class="import-popup">
      <p id="mcp-import-error-msg"></p>
      <span>클릭하거나 터치하면 닫힙니다.</span>
    </div>
  </div>
  <script>${jsCode}</script>
</body>
</html>
`;

  await fs.mkdir(outDir, { recursive: true });
  await fs.writeFile(outFile, html, 'utf8');
  console.log(
    `[TextTilt MCP UI] Built self-contained MCP App HTML: ${outFile} (${(Buffer.byteLength(html, 'utf8') / 1024).toFixed(1)} KB)`
  );
}

buildMcpAppHtml().catch((err) => {
  console.error(err);
  process.exit(1);
});
