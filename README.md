# TextTilt

> **‘전례 없는(Unprecedented)’ 한 문장 정의:**  
> 문장을 AI가 대신 고쳐 써주거나 요약해 주는 기존 글쓰기 도구를 넘어, 글 안의 단어 반복·구간별 길이 편중·키워드 쏠림·문장 단조로움을 **LLM 추론 없는 결정론적 기울기(Tilt) 지표와 본문 하이라이트 시각화**로 해부하고, **로컬 MCP App + Agent Skill**로 원문 대필 없이 구조 수정 방향만 진단하는 모바일 퍼스트 문서 구조 진단 앱

---

## 1. 프로젝트 기획·진행·스킬 문서

채점자가 프로젝트의 초기 구상, 변경 이력, 구현 범위 및 Agent Skill 명세를 한눈에 확인할 수 있도록 저장소 루트에 핵심 문서를 유지하고 지속적으로 갱신했습니다.

| 문서 | 설명 |
| --- | --- |
| [PRD.md](./PRD.md) | 제품 요구 사항, 확정 설계 결정(TS 단일 스택·프리셋/민감도·모바일 퍼스트), 범위 제외 및 변경 이력 |
| [TODO.md](./TODO.md) | 1~6단계 구현 체크리스트 및 단계별 `[완료]`·`[변경]`·`[추가]`·`~~[삭제]~~` 이력 |
| [SKILLS.md](./SKILLS.md) | `texttilt-diagnose` Agent Skill 설계 철학, MCP 7개 도구(MCP App 포함) 매핑, 경량 JSON 스키마 명세 |
| [.agent/skills/texttilt-diagnose/SKILL.md](./.agent/skills/texttilt-diagnose/SKILL.md) | 에이전트 자동 탐색용 표준 Agent Skill 파일 |
| [docs/ai-troubleshooting.md](./docs/ai-troubleshooting.md) | AI 활용 원칙 및 개발 중 발생한 실제 오류 보정 · 트러블슈팅 사례 7건 |

---

## 2. 핵심 기능 및 4대 결정론적 기울기 지표

`TextTilt`는 동일 입력에 대해 매번 100% 동일한 결과를 보장하는 순수 TypeScript 결정론적 분석 엔진(`@texttilt/core`)을 웹 앱·로컬 API 서버·MCP 서버가 그대로 공유합니다.

1. **전체 기울기 점수 (`0~100점`)**: 구간 분량 편중(40%) + 반복·어휘 다양성(35%) + 문장 패턴 단조로움(25%) 가중 종합 점수 및 `균형` / `주의` / `편중 경고` 등급 판정
2. **구간 분량 편중**: 문단별 글자 비중, 평균 대비 편중 배수(`x.xx배`), 평균/주의/심각 점선 기준선이 포함된 반응형 막대 차트
3. **반복 · 어휘 다양성**: 한국어 조사 정리 + 한/영 혼합 토크나이징, 길이 보정 어휘 다양성(MATTR), 상위 키워드 반복률 및 구간별 쏠림 히트맵
4. **문장 패턴 단조로움**: 문장 길이 변동계수(CV) 및 동일 구간 내 연속 종결 어미(`~했습니다` 등) 반복 탐지
5. **본문 진단 하이라이트 + 4대 지표 툴팁**: 편향된 단어와 문장에 하이라이트 표시를 입히고, **마우스 오버(데스크톱) 또는 터치(모바일)** 시 **4대 지표 중 어디에 해당하는지(`●`/`○`)**와 정확한 수치 근거를 즉시 표시
6. **문서 유형 프리셋 & 민감도 슬라이더**: `기획서` / `발표 대본` / `보고서` 기본 임계치와 민감도(`10`~`90`) 실시간 조절
7. **로컬 MCP 서버 + 대화형 MCP App + 경량 파일 기반 진단 리포트**: 결정론적 엔진 덕분에 JSON 추출 파일에는 중복 지표(`analysis`)를 빼고 **원문(`sourceText`)·프리셋·민감도·진단 내용만 경량 압축 저장(`PortableDiagnosisReport`)**합니다. 작성 시 즉시 저장하지 않고 **`JSON 다운로드`**를 누를 때만 기기에 파일로 저장되며, **`분석 대상 텍스트 > 리포트 불러오기`**(형식 불일치 시 클릭·터치로 닫히는 오류 팝업)로 열면 점수가 결정론적으로 재계산되고 본문 수정 시 실시간 변하며 불러온 리포트 내용은 직접 갱신 전까지 유지됩니다.

---

## 3. 기술 구조 (Architecture)

```mermaid
flowchart TD
    UserWeb["사용자 (모바일 LAN / 데스크톱 브라우저)"] --> Web["@texttilt/web (React + Vite, 포트 5173)"]
    Web -->|"/api/* 프록시 (개발) 또는 단일 포트 서빙 (4000)"| Server["@texttilt/server (Node + Express, 0.0.0.0:4000)"]

    UserMcp["사용자 (Antigravity MCP App 탭)"] -->|"postMessage JSON-RPC (SEP-1865)"| McpApp["ui://texttilt/analyzer.html (@modelcontextprotocol/ext-apps)"]
    McpApp -->|"tools/call"| Mcp["@texttilt/mcp (@modelcontextprotocol/sdk)"]
    Agent["AI 에이전트 + texttilt-diagnose SKILL.md"] -->|"MCP Stdio JSON-RPC"| Mcp

    Server --> Core["@texttilt/core (결정론적 분석 엔진 · 프리셋 · 경량 리포트 검증)"]
    Mcp --> Core
    Web -.->|"기본 통계 / 경량 리포트 검증 공유"| Core

    Server <--> Data[("로컬 파일 저장소: data/documents & data/reports")]
    Mcp <--> Data
```

### 워크스페이스 구성
- `packages/core`: 결정론적 구간/문장 분리, 한국어 조사 정규화, 4대 기울기 지표 계산, 프리셋/민감도 스케일링, 규칙 기반 진단, 경량 리포트 스키마(`PortableDiagnosisReport`) 및 검증기(`validateDiagnosisReportJson`), 경로 안전 로컬 파일 스토리지(`@texttilt/core/node-storage`)
- `packages/server`: 로컬 PC 임시 API 서버 (`GET /api/health`, `POST /api/analyze`, `GET /api/documents`, `GET /api/documents/:id`, `GET/POST/DELETE /api/reports`, `GET/PATCH/DELETE /api/reports/:reportId`) + 빌드된 웹 정적 파일 단일 포트(4000) 서빙
- `packages/mcp`: 표준 MCP 서버 + **SEP-1865 대화형 MCP App UI** (`ui://texttilt/analyzer.html`, 7개 도구: `open_texttilt_app`, `list_local_documents`, `read_local_document`, `analyze_document`, `save_diagnosis_report`, `list_diagnosis_reports`, `read_diagnosis_report`)
- `packages/web`: 모바일 퍼스트(390px 3-탭) → 데스크톱 단일 세로 집중형(`960px`) 확장 웹 앱

---

## 4. 로컬 PC 서버 실행 및 모바일 접속 방법

> 별도 클라우드 서버 없이 로컬 PC에서 서버와 웹 앱을 실행하는 방식으로 제작되었습니다. 아래 절차만으로 새 환경에서 바로 실행할 수 있습니다.

### 사전 요구 사항
- **Node.js 20 이상** (개발·검증 환경: Node.js `v24.16.0`, npm `11.13.0`)

### 4-1. 설치 및 원클릭 동시 실행 (개발 모드, 권장)
```bash
git clone https://github.com/intel-hyeon/TextTilt.git
cd TextTilt
npm install
npm run dev
```
- **데스크톱 접속:** `http://localhost:5173`
- **로컬 API 서버 헬스체크:** `http://localhost:4000/api/health`

### 4-2. 스마트폰(모바일)에서 로컬 PC 서버 접속하기
1. 스마트폰을 **서버가 실행 중인 PC와 동일한 Wi-Fi**에 연결합니다.
2. `npm run dev` 실행 시 터미널의 `Network: http://<PC-LAN-IP>:5173` 주소 또는 PC 웹 화면 우측 상단의 **`로컬 서버 연결됨`** 배지를 클릭해 표시되는 **`모바일 LAN: http://<PC-LAN-IP>:5173`** 주소를 확인합니다.
3. 스마트폰 브라우저 주소창에 `http://<PC-LAN-IP>:5173`을 입력해 접속합니다. (`/api` 요청은 PC의 Vite가 로컬 Express 서버 `127.0.0.1:4000`으로 자동 프록시하므로 별도 CORS/IP 설정이 필요 없습니다.)
4. **Windows 방화벽으로 모바일 접속이 막힐 경우 (관리자 권한 PowerShell):**
   ```powershell
   New-NetFirewallRule -DisplayName "TextTilt Dev 5173" -Direction Inbound -Protocol TCP -LocalPort 5173 -Action Allow -Profile Private
   ```

### 4-3. 개별 실행 및 프로덕션 단일 포트 실행 (포트 4000 통합 서빙)
```bash
# 개발 모드 개별 실행
npm run dev:server   # 로컬 Express API 서버 (0.0.0.0:4000)
npm run dev:web      # Vite 모바일 퍼스트 웹 앱 (0.0.0.0:5173)

# 프로덕션 빌드 후 단일 포트(4000)로 웹 + API 통합 서빙
npm run build
npm start            # (= npm --workspace @texttilt/server run start)
# -> PC: http://localhost:4000 / 모바일: http://<PC-LAN-IP>:4000
```

---

## 5. MCP 서버 · 대화형 MCP App · Agent Skill 실행 방법

`TextTilt`는 별도 웹 브라우저를 열지 않고도 **Antigravity 내부에서 MCP App(`TextTilt 분석기`)을 직접 열어 텍스트를 붙여넣고 분석·경량 JSON 다운로드/불러오기**를 수행할 수 있습니다. 아래 절차만으로 새 환경에서도 MCP App까지 바로 실행할 수 있습니다.

### 5-1. 원클릭 MCP 항목 추가 및 MCP App 빌드 (권장)
```bash
npm install
npm run texttilt:mcp-add
```
위 명령(`texttilt:` 네임스페이스 적용으로 다른 프로젝트 스크립트와 중복 방지) 한 번으로 다음이 안전하게 실행됩니다.
1. 대화형 MCP App UI 단일 번들(`packages/mcp/assets/analyzer.html`) 빌드
2. 현재 PC의 `TextTilt` 절대 경로를 자동 감지해 Antigravity 전역 설정 파일(`~/.gemini/config/mcp_config.json`)에 **`texttilt` 항목만 비파괴적으로 추가** *(기존에 등록된 다른 MCP 서버 설정은 절대 건드리지 않으며, 이미 `texttilt` 항목이 존재하는 경우에도 덮어쓰지 않고 그대로 유지합니다. 강제 갱신이 필요할 때만 `npm run texttilt:mcp-add -- --force` 사용)*

### 5-2. Antigravity에서 MCP 연결 확인 및 `TextTilt 분석기` 열기
1. **연결 확인:** Antigravity App 왼쪽 사이드바 **`Plugins` > `Installed` 탭 > `MCP Servers`**로 이동해 새로고침(또는 Antigravity 앱 재시작)합니다.
   - 목록에 `texttilt` 서버와 **7개 도구**(`open_texttilt_app`, `analyze_document`, `list_local_documents`, `read_local_document`, `save_diagnosis_report`, `list_diagnosis_reports`, `read_diagnosis_report`)가 표시되면 연결 완료입니다.
   - *(만약 `Installed` 탭에 `MCP Servers` 섹션이 숨겨져 있다면 왼쪽 사이드바 `Settings > General > Interface Layout`을 **`Software Engineering`**으로 전환하세요.)*
2. **MCP App 직접 열어 붙여넣기 분석하기:**
   - Antigravity 사이드 팬 **`+` 메뉴** 또는 왼쪽 사이드바의 **`TextTilt 분석기`**를 클릭하거나,
   - 채팅창에 **`"TextTilt MCP 열어줘"`**라고 입력합니다.
   - 열린 `TextTilt MCP 분석기` 화면에 텍스트를 붙여넣으면 4대 기울기 지표, 구간별 편중 막대, 본문 진단 하이라이트(4대 지표 툴팁), 기본 진단, **`진단 리포트`** 작성 및 경량 **`JSON 다운로드`** / **`리포트 불러오기`**가 바로 동작합니다.
3. **Agent Skill(`texttilt-diagnose`) 연동 실행하기:**
   - 채팅창에 **`"TextTilt MCP로 final-speech.md를 분석하고, texttilt-diagnose 스킬 기준으로 진단 리포트를 저장해 줘"`**라고 입력합니다.
   - `data/reports/`에 저장된 경량 리포트 JSON 파일은 웹 앱(`http://localhost:5173`) 또는 MCP App 상단 **`분석 대상 텍스트 > 리포트 불러오기`**에서 열어 원문 하이라이트와 함께 확인할 수 있습니다.

### 5-3. 수동 `mcp_config.json` 추가 예시 및 1초 프로토콜 데모
자동 추가(`npm run texttilt:mcp-add`) 대신 수동으로 `~/.gemini/config/mcp_config.json`의 `mcpServers` 객체 안에 아래 `texttilt` 항목만 추가해도 됩니다.

> **주의:** Windows에서 `npm run`으로 Stdio MCP를 실행하면 `> texttilt@0.1.0 dev:mcp` 배너가 `stdout`에 섞여 JSON-RPC가 깨질 수 있으므로, 반드시 `node`로 `tsx/dist/cli.mjs`를 직접 실행합니다.

```json
{
  "mcpServers": {
    "texttilt": {
      "command": "node",
      "args": [
        "<TextTilt_절대경로>/node_modules/tsx/dist/cli.mjs",
        "<TextTilt_절대경로>/packages/mcp/src/index.ts"
      ]
    }
  }
}
```

MCP 클라이언트 없이 터미널에서 1초 만에 MCP 도구 호출(`list_local_documents` → `analyze_document` → `save_diagnosis_report`)을 검증하려면 아래 명령을 실행합니다.
```bash
npm run demo:mcp
```

---

## 6. AI 활용 과정 및 오류 보정 사례 요약

- **AI 활용 원칙:** `PRD.md`와 `TODO.md`를 먼저 확정하고 범위 제외(`제외-1`~`제외-5`)를 명시한 뒤, 1~6단계마다 단위·통합 테스트와 데스크톱(1280×800)/모바일(390×844) 실브라우저 검증을 거쳐 진행했습니다. 수치 계산은 LLM 대신 결정론적 TypeScript 코어(`@texttilt/core`)에, 구조 진단 가이드는 표준 MCP + Agent Skill에 명확히 분리했습니다.
- **주요 AI 오류 보정 · 트러블슈팅 사례** *(전체 7건 상세 기록: [docs/ai-troubleshooting.md](./docs/ai-troubleshooting.md))*:
  1. **Vitest ↔ Vite 6/7 중복 버전 충돌(`TS2769`):** `npm ls vite`로 중복 설치 원인을 진단해 `vite@^7.3.0`으로 단일화 해결
  2. **초기 2단 데스크톱 레이아웃 정보 과밀:** 스크린샷 검수 후 모바일 퍼스트 기반 단일 세로 흐름(`960px`) 및 분석 대상 텍스트 하단 배치로 개편
  3. **모바일 툴팁 `!important`의 데스크톱 좌표 덮어쓰기:** 모바일 하단 고정 규칙을 `@media (max-width: 767px)`로 격리하고 상단 자동 반전 적용
  4. **MCP Stdio 실행 시 `npm run` stdout 배너 오염 예방:** `node` + `tsx/dist/cli.mjs` 직접 실행 검증 및 비파괴적 추가 스크립트(`npm run texttilt:mcp-add`)로 정식화

---

## 7. 테스트 방법과 결과

### 테스트 실행 명령
```bash
npm test       # Vitest 단위 테스트 + HTTP API 통합 테스트 + MCP 통합 테스트 전체 실행
npm run build  # 4개 패키지 TypeScript 타입체크 + MCP App 번들 + Vite 프로덕션 번들 검증
```

### 테스트 결과 요약 (총 3개 테스트 스위트 · 20개 테스트 통과)
| 테스트 파일 | 범위 | 항목 수 | 주요 검증 내용 |
| --- | --- | --- | --- |
| `packages/core/src/__tests__/analyzer.test.ts` | 단위 테스트 | 11건 | 한/영 혼합·버전/숫자 보호 분리, 빈 입력·단일 구간 경계값, 동일 입력 5회 100% 재현성, 샘플 3종 편중·반복·단조로움 탐지, 프리셋/민감도 임계치, 규칙 기반 진단, `toPortableReport` 경량화 및 `validateDiagnosisReportJson` 스키마 검증 |
| `packages/server/src/__tests__/server.integration.test.ts` | API 통합 테스트 | 6건 | `/api/health`, `/api/analyze` 결정론적 일치, `/api/documents` 읽기 및 경로 이탈(`../`) 400 차단, `/api/reports` 유형별(`agent_skill`/`deterministic_snapshot`) 경량 저장·이름 수정(`PATCH`)·개별 삭제·전체 삭제 |
| `packages/mcp/src/__tests__/mcp.integration.test.ts` | MCP 통합 테스트 | 3건 | 7개 MCP 도구 및 `ui://texttilt/analyzer.html` MCP App 리소스 검증, E2E 분석·경량 리포트 저장/조회 흐름, `npm run texttilt:mcp-add` 비파괴적 추가 검증 |

---

## 8. 역할 분담
- **1인 개인 프로젝트 (`intel-hyeon`)**: 기획(PRD/TODO 수립), 결정론적 분석 엔진 설계, 모바일 퍼스트 UI/시각화·하이라이트 인터랙션, 로컬 Express API 서버, MCP 서버·SEP-1865 MCP App 및 Agent Skill(`SKILL.md`) 구현, 테스트 및 문서화 전 과정 단독 수행

---

## 9. 한계와 회고

### 한계
1. **형태소 분석기 미탑재(규칙 기반 조사 정리):** 외부 네이티브 형태소 분석기 의존성을 피하고 로컬 설치 재현성을 최대화하기 위해 결정론적 접미사/조사 제거 규칙을 사용했습니다. 대부분의 일반 명사·기술 용어는 안정적으로 정규화되지만, 불규칙 활용 동사나 복합 고유명사의 정밀 분석에는 한계가 있습니다.
2. **로컬 PC 임시 서버 의존:** 별도 상시 호스팅 서버 없이 로컬 PC에서 실행하는 구조이므로, 스마트폰 접속 시 동일 Wi-Fi 환경 및 Windows 방화벽 허용이 필요합니다.
3. **긴 문서의 의미적 중복(유의어) 미탐지:** 결정론적 표면어·어간 기반 계산이므로 `"자동화"`와 `"무인 처리"`처럼 단어 형태가 다른 의미적 중복은 Agent Skill 단계의 정성 진단으로 보완해야 합니다.

### 회고
- AI에게 모든 분석을 맡기기보다 **수치 계산은 결정론적 코드**, **구조 해석·수정 방향 제안은 표준 Agent Skill + MCP**로 역할을 분리함으로써, 결과의 일관성과 AI 활용의 타당성을 동시에 확보할 수 있었습니다.
- 또한 결정론적 엔진의 특성을 살려 리포트 JSON에서 중복 지표(`analysis`)를 제거하고 원문·진단 내용만 경량 압축 저장하는 구조로 발전시키면서, 파일 크기 절감과 본문 수정 시 실시간 재계산 정확도를 동시에 얻었습니다.
- 1단계 화면 과밀 문제, `vite` 6/7 중복 충돌, 모바일 툴팁 `!important` 덮어쓰기, `npm run` MCP stdout 오염 예방 등 실제 개발 과정에서 마주친 문제를 테스트와 브라우저 검증으로 빠르게 교정하며 `PRD.md`와 `TODO.md`에 투명하게 기록한 경험이 프로젝트 완성도를 높이는 데 크게 기여했습니다.

---

## 10. 발표 자료

- **발표 슬라이드 (12장 · 실제 실행 화면 스크린샷 5종 · 발표자 노트 포함):** [docs/presentation/TextTilt-Final-Presentation.pptx](./docs/presentation/TextTilt-Final-Presentation.pptx)
- **5분 발표 대본 (TextTilt MCP `speech` 프리셋 자가 진단 통과본):** [docs/presentation/presentation-script.md](./docs/presentation/presentation-script.md)
- **실행 화면 캡처 원본:** [docs/presentation/assets/](./docs/presentation/assets/)
