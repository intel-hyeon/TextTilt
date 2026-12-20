import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SAMPLE_DOCUMENTS, analyzeText } from '@texttilt/core';
import { createApp } from '../index.js';

describe('@texttilt/server HTTP API integration (4-1, 4-5)', () => {
  let server: Server;
  let baseUrl: string;
  let tempDataDir: string;

  beforeAll(async () => {
    tempDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'texttilt-api-'));
    const docsDir = path.join(tempDataDir, 'documents');
    await fs.mkdir(docsDir, { recursive: true });
    await fs.writeFile(
      path.join(docsDir, 'proposal-draft.md'),
      SAMPLE_DOCUMENTS[0].content,
      'utf8'
    );

    const app = createApp(0, tempDataDir);
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
    await fs.rm(tempDataDir, { recursive: true, force: true });
  });

  it('serves GET /api/health with status ok', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    expect(res.status).toBe(200);
    const json = (await res.json()) as { status: string; service: string };
    expect(json.status).toBe('ok');
    expect(json.service).toBe('texttilt-local-server');
  });

  it('analyzes text deterministically via POST /api/analyze matching @texttilt/core', async () => {
    const sampleText = SAMPLE_DOCUMENTS[0].content;
    const expected = analyzeText(sampleText, {
      preset: 'proposal',
      sensitivity: 50
    });

    const res = await fetch(`${baseUrl}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: sampleText,
        preset: 'proposal',
        sensitivity: 50
      })
    });
    expect(res.status).toBe(200);
    const actual = await res.json();
    expect(actual).toEqual(expected);
  });

  it('lists and reads local documents safely and rejects path traversal', async () => {
    const listRes = await fetch(`${baseUrl}/api/documents`);
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as {
      documents: { id: string; filename: string }[];
    };
    expect(listJson.documents).toHaveLength(1);
    expect(listJson.documents[0].filename).toBe('proposal-draft.md');

    const readRes = await fetch(`${baseUrl}/api/documents/proposal-draft.md`);
    expect(readRes.status).toBe(200);
    const doc = (await readRes.json()) as { id: string; content: string };
    expect(doc.content).toContain('캠퍼스 일정 자동화 엔진');

    const traversalRes = await fetch(
      `${baseUrl}/api/documents/${encodeURIComponent('../package.json')}`
    );
    expect(traversalRes.status).toBe(400);
  });

  it('saves, lists, and reads diagnosis reports via /api/reports', async () => {
    const saveRes = await fetch(`${baseUrl}/api/reports`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        reportId: 'integration-test-report',
        title: '통합 테스트 진단 리포트',
        sourceDocumentId: 'proposal-draft.md',
        sourceType: 'agent_skill',
        sourceText: SAMPLE_DOCUMENTS[0].content,
        preset: 'proposal',
        sensitivity: 50,
        overallDiagnosis: '구간 #2 분량 편중 및 키워드 집중 진단 요약',
        findings: [
          {
            sectionIndex: 1,
            targetType: 'length_skew',
            metricLabel: '구간 분량 편중',
            severity: 'critical',
            metricEvidence: '평균 대비 2.78배',
            revisionGuide: '구간 #2를 3개 문단으로 분할하세요.'
          }
        ]
      })
    });
    expect(saveRes.status).toBe(201);
    const saved = (await saveRes.json()) as {
      reportId: string;
      preserveConstraint: { rewriteEntireDocument: boolean };
    };
    expect(saved.reportId).toBe('integration-test-report');
    expect(saved.preserveConstraint.rewriteEntireDocument).toBe(false);

    const listRes = await fetch(`${baseUrl}/api/reports`);
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as {
      reports: { reportId: string; sourceType: string }[];
    };
    expect(listJson.reports.some((r) => r.reportId === 'integration-test-report')).toBe(
      true
    );

    const detailRes = await fetch(
      `${baseUrl}/api/reports/integration-test-report`
    );
    expect(detailRes.status).toBe(200);
    const detail = (await detailRes.json()) as {
      title: string;
      findings: unknown[];
    };
    expect(detail.title).toBe('통합 테스트 진단 리포트');
    expect(detail.findings).toHaveLength(1);

    // 디스크 JSON에는 중복 analysis 없이 원문·리포트 내용만 경량 저장되어야 함
    const rawFile = JSON.parse(
      await fs.readFile(
        path.join(tempDataDir, 'reports', 'integration-test-report.json'),
        'utf8'
      )
    ) as Record<string, unknown>;
    expect('analysis' in rawFile).toBe(false);
    expect(typeof rawFile.sourceText).toBe('string');
  });

  it('deletes a single report and deletes all reports via DELETE /api/reports', async () => {
    await fetch(`${baseUrl}/api/reports`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        reportId: 'delete-target-one',
        title: '개별 삭제 대상',
        sourceText: SAMPLE_DOCUMENTS[0].content,
        preset: 'proposal'
      })
    });
    await fetch(`${baseUrl}/api/reports`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        reportId: 'delete-target-two',
        title: '전체 삭제 대상',
        sourceText: SAMPLE_DOCUMENTS[1].content,
        preset: 'speech'
      })
    });

    const singleDel = await fetch(`${baseUrl}/api/reports/delete-target-one`, {
      method: 'DELETE'
    });
    expect(singleDel.status).toBe(200);
    const singleDelJson = (await singleDel.json()) as { deleted: boolean };
    expect(singleDelJson.deleted).toBe(true);

    const missingCheck = await fetch(`${baseUrl}/api/reports/delete-target-one`);
    expect(missingCheck.status).toBe(404);

    const allDel = await fetch(`${baseUrl}/api/reports`, { method: 'DELETE' });
    expect(allDel.status).toBe(200);
    const allDelJson = (await allDel.json()) as { deletedCount: number };
    expect(allDelJson.deletedCount).toBeGreaterThanOrEqual(1);

    const emptyListRes = await fetch(`${baseUrl}/api/reports`);
    const emptyList = (await emptyListRes.json()) as { reports: unknown[] };
    expect(emptyList.reports).toHaveLength(0);
  });

  it('creates agent_skill or deterministic_snapshot reports with custom names and renames via PATCH', async () => {
    const skillRes = await fetch(`${baseUrl}/api/reports`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        reportId: 'custom-skill-report',
        title: '초기 스킬 리포트 이름',
        sourceType: 'agent_skill',
        sourceText: SAMPLE_DOCUMENTS[0].content,
        preset: 'proposal'
      })
    });
    expect(skillRes.status).toBe(201);
    const skillJson = (await skillRes.json()) as {
      sourceType: string;
      title: string;
      findings: unknown[];
    };
    expect(skillJson.sourceType).toBe('agent_skill');
    expect(skillJson.title).toBe('초기 스킬 리포트 이름');
    expect(skillJson.findings.length).toBeGreaterThanOrEqual(2);

    const renameRes = await fetch(`${baseUrl}/api/reports/custom-skill-report`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: '수정된 최종 리포트 이름' })
    });
    expect(renameRes.status).toBe(200);
    const renamed = (await renameRes.json()) as { title: string };
    expect(renamed.title).toBe('수정된 최종 리포트 이름');

    const blankRenameRes = await fetch(
      `${baseUrl}/api/reports/custom-skill-report`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: '   ' })
      }
    );
    expect(blankRenameRes.status).toBe(400);
  });
});
