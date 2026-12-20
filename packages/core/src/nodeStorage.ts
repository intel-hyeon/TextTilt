import fs from 'node:fs/promises';
import path from 'node:path';
import {
  hydrateDiagnosisReport,
  toPortableReport,
  validateDiagnosisReportJson,
  type DiagnosisReport,
  type DiagnosisReportSummary,
  type LocalDocumentDetail,
  type LocalDocumentMeta,
  type PortableDiagnosisReport
} from './reports.js';

const ALLOWED_DOC_EXTENSIONS = new Set(['.md', '.txt']);

// 상단 내장 샘플 순서(기획서 -> 발표 대본 -> 보고서)와 동일한 우선 정렬
const PREFERRED_DOC_ORDER: Record<string, number> = {
  'proposal-draft.md': 0,
  'final-speech.md': 1,
  'perf-report.md': 2
};

export function getDefaultDataDir(fromDir: string): string {
  if (process.env.TEXTTILT_DATA_DIR) {
    return path.resolve(process.env.TEXTTILT_DATA_DIR);
  }
  return path.resolve(fromDir, '../../../data');
}

function assertSafeIdentifier(rawId: string): string {
  const trimmed = rawId.trim();
  if (
    !trimmed ||
    trimmed.includes('..') ||
    trimmed.includes('/') ||
    trimmed.includes('\\') ||
    trimmed.includes('\0')
  ) {
    throw new Error('INVALID_ID');
  }
  return trimmed;
}

export function sanitizeReportId(rawId: string): string {
  const cleaned = rawId
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9가-힣_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);

  return cleaned || `report-${Date.now()}`;
}

export function createLocalStorage(dataDir: string) {
  const documentsDir = path.join(dataDir, 'documents');
  const reportsDir = path.join(dataDir, 'reports');

  async function ensureDirs() {
    await fs.mkdir(documentsDir, { recursive: true });
    await fs.mkdir(reportsDir, { recursive: true });
  }

  async function listDocuments(): Promise<LocalDocumentMeta[]> {
    await ensureDirs();
    const entries = await fs.readdir(documentsDir, { withFileTypes: true });
    const docs: LocalDocumentMeta[] = [];

    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (!ALLOWED_DOC_EXTENSIONS.has(ext)) continue;

      const fullPath = path.join(documentsDir, entry.name);
      const [stat, content] = await Promise.all([
        fs.stat(fullPath),
        fs.readFile(fullPath, 'utf8')
      ]);

      const firstLine =
        content
          .replace(/\r\n/g, '\n')
          .split('\n')
          .find((l) => l.trim().length > 0)
          ?.replace(/^#+\s*/, '')
          .trim() ?? entry.name;

      docs.push({
        id: entry.name,
        filename: entry.name,
        title: firstLine.slice(0, 48),
        sizeBytes: stat.size,
        updatedAt: stat.mtime.toISOString(),
        preview: content.replace(/\s+/g, ' ').trim().slice(0, 110)
      });
    }

    return docs.sort((a, b) => {
      const rankA = PREFERRED_DOC_ORDER[a.filename] ?? Number.MAX_SAFE_INTEGER;
      const rankB = PREFERRED_DOC_ORDER[b.filename] ?? Number.MAX_SAFE_INTEGER;
      if (rankA !== rankB) return rankA - rankB;
      return a.filename.localeCompare(b.filename);
    });
  }

  async function readDocument(id: string): Promise<LocalDocumentDetail | null> {
    await ensureDirs();
    const safeId = assertSafeIdentifier(id);

    const candidates = [safeId];
    if (!path.extname(safeId)) {
      candidates.push(`${safeId}.md`, `${safeId}.txt`);
    }

    for (const filename of candidates) {
      const ext = path.extname(filename).toLowerCase();
      if (!ALLOWED_DOC_EXTENSIONS.has(ext)) continue;
      const fullPath = path.join(documentsDir, filename);
      try {
        const [stat, content] = await Promise.all([
          fs.stat(fullPath),
          fs.readFile(fullPath, 'utf8')
        ]);
        const firstLine =
          content
            .replace(/\r\n/g, '\n')
            .split('\n')
            .find((l) => l.trim().length > 0)
            ?.replace(/^#+\s*/, '')
            .trim() ?? filename;

        return {
          id: filename,
          filename,
          title: firstLine.slice(0, 48),
          sizeBytes: stat.size,
          updatedAt: stat.mtime.toISOString(),
          preview: content.replace(/\s+/g, ' ').trim().slice(0, 110),
          content
        };
      } catch {
        // try next candidate
      }
    }

    return null;
  }

  async function saveDocument(
    filename: string,
    content: string
  ): Promise<LocalDocumentDetail> {
    await ensureDirs();
    const safeName = assertSafeIdentifier(filename);
    const ext = path.extname(safeName).toLowerCase();
    const finalName = ALLOWED_DOC_EXTENSIONS.has(ext)
      ? safeName
      : `${safeName}.md`;

    const fullPath = path.join(documentsDir, finalName);
    await fs.writeFile(fullPath, content, 'utf8');
    const detail = await readDocument(finalName);
    if (!detail) {
      throw new Error('FAILED_TO_READ_SAVED_DOCUMENT');
    }
    return detail;
  }

  async function listReports(): Promise<DiagnosisReportSummary[]> {
    await ensureDirs();
    const entries = await fs.readdir(reportsDir, { withFileTypes: true });
    const summaries: DiagnosisReportSummary[] = [];

    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
      const fullPath = path.join(reportsDir, entry.name);
      try {
        const raw = await fs.readFile(fullPath, 'utf8');
        const validated = validateDiagnosisReportJson(JSON.parse(raw));
        if (!validated.ok) continue;
        const report = validated.report;

        summaries.push({
          reportId: report.reportId,
          title: report.title,
          sourceDocumentId: report.sourceDocumentId,
          sourceType: report.sourceType,
          createdAt: report.createdAt,
          preset: report.preset,
          overallTiltScore: report.analysis.summary.overallTiltScore,
          grade: report.analysis.summary.grade,
          status: report.analysis.summary.status,
          findingCount: report.findings?.length ?? 0
        });
      } catch {
        // skip malformed json
      }
    }

    return summaries.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async function readReport(reportId: string): Promise<DiagnosisReport | null> {
    await ensureDirs();
    const safeId = assertSafeIdentifier(reportId);
    const filename = safeId.endsWith('.json') ? safeId : `${safeId}.json`;
    const fullPath = path.join(reportsDir, filename);

    try {
      const raw = await fs.readFile(fullPath, 'utf8');
      const validated = validateDiagnosisReportJson(JSON.parse(raw));
      return validated.ok ? validated.report : null;
    } catch {
      return null;
    }
  }

  async function saveReport(
    report: PortableDiagnosisReport | DiagnosisReport
  ): Promise<DiagnosisReport> {
    await ensureDirs();
    const safeId = sanitizeReportId(report.reportId);
    const portable: PortableDiagnosisReport = toPortableReport({
      ...report,
      reportId: safeId,
      createdAt: report.createdAt || new Date().toISOString()
    });

    // 디스크에는 결정론적 재계산이 가능한 analysis를 제외한 경량 JSON만 저장
    const fullPath = path.join(reportsDir, `${safeId}.json`);
    await fs.writeFile(
      fullPath,
      `${JSON.stringify(portable, null, 2)}\n`,
      'utf8'
    );
    return hydrateDiagnosisReport(portable);
  }

  async function renameReport(
    reportId: string,
    nextTitle: string
  ): Promise<DiagnosisReport | null> {
    const trimmedTitle = nextTitle.trim();
    if (!trimmedTitle) {
      throw new Error('INVALID_TITLE');
    }

    const existing = await readReport(reportId);
    if (!existing) {
      return null;
    }

    const updated: DiagnosisReport = {
      ...existing,
      title: trimmedTitle
    };
    return saveReport(updated);
  }

  async function deleteReport(reportId: string): Promise<boolean> {
    await ensureDirs();
    const safeId = assertSafeIdentifier(reportId);
    const filename = safeId.endsWith('.json') ? safeId : `${safeId}.json`;
    const fullPath = path.join(reportsDir, filename);

    try {
      await fs.unlink(fullPath);
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return false;
      }
      throw error;
    }
  }

  async function deleteAllReports(): Promise<number> {
    await ensureDirs();
    const entries = await fs.readdir(reportsDir, { withFileTypes: true });
    let deletedCount = 0;

    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
      await fs.unlink(path.join(reportsDir, entry.name));
      deletedCount += 1;
    }

    return deletedCount;
  }

  return {
    dataDir,
    documentsDir,
    reportsDir,
    listDocuments,
    readDocument,
    saveDocument,
    listReports,
    readReport,
    saveReport,
    renameReport,
    deleteReport,
    deleteAllReports
  };
}
