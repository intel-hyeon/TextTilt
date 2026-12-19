import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express from 'express';
import {
  PRESET_DEFINITIONS,
  analyzeText,
  type HealthResponse,
  type PresetId
} from '@texttilt/core';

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

export function createApp(port: number) {
  const app = express();

  app.use(cors());
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    const payload: HealthResponse = {
      status: 'ok',
      service: 'texttilt-local-server',
      version: '0.2.0',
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
    console.log('[TextTilt Server] Health:  GET /api/health');
    console.log('[TextTilt Server] Analyze: POST /api/analyze');
  });
}
