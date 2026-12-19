import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  analyzeText,
  buildDeterministicFindings,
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

export function createTextTiltMcpServer(customDataDir?: string): McpServer {
  const dataDir = customDataDir ?? getDefaultDataDir(__dirname);
  const storage = createLocalStorage(dataDir);

  const server = new McpServer({
    name: 'texttilt-mcp',
    version: '0.4.0'
  });

  // 1. 로컬 문서 목록 조회
  server.tool(
    'list_local_documents',
    'data/documents 폴더에 저장된 로컬 문서(.md, .txt) 목록을 조회합니다.',
    {},
    async () => {
      const documents = await storage.listDocuments();
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({ count: documents.length, documents }, null, 2)
          }
        ]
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
        ]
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

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                documentId: resolvedDocId,
                analysis,
                deterministicFindings
              },
              null,
              2
            )
          }
        ]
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

      // 저장 시 항상 공용 결정론적 엔진으로 최신 지표 계산을 보장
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

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                saved: true,
                reportId: saved.reportId,
                filePath: path.join(storage.reportsDir, `${saved.reportId}.json`),
                overallTiltScore: saved.analysis.summary.overallTiltScore,
                findingCount: saved.findings.length
              },
              null,
              2
            )
          }
        ]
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
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({ count: reports.length, reports }, null, 2)
          }
        ]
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
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(report, null, 2)
          }
        ]
      };
    }
  );

  return server;
}
