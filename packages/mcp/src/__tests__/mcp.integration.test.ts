import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SAMPLE_DOCUMENTS, analyzeText } from '@texttilt/core';
import { createTextTiltMcpServer, TEXTTILT_APP_URI } from '../server.js';
import { addTextTiltMcpEntry } from '../setupMcp.js';

function parseToolText(result: unknown): Record<string, unknown> {
  const content = (result as { content: { type: string; text?: string }[] })
    .content;
  const textBlock = content.find((c) => c.type === 'text');
  if (!textBlock?.text) {
    throw new Error('MCP tool returned no text content');
  }
  return JSON.parse(textBlock.text) as Record<string, unknown>;
}

describe('@texttilt/mcp server end-to-end integration (4-2, 4-5)', () => {
  let tempDataDir: string;
  let client: Client;

  beforeAll(async () => {
    tempDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'texttilt-mcp-'));
    const docsDir = path.join(tempDataDir, 'documents');
    await fs.mkdir(docsDir, { recursive: true });
    await fs.writeFile(
      path.join(docsDir, 'proposal-draft.md'),
      SAMPLE_DOCUMENTS[0].content,
      'utf8'
    );
    await fs.writeFile(
      path.join(docsDir, 'final-speech.md'),
      SAMPLE_DOCUMENTS[1].content,
      'utf8'
    );

    const mcpServer = createTextTiltMcpServer(tempDataDir);
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();

    client = new Client({ name: 'texttilt-test-client', version: '0.1.0' });
    await Promise.all([
      mcpServer.connect(serverTransport),
      client.connect(clientTransport)
    ]);
  });

  afterAll(async () => {
    await client.close();
    await fs.rm(tempDataDir, { recursive: true, force: true });
  });

  it('registers all 7 TextTilt MCP tools including interactive MCP App open_texttilt_app and ui:// resource', async () => {
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name);
    expect(names).toEqual(
      expect.arrayContaining([
        'open_texttilt_app',
        'list_local_documents',
        'read_local_document',
        'analyze_document',
        'save_diagnosis_report',
        'list_diagnosis_reports',
        'read_diagnosis_report'
      ])
    );

    const openTool = tools.find((t) => t.name === 'open_texttilt_app');
    expect(
      (openTool?._meta as { ui?: { resourceUri?: string } })?.ui?.resourceUri
    ).toBe(TEXTTILT_APP_URI);

    const { resources } = await client.listResources();
    const appResource = resources.find((r) => r.uri === TEXTTILT_APP_URI);
    expect(appResource?.mimeType).toBe('text/html;profile=mcp-app');

    const readRes = await client.readResource({ uri: TEXTTILT_APP_URI });
    const htmlBlock = readRes.contents[0] as { mimeType?: string; text?: string };
    expect(htmlBlock.mimeType).toBe('text/html;profile=mcp-app');
    expect(htmlBlock.text).toContain('TextTilt MCP 분석기');
    expect(htmlBlock.text).toContain(
      '텍스트를 붙여넣으면 해당 텍스트의 정보 기울기를 계산합니다'
    );
    expect(htmlBlock.text).not.toContain('mcp-sample-chips');
    expect(htmlBlock.text).not.toContain('비워두면 자동 순번');
    expect(htmlBlock.text).toContain('리포트 불러오기');
    expect(htmlBlock.text).toContain('mcp-import-error-overlay');

    const openRes = await client.callTool({
      name: 'open_texttilt_app',
      arguments: {}
    });
    const structured = (openRes as { structuredContent?: { documents?: unknown[]; initialText?: string } })
      .structuredContent;
    expect(structured?.documents?.length).toBe(2);
    expect(structured?.initialText).toBe('');
  });

  it('completes document read -> deterministic analysis -> Skill report save & read cycle', async () => {
    // 1. list_local_documents
    const listed = parseToolText(
      await client.callTool({ name: 'list_local_documents', arguments: {} })
    );
    expect(listed.count).toBe(2);

    // 2. read_local_document
    const doc = parseToolText(
      await client.callTool({
        name: 'read_local_document',
        arguments: { documentId: 'proposal-draft.md' }
      })
    );
    expect(doc.filename).toBe('proposal-draft.md');
    expect(String(doc.content)).toContain('캠퍼스 일정 자동화 엔진');

    // 3. analyze_document (must match @texttilt/core 100% identically)
    const analyzed = parseToolText(
      await client.callTool({
        name: 'analyze_document',
        arguments: {
          documentId: 'proposal-draft.md',
          preset: 'proposal',
          sensitivity: 50
        }
      })
    );
    const expected = analyzeText(SAMPLE_DOCUMENTS[0].content, {
      preset: 'proposal',
      sensitivity: 50
    });
    expect(analyzed.analysis).toEqual(expected);

    // 4. save_diagnosis_report (Agent Skill output schema)
    const saved = parseToolText(
      await client.callTool({
        name: 'save_diagnosis_report',
        arguments: {
          reportId: 'mcp-e2e-proposal-skill',
          title: 'MCP 통합 검증 — 기획서 Skill 진단',
          documentId: 'proposal-draft.md',
          preset: 'proposal',
          sensitivity: 50,
          overallDiagnosis:
            '구간 #2에 69.6%(2.78배) 분량이 집중되고 일정·자동화 키워드가 과다 반복됩니다.',
          findings: [
            {
              sectionIndex: 1,
              targetType: 'length_skew',
              metricLabel: '구간 분량 편중',
              severity: 'critical',
              metricEvidence: '구간 #2 평균 대비 2.78배',
              revisionGuide: '구간 #2를 핵심 기능별 3개 문단으로 분할하세요.'
            },
            {
              sectionIndex: 1,
              keywordTerm: '자동화',
              targetType: 'keyword_cluster',
              metricLabel: '반복 · 어휘 다양성',
              severity: 'critical',
              metricEvidence: '자동화 13회 출현(8.3%), 구간 #2 집중',
              revisionGuide:
                '반복된 "일정 자동화" 수식을 추출/배치/알림 등 구체 동사로 분산하세요.'
            }
          ]
        }
      })
    );
    expect(saved.saved).toBe(true);
    expect(saved.reportId).toBe('mcp-e2e-proposal-skill');

    // 5. list_diagnosis_reports
    const reportList = parseToolText(
      await client.callTool({ name: 'list_diagnosis_reports', arguments: {} })
    );
    expect(reportList.count).toBe(1);

    // 6. read_diagnosis_report
    const reportDetail = parseToolText(
      await client.callTool({
        name: 'read_diagnosis_report',
        arguments: { reportId: 'mcp-e2e-proposal-skill' }
      })
    );
    expect(reportDetail.sourceType).toBe('agent_skill');
    expect('analysis' in reportDetail).toBe(false);
    expect(
      (reportDetail.preserveConstraint as { rewriteEntireDocument: boolean })
        .rewriteEntireDocument
    ).toBe(false);
    expect((reportDetail.findings as unknown[]).length).toBe(2);
  });

  it('appends texttilt into mcp_config.json without modifying existing servers or overwriting existing texttilt', async () => {
    const cfgPath = path.join(tempDataDir, 'mcp_config.json');
    await fs.writeFile(
      cfgPath,
      JSON.stringify({
        mcpServers: {
          other: { command: 'node', args: ['other.js'] }
        }
      }),
      'utf8'
    );

    const first = await addTextTiltMcpEntry({
      repoRoot: 'C:\\demo\\TextTilt',
      configPath: cfgPath
    });
    expect(first.added).toBe(true);
    expect(first.skippedExisting).toBe(false);
    expect(first.entry.command).toBe('node');
    expect(first.entry.args).toEqual([
      'C:/demo/TextTilt/node_modules/tsx/dist/cli.mjs',
      'C:/demo/TextTilt/packages/mcp/src/index.ts'
    ]);

    // 이미 texttilt 항목이 있으면 수정하지 않고 그대로 유지해야 함
    const second = await addTextTiltMcpEntry({
      repoRoot: 'C:\\another\\TextTilt',
      configPath: cfgPath
    });
    expect(second.added).toBe(false);
    expect(second.skippedExisting).toBe(true);
    expect(second.entry.args).toEqual([
      'C:/demo/TextTilt/node_modules/tsx/dist/cli.mjs',
      'C:/demo/TextTilt/packages/mcp/src/index.ts'
    ]);

    const saved = JSON.parse(await fs.readFile(cfgPath, 'utf8')) as {
      mcpServers: Record<string, { args?: string[] }>;
    };
    expect(saved.mcpServers.other).toBeDefined();
    expect(saved.mcpServers.texttilt.args?.[0]).toBe(
      'C:/demo/TextTilt/node_modules/tsx/dist/cli.mjs'
    );
  });
});
