/**
 * TextTilt MCP 자동 등록 스크립트
 * 실행: npm run setup:mcp
 *
 * 현재 클론된 TextTilt 저장소 절대 경로를 자동 감지해
 * Antigravity 전역 MCP 설정(~/.gemini/config/mcp_config.json)에
 * 기존 서버 설정을 보존하면서 "texttilt" MCP 서버를 등록합니다.
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export interface McpConfigFile {
  mcpServers?: Record<
    string,
    {
      command?: string;
      args?: string[];
      env?: Record<string, string>;
      url?: string;
    }
  >;
  [key: string]: unknown;
}

export async function registerTextTiltMcp(options?: {
  repoRoot?: string;
  configPath?: string;
}) {
  const repoRoot = options?.repoRoot ?? path.resolve(__dirname, '../../..');
  const configPath =
    options?.configPath ??
    path.join(os.homedir(), '.gemini', 'config', 'mcp_config.json');

  const tsxCliPath = path
    .join(repoRoot, 'node_modules', 'tsx', 'dist', 'cli.mjs')
    .replace(/\\/g, '/');
  const mcpEntryPath = path
    .join(repoRoot, 'packages', 'mcp', 'src', 'index.ts')
    .replace(/\\/g, '/');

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

  const nextConfig: McpConfigFile = {
    ...existing,
    mcpServers: {
      ...(existing.mcpServers ?? {}),
      texttilt: {
        command: 'node',
        args: [tsxCliPath, mcpEntryPath]
      }
    }
  };

  await fs.writeFile(
    configPath,
    `${JSON.stringify(nextConfig, null, 2)}\n`,
    'utf8'
  );

  return {
    configPath,
    entry: nextConfig.mcpServers!.texttilt
  };
}

const isDirectRun =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectRun) {
  registerTextTiltMcp()
    .then(({ configPath, entry }) => {
      console.log('[TextTilt MCP Setup] 등록 완료!');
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
    })
    .catch((err) => {
      console.error('[TextTilt MCP Setup] 실패:', err);
      process.exit(1);
    });
}
