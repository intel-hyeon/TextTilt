# TextTilt AI 활용 과정 및 오류 보정 · 트러블슈팅 기록

이 문서는 `TextTilt` 개발 중 **AI와 협업하며 발생한 실제 오류·설계 미흡 사례**와, 이를 **어떤 근거로 검증하고 바로잡았는지**를 기록합니다.

---

## 1. AI 활용 원칙 및 워크플로우

1. **기획 고정(Plan-First):** 코드를 쓰기 전 `PRD.md`와 `TODO.md`를 먼저 확정하고, 범위 제외(`제외-1`~`제외-5`)를 명시해 AI가 임의로 기능을 덧붙이지 않도록 통제했습니다.
2. **단계별 검증(Stage Gate):** 1~4단계를 나누어 각 단계마다 `npm test` · `npm run build` · 데스크톱(1280×800)/모바일(390×844) 실브라우저 점검을 거친 뒤 다음 단계로 진행했습니다.
3. **결정론적 코어 분리:** 수치 계산 로직은 LLM에 의존하지 않고 순수 TypeScript(`packages/core`)로 분리해 웹 앱·로컬 서버·MCP 서버가 100% 동일한 결과를 공유하도록 설계했습니다.

---

## 2. AI 오류 보정 및 트러블슈팅 사례

### 사례 1. 워크스페이스 의존성 버전 충돌 (`vitest` ↔ `vite` 6/7 타입 불일치)
- **상황:** 1단계 초기 `package.json` 작성 시 AI가 루트에 `vitest@^3.1.1`, 웹 패키지에 `vite@^6.2.4`를 배치했습니다.
- **문제 발생:** `npm run build` 실행 시 `packages/web/vite.config.ts`에서 `error TS2769` 타입 오류가 발생했습니다.
- **원인 진단:** `npm ls vite`로 확인한 결과 `vitest@3.2.7`과 `@vitejs/plugin-react@4.7.0`은 루트의 `vite@7.3.8`을 참조하는 반면, `packages/web`에는 `vite@6.4.6`이 중복 설치되어 `PluginOption` 타입이 충돌했습니다.
- **해결:** `packages/web/package.json`의 `vite` 버전을 `^7.3.0`으로 상향해 단일 버전(`7.3.8`)으로 중복 제거(dedupe)한 뒤 재설치·빌드하여 해결했습니다.

### 사례 2. 초기 데스크톱 2단 레이아웃의 정보 과밀 (사용자 피드백 기반 즉시 교정)
- **상황:** 1단계에서 AI가 데스크톱 화면을 2단 병렬 대시보드(`1440px`)로 구성해 9개 카드가 한 화면에 동시에 노출되었습니다.
- **문제 발견:** 실제 브라우저 스크린샷 확인 결과, 한 화면에 들어오는 정보가 지나치게 많아 가독성이 떨어지고 모바일 퍼스트 철학과도 어긋났습니다.
- **해결:** 데스크톱에서도 정보 과밀을 줄이도록 **중앙 집중형 단일 세로 흐름(`max-width: 960px`)**으로 개편하고, 각 카드·글자·입력창 크기를 확대했으며, **기울기 지표 4종 및 시각화·본문·진단 영역 전체를 `분석 대상 텍스트` 하단으로 재배치**했습니다. 변경 내역은 `PRD.md`와 `TODO.md`에 기록했습니다.

### 사례 3. Git 원격 이력 정렬 중 실행 중이던 Vite `/api` 프록시 유실
- **상황:** 로컬 초기화 커밋과 GitHub 원격 `Initial commit`을 정렬(`git checkout -B main origin/main`)하는 과정에서, 백그라운드에서 실행 중이던 Vite 개발 서버가 잠시 삭제되었다 복원된 `vite.config.ts`를 놓쳤습니다.
- **문제 발견:** 2단계 브라우저 자동 검증 시 `GET /api/health`가 JSON 대신 `index.html`(`text/html`)을 반환하고 `POST /api/analyze`가 `404`로 실패하는 현상을 즉시 포착했습니다.
- **해결:** 백그라운드 `npm run dev` 태스크를 종료 후 재기동해 Vite `/api` 프록시와 `tsx watch` Express 서버를 정상 복구했고, 재검증에서 4대 지표 API 응답과 동일 입력 재현성을 확인했습니다.

### 사례 4. 모바일 하단 툴팁 CSS `!important`가 데스크톱 인라인 좌표를 덮어쓴 문제
- **상황:** 3단계 형광펜 툴팁을 모바일에서는 화면 하단 고정 카드, 데스크톱에서는 호버한 단어/문장 위 플로팅 카드로 동작하도록 작성했습니다.
- **문제 발견:** 초기 CSS의 기본 `.hl-tooltip` 규칙에 `left: 12px !important; top: auto !important;`가 들어가 있어, 데스크톱(`min-width: 768px`)에서 계산된 인라인 `left`/`top` 좌표를 덮어쓰는 버그가 있었습니다.
- **해결:** 모바일 전용 하단 고정 스타일을 `@media (max-width: 767px)`로 분리하고, 데스크톱 기본 스타일에서는 `!important`를 제거하며 뷰포트 상단 여유(`anchorY < 240`)에 따라 위/아래 자동 반전(`.place-above` / `.place-below`)을 적용해 해결했습니다.

### 사례 5. 한국어 문장 분리 및 조사 정리 시 기술 표기·어간 훼손 방지
- **상황:** 한/영 혼합 보고서와 기획서에는 `Node.js`, `v24.16.0`, `3.14ms`, `1. 프로젝트 배경`처럼 마침표가 포함된 표현이 자주 등장합니다.
- **문제 예방 및 검증:** 단순 `.split('.')`을 쓰지 않고 소수/버전/도메인/번호 제목 보호 규칙을 작성했으며, 한국어 조사 제거 시 2글자 이상 어간 보호 규칙(`stem.length - suffix.length >= 2`)을 적용해 `"자동화"`, `"일정"` 같은 핵심어가 훼손되지 않음을 Vitest 단위 테스트(`packages/core/src/__tests__/analyzer.test.ts`)로 검증했습니다.

### 사례 6. PowerShell 인라인 `tsx -e` 따옴표 이스케이프 오류
- **상황:** 4단계 MCP 데모 리포트 시드 생성 시 PowerShell 명령줄에서 `npx tsx -e "..."`로 한글·특수문자 포함 코드를 직접 실행하려다 문자열 파싱 오류가 발생했습니다.
- **해결:** 일회성 인라인 실행 대신 재사용 가능한 스크립트 파일(`packages/mcp/src/demo.ts`)과 `npm run demo:mcp` 명령으로 정식화해, 채점자도 Windows/macOS 어디서나 동일한 한 줄 명령으로 MCP 연동을 재현할 수 있게 개선했습니다.

### 사례 7. MCP Stdio 설정에서 `npm run`의 `stdout` 배너 출력 충돌 및 UI 경로 보정
- **상황:** 초기 `README.md`의 MCP 설정 예시를 `command: "npm", args: ["run", "dev:mcp"]`로 안내했으나, Windows 환경에서 `npm run`은 실행 헤더(`> texttilt@0.1.0 dev:mcp`)를 `stdout`으로 출력해 Stdio JSON-RPC 프로토콜을 오염시킬 위험이 있었습니다. 또한 Antigravity 앱 UI의 MCP 확인 경로가 구버전 IDE 기준(`... > MCP Servers`)으로 안내되었습니다.
- **검증 및 해결:** 실제 Stdio 파이프에 JSON-RPC `initialize` 요청을 흘려 검증한 결과, `node`로 `node_modules/tsx/dist/cli.mjs`와 `packages/mcp/src/index.ts`를 직접 실행하면 `stdout`에 순수 JSON-RPC 응답만 출력됨을 확인했습니다. 이에 `README.md` 설정을 `node` + `tsx/dist/cli.mjs` 방식으로 전면 보정하고, Antigravity App 기준 정확한 확인 경로(`Plugins > Installed > MCP Servers`)를 명시했습니다.
