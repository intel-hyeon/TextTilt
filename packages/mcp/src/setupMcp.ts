/**
 * TextTilt MCP 비파괴적 추가 스크립트
 * 실행: npm run texttilt:mcp-add
 *
 * 현재 클론된 TextTilt 저장소 절대 경로를 자동 감지해
 * Antigravity 전역 MCP 설정(~/.gemini/config/mcp_config.json)에
 * 기존 설정을 수정·삭제하지 않고 "texttilt" 항목만 안전하게 추가합니다.
 * 이미 "texttilt" 항목이 존재하면 덮어쓰지 않고 그대로 유지합니다 (--force 시에만 갱신).
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export interface McpServerEntry {
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
}

export interface McpConfigFile {
  mcpServers?: Record<string, McpServerEntry>;
  [key: string]: unknown;
}

export async function addTextTiltMcpEntry(options?: {
  repoRoot?: string;
  configPath?: string;
  force?: boolean;
}) {
  const repoRoot = options?.repoRoot ?? path.resolve(__dirname, '../../..');
  const configPath =
    options?.configPath ??
    path.join(os.homedir(), '.gemini', 'config', 'mcp_config.json');
  const force = options?.force ?? false;

  const tsxCliPath = path
    .join(repoRoot, 'node_modules', 'tsx', 'dist', 'cli.mjs')
    .replace(/\\/g, '/');
  const mcpEntryPath = path
    .join(repoRoot, 'packages', 'mcp', 'src', 'index.ts')
    .replace(/\\/g, '/');

  const newEntry: McpServerEntry = {
    command: 'node',
    args: [tsxCliPath, mcpEntryPath]
  };

  await fs.mkdir(path.dirname(configPath), { recursive: true });

  let existing: McpConfigFile = {};
  try {
    const raw = await fs.readFile(configPath, 'utf8');
    if (raw.trim()) {
      existing = JSON.parse(raw) as McpConfigFile;
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw err;
    }
  }

  const existingServers = existing.mcpServers ?? {};

  // 비파괴적 추가 원칙: 이미 "texttilt"가 있으면 --force 없이는 기존 설정을 수정하지 않음
  if (existingServers.texttilt && !force) {
    return {
      added: false,
      skippedExisting: true,
      configPath,
      entry: existingServers.texttilt
    };
  }

  const nextConfig: McpConfigFile = {
    ...existing,
    mcpServers: {
      ...existingServers,
      texttilt: newEntry
    }
  };

  await fs.writeFile(
    configPath,
    `${JSON.stringify(nextConfig, null, 2)}\n`,
    'utf8'
  );

  return {
    added: true,
    skippedExisting: false,
    configPath,
    entry: newEntry
  };
}

const isDirectRun =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectRun) {
  const force = process.argv.includes('--force');
  addTextTiltMcpEntry({ force })
    .then(({ added, skippedExisting, configPath, entry }) => {
      if (skippedExisting) {
        console.log(
          '[TextTilt MCP] 기존 mcp_config.json에 "texttilt" 항목이 이미 존재해 수정하지 않고 유지했습니다.'
        );
        console.log(`- 설정 파일: ${configPath}`);
        console.log(
          '- 경로를 강제로 갱신하려면: npm run texttilt:mcp-add -- --force'
        );
        return;
      }

      if (added) {
        console.log(
          '[TextTilt MCP] 기존 mcp_config.json을 보존하며 "texttilt" 항목을 추가했습니다.'
        );
        console.log(`- 설정 파일: ${configPath}`);
        console.log(`- 실행 명령: ${entry.command} ${entry.args?.join(' ')}`);
        console.log('');
        console.log('[다음 단계]');
        console.log(
          '1. Antigravity App 왼쪽 사이드바 Plugins > Installed > MCP Servers에서 새로고침(또는 앱 재시작)합니다.'
        );
        console.log(
          '2. 사이드 팬 "+" 메뉴나 왼쪽 사이드바의 "TextTilt 분석기"를 클릭하거나, 채팅창에 "TextTilt MCP 열어줘"라고 입력해 바로 사용합니다.'
        );
      }
    })
    .catch((err) => {
      console.error('[TextTilt MCP] 추가 실패:', err);
      process.exit(1);
    });
}
