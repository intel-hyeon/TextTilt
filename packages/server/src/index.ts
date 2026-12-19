import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express from 'express';
import {
  PRESET_DEFINITIONS,
  analyzeText,
  createAgentSkillReport,
  createDeterministicSnapshotReport,
  type DiagnosisReport,
  type HealthResponse,
  type PresetId,
  type SkillFinding
} from '@texttilt/core';
import {
  createLocalStorage,
  getDefaultDataDir,
  sanitizeReportId
} from '@texttilt/core/node-storage';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function getLanUrls(port: number): string[] {
  const interfaces = os.networkInterfaces();
  const urls: string[] = [];

  for (const entries of Object.values(interfaces)) {
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.family === 'IPv4' && !entry.internal) {
        urls.push(`http://${entry.address}:${port}`);
      }
    }
  }
  return urls;
}

function isPresetId(value: unknown): value is PresetId {
  return typeof value === 'string' && value in PRESET_DEFINITIONS;
}

export function createApp(port: number, customDataDir?: string) {
  const app = express();
  const dataDir = customDataDir ?? getDefaultDataDir(__dirname);
  const storage = createLocalStorage(dataDir);

  app.use(cors());
  app.use(express.json({ limit: '4mb' }));

  app.get('/api/health', (_req, res) => {
    const payload: HealthResponse = {
      status: 'ok',
      service: 'texttilt-local-server',
      version: '0.4.0',
      timestamp: new Date().toISOString(),
      port,
      lanUrls: getLanUrls(port)
    };
    res.json(payload);
  });

  app.post('/api/analyze', (req, res) => {
    const body = req.body as {
      text?: unknown;
      preset?: unknown;
      sensitivity?: unknown;
    };

    if (typeof body?.text !== 'string') {
      res.status(400).json({
        error: 'INVALID_INPUT',
        message: '분석할 text 문자열이 필요합니다.'
      });
      return;
    }

    const preset: PresetId = isPresetId(body.preset) ? body.preset : 'proposal';
    const sensitivity =
      typeof body.sensitivity === 'number' ? body.sensitivity : 50;

    const result = analyzeText(body.text, { preset, sensitivity });
    res.json(result);
  });

  // 4-1: 로컬 문서 파일 목록 및 읽기 API
  app.get('/api/documents', async (_req, res) => {
    try {
      const documents = await storage.listDocuments();
      res.json({ documents });
    } catch (error) {
      res.status(500).json({
        error: 'STORAGE_ERROR',
        message: (error as Error).message
      });
    }
  });

  app.get('/api/documents/:id', async (req, res) => {
    try {
      const doc = await storage.readDocument(req.params.id);
      if (!doc) {
        res.status(404).json({
          error: 'NOT_FOUND',
          message: '요청한 로컬 문서를 찾을 수 없습니다.'
        });
        return;
      }
      res.json(doc);
    } catch (error) {
      const msg = (error as Error).message;
      res.status(msg === 'INVALID_ID' ? 400 : 500).json({
        error: msg,
        message: '유효하지 않은 문서 식별자입니다.'
      });
    }
  });

  // 4-1: 분석/진단 리포트 목록, 조회, 저장 API
  app.get('/api/reports', async (_req, res) => {
    try {
      const reports = await storage.listReports();
      res.json({ reports });
    } catch (error) {
      res.status(500).json({
        error: 'STORAGE_ERROR',
        message: (error as Error).message
      });
    }
  });

  app.get('/api/reports/:reportId', async (req, res) => {
    try {
      const report = await storage.readReport(req.params.reportId);
      if (!report) {
        res.status(404).json({
          error: 'NOT_FOUND',
          message: '요청한 진단 리포트를 찾을 수 없습니다.'
        });
        return;
      }
      res.json(report);
    } catch (error) {
      const msg = (error as Error).message;
      res.status(msg === 'INVALID_ID' ? 400 : 500).json({
        error: msg,
        message: '유효하지 않은 리포트 식별자입니다.'
      });
    }
  });

  app.post('/api/reports', async (req, res) => {
    try {
      const body = req.body as {
        reportId?: unknown;
        title?: unknown;
        sourceDocumentId?: unknown;
        sourceType?: unknown;
        sourceText?: unknown;
        preset?: unknown;
        sensitivity?: unknown;
        overallDiagnosis?: unknown;
        findings?: unknown;
        preserveNote?: unknown;
      };

      if (typeof body?.sourceText !== 'string' || !body.sourceText.trim()) {
        res.status(400).json({
          error: 'INVALID_INPUT',
          message: '저장할 sourceText 문자열이 필요합니다.'
        });
        return;
      }

      const preset: PresetId = isPresetId(body.preset) ? body.preset : 'proposal';
      const sensitivity =
        typeof body.sensitivity === 'number' ? body.sensitivity : 50;
      const analysis = analyzeText(body.sourceText, { preset, sensitivity });

      let title: string;
      if (typeof body.title === 'string' && body.title.trim()) {
        title = body.title.trim();
      } else {
        const existing = await storage.listReports();
        const used = new Set(existing.map((r) => r.title.trim()));
        if (!used.has('이름 없는 리포트')) {
          title = '이름 없는 리포트';
        } else {
          let seq = 1;
          while (used.has(`이름 없는 리포트 (${seq})`)) seq += 1;
          title = `이름 없는 리포트 (${seq})`;
        }
      }
      const sourceDocumentId =
        typeof body.sourceDocumentId === 'string' && body.sourceDocumentId.trim()
          ? body.sourceDocumentId.trim()
          : 'direct-input';
      const reportId = sanitizeReportId(
        typeof body.reportId === 'string' && body.reportId.trim()
          ? body.reportId
          : `${sourceDocumentId}-${Date.now()}`
      );

      let report: DiagnosisReport;
      if (body.sourceType === 'agent_skill') {
        report = createAgentSkillReport({
          reportId,
          title,
          sourceDocumentId,
          sourceText: body.sourceText,
          analysis,
          customOverallDiagnosis:
            typeof body.overallDiagnosis === 'string'
              ? body.overallDiagnosis
              : undefined,
          customFindings: Array.isArray(body.findings)
            ? (body.findings as SkillFinding[])
            : undefined,
          preserveNote:
            typeof body.preserveNote === 'string'
              ? body.preserveNote
              : undefined
        });
      } else {
        report = createDeterministicSnapshotReport({
          reportId,
          title,
          sourceDocumentId,
          sourceText: body.sourceText,
          analysis
        });
      }

      const saved = await storage.saveReport(report);
      res.status(201).json(saved);
    } catch (error) {
      res.status(500).json({
        error: 'STORAGE_ERROR',
        message: (error as Error).message
      });
    }
  });

  app.patch('/api/reports/:reportId', async (req, res) => {
    try {
      const body = req.body as { title?: unknown };
      if (typeof body?.title !== 'string' || !body.title.trim()) {
        res.status(400).json({
          error: 'INVALID_TITLE',
          message: '수정할 리포트 이름(title)이 필요합니다.'
        });
        return;
      }

      const updated = await storage.renameReport(
        req.params.reportId,
        body.title
      );
      if (!updated) {
        res.status(404).json({
          error: 'NOT_FOUND',
          message: '이름을 수정할 리포트를 찾을 수 없습니다.'
        });
        return;
      }
      res.json(updated);
    } catch (error) {
      const msg = (error as Error).message;
      res.status(msg === 'INVALID_ID' || msg === 'INVALID_TITLE' ? 400 : 500).json({
        error: msg,
        message: '리포트 이름을 수정하지 못했습니다.'
      });
    }
  });

  app.delete('/api/reports/:reportId', async (req, res) => {
    try {
      const deleted = await storage.deleteReport(req.params.reportId);
      if (!deleted) {
        res.status(404).json({
          error: 'NOT_FOUND',
          message: '삭제할 리포트를 찾을 수 없습니다.'
        });
        return;
      }
      res.json({ deleted: true, reportId: req.params.reportId });
    } catch (error) {
      const msg = (error as Error).message;
      res.status(msg === 'INVALID_ID' ? 400 : 500).json({
        error: msg,
        message: '유효하지 않은 리포트 식별자입니다.'
      });
    }
  });

  app.delete('/api/reports', async (_req, res) => {
    try {
      const deletedCount = await storage.deleteAllReports();
      res.json({ deleted: true, deletedCount });
    } catch (error) {
      res.status(500).json({
        error: 'STORAGE_ERROR',
        message: (error as Error).message
      });
    }
  });

  // 빌드된 웹 정적 파일이 존재하면 동일 포트에서 모바일/데스크톱 직접 서빙 지원
  const webDistDir = path.resolve(__dirname, '../../web/dist');
  if (fs.existsSync(webDistDir)) {
    app.use(express.static(webDistDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(webDistDir, 'index.html'));
    });
  }

  return app;
}

const isDirectRun =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectRun) {
  const port = Number(process.env.PORT ?? 4000);
  const host = process.env.HOST ?? '0.0.0.0';
  const app = createApp(port);

  app.listen(port, host, () => {
    const lanUrls = getLanUrls(port);
    console.log(`[TextTilt Server] Local:   http://localhost:${port}`);
    if (lanUrls.length > 0) {
      for (const url of lanUrls) {
        console.log(`[TextTilt Server] Network: ${url}`);
      }
    }
    console.log('[TextTilt Server] APIs:    /api/health, /api/analyze, /api/documents, /api/reports');
  });
}
