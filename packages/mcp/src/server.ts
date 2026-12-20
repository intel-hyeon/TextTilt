import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  SAMPLE_DOCUMENTS,
  analyzeText,
  buildDeterministicFindings,
  toPortableReport,
  type DiagnosisReport,
  type PresetId
} from '@texttilt/core';
import {
  createLocalStorage,
  getDefaultDataDir,
  sanitizeReportId
} from '@texttilt/core/node-storage';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const TEXTTILT_APP_URI = 'ui://texttilt/analyzer.html';
const APP_MIME_TYPE = 'text/html;profile=mcp-app';

const PRESET_SCHEMA = z.enum(['proposal', 'speech', 'report']);
const SEVERITY_SCHEMA = z.enum(['normal', 'warning', 'critical']);
const TARGET_TYPE_SCHEMA = z.enum([
  'length_skew',
  'keyword_repetition',
  'keyword_cluster',
  'sentence_monotony'
]);

const SKILL_FINDING_SCHEMA = z.object({
  sectionIndex: z.number().int().min(0).optional(),
  keywordTerm: z.string().optional(),
  targetType: TARGET_TYPE_SCHEMA,
  metricLabel: z.string().min(1),
  severity: SEVERITY_SCHEMA,
  metricEvidence: z.string().min(1),
  revisionGuide: z.string().min(1)
});

async function loadMcpAppHtml(): Promise<string> {
  const htmlPath = process.env.TEXTTILT_MCP_APP_HTML
    ? path.resolve(process.env.TEXTTILT_MCP_APP_HTML)
    : path.resolve(__dirname, '../assets/analyzer.html');
  return fs.readFile(htmlPath, 'utf8');
}

export function createTextTiltMcpServer(customDataDir?: string): McpServer {
  const dataDir = customDataDir ?? getDefaultDataDir(__dirname);
  const storage = createLocalStorage(dataDir);

  const server = new McpServer({
    name: 'texttilt-mcp',
    version: '0.5.0'
  });

  // 0. MCP App UI 리소스 등록 (SEP-1865: ui://texttilt/analyzer.html)
  server.registerResource(
    'texttilt-analyzer-app',
    TEXTTILT_APP_URI,
    {
      title: 'TextTilt 분석기',
      description:
        '텍스트를 직접 붙여넣어 결정론적 기울기 지표·본문 하이라이트·MCP 리포트 저장을 실행할 수 있는 대화형 MCP App UI',
      mimeType: APP_MIME_TYPE,
      _meta: {
        ui: {
          prefersBorder: false
        }
      }
    },
    async () => {
      const html = await loadMcpAppHtml();
      return {
        contents: [
          {
            uri: TEXTTILT_APP_URI,
            mimeType: APP_MIME_TYPE,
            text: html
          }
        ]
      };
    }
  );

  // 0-1. MCP App 실행 도구 (대화창 / 사이드 팬 / 사이드바에서 바로 열어 텍스트 붙여넣기 분석 가능)
  server.registerTool(
    'open_texttilt_app',
    {
      title: 'TextTilt 분석기 열기',
      description:
        '텍스트를 직접 붙여넣어 기울기·반복·문장 단조로움을 즉시 분석하고 리포트를 저장할 수 있는 대화형 TextTilt MCP 앱 화면을 엽니다.',
      inputSchema: {
        documentId: z
          .string()
          .optional()
          .describe('초기에 불러올 로컬 문서 ID (생략 시 빈 입력창으로 열림)'),
        text: z
          .string()
          .optional()
          .describe('초기에 채워 넣고 바로 분석할 텍스트 (생략 가능)'),
        preset: PRESET_SCHEMA.optional().describe(
          '초기 프리셋 (proposal | speech | report)'
        ),
        sensitivity: z
          .number()
          .min(10)
          .max(90)
          .optional()
          .describe('초기 민감도 (10~90, 기본 50)')
      },
      _meta: {
        ui: {
          resourceUri: TEXTTILT_APP_URI
        },
        'com.google.antigravity/ui': {
          entrypoints: [
            {
              type: 'aux_pane',
              title: 'TextTilt 분석기',
              hideFloatingComposer: true
            },
            {
              type: 'global',
              title: 'TextTilt 분석기'
            }
          ]
        }
      }
    },
    async ({ documentId, text, preset, sensitivity }) => {
      const documents = await storage.listDocuments();
      const resolvedPreset: PresetId = preset ?? 'proposal';
      const resolvedSensitivity = sensitivity ?? 50;

      let initialText = text ?? '';
      let resolvedDocId = documentId ?? 'mcp-app-input';

      if (!initialText && documentId) {
        const doc = await storage.readDocument(documentId);
        if (doc) {
          initialText = doc.content;
          resolvedDocId = doc.id;
        }
      }

      const analysis = initialText.trim()
        ? analyzeText(initialText, {
            preset: resolvedPreset,
            sensitivity: resolvedSensitivity
          })
        : null;
      const deterministicFindings = analysis
        ? buildDeterministicFindings(analysis)
        : [];

      const payload = {
        samples: SAMPLE_DOCUMENTS,
        documents,
        initialText,
        documentId: resolvedDocId,
        preset: resolvedPreset,
        sensitivity: resolvedSensitivity,
        analysis,
        deterministicFindings
      };

      const summaryLine = analysis
        ? `TextTilt 분석기를 열었습니다 (${resolvedDocId}, 전체 기울기 ${analysis.summary.overallTiltScore.toFixed(1)}점 ${analysis.summary.grade}).`
        : 'TextTilt 분석기 화면을 열었습니다. 텍스트를 붙여넣거나 리포트 JSON을 불러와 바로 기울기 분석을 실행할 수 있습니다.';

      return {
        content: [
          {
            type: 'text',
            text: summaryLine
          }
        ],
        structuredContent: payload
      };
    }
  );

  // 1. 로컬 문서 목록 조회
  server.tool(
    'list_local_documents',
    'data/documents 폴더에 저장된 로컬 문서(.md, .txt) 목록을 조회합니다.',
    {},
    async () => {
      const documents = await storage.listDocuments();
      const payload = { count: documents.length, documents };
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(payload, null, 2)
          }
        ],
        structuredContent: payload
      };
    }
  );

  // 2. 로컬 문서 읽기
  server.tool(
    'read_local_document',
    '지정한 문서 ID(파일명)의 로컬 문서 본문과 메타데이터를 읽습니다.',
    {
      documentId: z
        .string()
        .min(1)
        .describe('예: proposal-draft.md, final-speech.md, perf-report.md')
    },
    async ({ documentId }) => {
      const doc = await storage.readDocument(documentId);
      if (!doc) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                error: 'NOT_FOUND',
                message: `문서 "${documentId}"를 찾을 수 없습니다.`
              })
            }
          ]
        };
      }
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(doc, null, 2)
          }
        ],
        structuredContent: doc as unknown as Record<string, unknown>
      };
    }
  );

  // 3. 결정론적 기울기 분석 실행 (로컬 문서 ID 또는 직접 텍스트)
  server.tool(
    'analyze_document',
    'TextTilt 공용 결정론적 엔진(@texttilt/core)으로 문서를 분석해 4대 기울기 지표 JSON과 규칙 기반 예비 진단을 반환합니다.',
    {
      documentId: z
        .string()
        .optional()
        .describe('data/documents 내 파일명 (text와 둘 중 하나 필수)'),
      text: z
        .string()
        .optional()
        .describe('직접 분석할 본문 문자열 (documentId 미지정 시 사용)'),
      preset: PRESET_SCHEMA.default('proposal').describe(
        '문서 유형 프리셋 (proposal | speech | report)'
      ),
      sensitivity: z
        .number()
        .min(10)
        .max(90)
        .default(50)
        .describe('경고 민감도 (10=관대 ~ 90=엄격, 기본 50)')
    },
    async ({ documentId, text, preset, sensitivity }) => {
      let targetText = text;
      let resolvedDocId = documentId ?? 'direct-input';

      if (documentId) {
        const doc = await storage.readDocument(documentId);
        if (!doc) {
          return {
            isError: true,
            content: [
              {
                type: 'text',
                text: JSON.stringify({
                  error: 'NOT_FOUND',
                  message: `문서 "${documentId}"를 찾을 수 없습니다.`
                })
              }
            ]
          };
        }
        targetText = doc.content;
        resolvedDocId = doc.id;
      }

      if (typeof targetText !== 'string' || !targetText.trim()) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                error: 'INVALID_INPUT',
                message: 'documentId 또는 비어 있지 않은 text 입력이 필요합니다.'
              })
            }
          ]
        };
      }

      const analysis = analyzeText(targetText, {
        preset: preset as PresetId,
        sensitivity
      });
      const deterministicFindings = buildDeterministicFindings(analysis);
      const payload = {
        documentId: resolvedDocId,
        analysis,
        deterministicFindings
      };

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(payload, null, 2)
          }
        ],
        structuredContent: payload as unknown as Record<string, unknown>
      };
    }
  );

  // 4. Agent Skill 진단 리포트 저장 (웹 앱 리포트 뷰어와 즉시 연동)
  server.tool(
    'save_diagnosis_report',
    'Agent Skill(texttilt-diagnose)이 생성한 임계치 초과 구간 진단 요약과 개선 가이드를 data/reports에 JSON으로 저장합니다. 원문 전체 대필은 금지됩니다.',
    {
      reportId: z
        .string()
        .optional()
        .describe('저장할 리포트 ID (미입력 시 자동 생성)'),
      title: z.string().min(1).describe('리포트 제목'),
      documentId: z
        .string()
        .optional()
        .describe('원본 로컬 문서 ID (sourceText 생략 시 로컬 문서에서 자동 로드)'),
      sourceText: z
        .string()
        .optional()
        .describe('분석 대상 원문 텍스트 (documentId 미지정 시 필수)'),
      preset: PRESET_SCHEMA.default('proposal'),
      sensitivity: z.number().min(10).max(90).default(50),
      overallDiagnosis: z
        .string()
        .min(1)
        .describe('문서 전체 구조 불균형 1~3줄 진단 요약'),
      findings: z
        .array(SKILL_FINDING_SCHEMA)
        .describe('임계치 초과 구간별 원인 수치 근거 및 수정 방향 목록'),
      preserveConstraintNote: z
        .string()
        .default('원문 전체 대필 금지 준수 — 임계치 초과 구간 수정 가이드만 제공')
    },
    async ({
      reportId,
      title,
      documentId,
      sourceText,
      preset,
      sensitivity,
      overallDiagnosis,
      findings,
      preserveConstraintNote
    }) => {
      let resolvedText = sourceText;
      let resolvedDocId = documentId ?? 'direct-input';

      if (!resolvedText && documentId) {
        const doc = await storage.readDocument(documentId);
        if (!doc) {
          return {
            isError: true,
            content: [
              {
                type: 'text',
                text: JSON.stringify({
                  error: 'NOT_FOUND',
                  message: `원본 문서 "${documentId}"를 찾을 수 없습니다.`
                })
              }
            ]
          };
        }
        resolvedText = doc.content;
        resolvedDocId = doc.id;
      }

      if (!resolvedText || !resolvedText.trim()) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                error: 'INVALID_INPUT',
                message: 'documentId 또는 sourceText가 필요합니다.'
              })
            }
          ]
        };
      }

      const analysis = analyzeText(resolvedText, {
        preset: preset as PresetId,
        sensitivity
      });

      const report: DiagnosisReport = {
        reportId: sanitizeReportId(
          reportId ?? `${resolvedDocId}-skill-${Date.now()}`
        ),
        title,
        sourceDocumentId: resolvedDocId,
        sourceType: 'agent_skill',
        createdAt: new Date().toISOString(),
        preset: preset as PresetId,
        sensitivity,
        sourceText: resolvedText,
        analysis,
        overallDiagnosis,
        findings,
        preserveConstraint: {
          rewriteEntireDocument: false,
          note: preserveConstraintNote
        }
      };

      const saved = await storage.saveReport(report);
      const payload = {
        saved: true,
        reportId: saved.reportId,
        filePath: path.join(storage.reportsDir, `${saved.reportId}.json`),
        overallTiltScore: saved.analysis.summary.overallTiltScore,
        findingCount: saved.findings.length
      };

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(payload, null, 2)
          }
        ],
        structuredContent: payload
      };
    }
  );

  // 5. 저장된 리포트 목록 조회
  server.tool(
    'list_diagnosis_reports',
    'data/reports 폴더에 저장된 TextTilt 분석 및 Agent Skill 진단 리포트 목록을 조회합니다.',
    {},
    async () => {
      const reports = await storage.listReports();
      const payload = { count: reports.length, reports };
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(payload, null, 2)
          }
        ],
        structuredContent: payload
      };
    }
  );

  // 6. 저장된 리포트 상세 읽기
  server.tool(
    'read_diagnosis_report',
    '저장된 진단 리포트 ID로 전체 분석 JSON과 진단 가이드를 조회합니다.',
    {
      reportId: z.string().min(1)
    },
    async ({ reportId }) => {
      const report = await storage.readReport(reportId);
      if (!report) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                error: 'NOT_FOUND',
                message: `리포트 "${reportId}"를 찾을 수 없습니다.`
              })
            }
          ]
        };
      }
      const portable = toPortableReport(report);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(portable, null, 2)
          }
        ],
        structuredContent: portable as unknown as Record<string, unknown>
      };
    }
  );

  return server;
}
