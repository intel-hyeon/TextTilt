# TextTilt

> **‘전례 없는(Unprecedented)’ 한 문장 정의:**  
> 문장을 AI가 대신 고쳐 써주거나 요약해 주는 기존 글쓰기 도구를 넘어, 글 안의 단어 반복·구간별 길이 편중·키워드 쏠림·문장 단조로움을 **LLM 추론 없는 결정론적 기울기(Tilt) 지표와 형광펜 시각화**로 해부하고, **로컬 MCP + Agent Skill**로 원문 대필 없이 구조 수정 방향만 진단하는 모바일 퍼스트 문서 구조 진단 앱

---

## 1. 프로젝트 기획·진행·스킬 문서

채점자가 프로젝트의 초기 구상, 변경 이력, 구현 범위 및 Agent Skill 명세를 한눈에 확인할 수 있도록 저장소 루트에 핵심 문서를 유지하고 지속적으로 갱신했습니다.

| 문서 | 설명 |
| --- | --- |
| [PRD.md](./PRD.md) | 제품 요구 사항, 확정 설계 결정(TS 단일 스택·프리셋/민감도·모바일 퍼스트), 범위 제외 및 변경 이력 |
| [TODO.md](./TODO.md) | 1~5단계 구현 체크리스트 및 단계별 `[완료]`·`[변경]`·`[추가]`·`~~[삭제]~~` 이력 |
| [SKILLS.md](./SKILLS.md) | `texttilt-diagnose` Agent Skill 설계 철학, MCP 6개 도구 매핑, 입출력 JSON 스키마 명세 |
| [.agent/skills/texttilt-diagnose/SKILL.md](./.agent/skills/texttilt-diagnose/SKILL.md) | 에이전트 자동 탐색용 표준 Agent Skill 파일 |
| [docs/ai-troubleshooting.md](./docs/ai-troubleshooting.md) | AI 활용 원칙 및 개발 중 발생한 실제 오류 보정 · 트러블슈팅 사례 6건 |

---

## 2. 핵심 기능 및 4대 결정론적 기울기 지표

`TextTilt`는 동일 입력에 대해 매번 100% 동일한 결과를 보장하는 순수 TypeScript 결정론적 분석 엔진(`@texttilt/core`)을 웹 앱·로컬 API 서버·MCP 서버가 그대로 공유합니다.

1. **전체 기울기 점수 (`0~100점`)**: 구간 분량 편중(40%) + 반복·어휘 다양성(35%) + 문장 패턴 단조로움(25%) 가중 종합 점수 및 `균형` / `주의` / `편중 경고` 등급 판정
2. **구간 분량 편중**: 문단별 글자 비중, 평균 대비 편중 배수(`x.xx배`), 평균/주의/심각 점선 기준선이 포함된 반응형 막대 차트
3. **반복 · 어휘 다양성**: 한국어 조사 정리 + 한/영 혼합 토크나이징, 길이 보정 어휘 다양성(MATTR), 상위 키워드 반복률 및 구간별 쏠림 히트맵
4. **문장 패턴 단조로움**: 문장 길이 변동계수(CV) 및 동일 구간 내 연속 종결 어미(`~했습니다` 등) 반복 탐지
5. **본문 형광펜 하이라이트 + 4대 지표 툴팁**: 편향된 단어와 문장에 형광펜 스타일 표시를 입히고, **마우스 오버(데스크톱) 또는 터치(모바일)** 시 **4대 지표 중 어디에 해당하는지(`●`/`○`)**와 정확한 수치 근거를 즉시 표시
6. **문서 유형 프리셋 & 민감도 슬라이더**: `기획서` / `발표 대본` / `보고서` 기본 임계치와 민감도(`10`~`90`) 실시간 조절
7. **로컬 MCP 서버 + Agent Skill 리포트 뷰어**: `data/documents/`의 로컬 문서를 읽어 결정론적으로 분석하고, `texttilt-diagnose` Skill이 생성한 비대필(`rewriteEntireDocument: false`) 진단 리포트를 `data/reports/`에 저장해 웹 앱에서 원문 형광펜과 함께 열람

---

## 3. 기술 구조 (Architecture)

```mermaid
flowchart TD
    User["사용자 (모바일 LAN / 데스크톱 브라우저)"] --> Web["@texttilt/web (React + Vite, 포트 5173)"]
    Web -->|"/api/* 프록시"| Server["@texttilt/server (Node + Express, 0.0.0.0:4000)"]
    Agent["AI 에이전트 + texttilt-diagnose SKILL.md"] -->|"MCP Stdio JSON-RPC"| Mcp["@texttilt/mcp (@modelcontextprotocol/sdk)"]

    Server --> Core["@texttilt/core (결정론적 분석 엔진 · 프리셋 · 규칙 진단)"]
    Mcp --> Core
    Web -.->|"기본 통계 / 타입 공유"| Core

    Server <--> Data[("로컬 파일 저장소: data/documents & data/reports")]
    Mcp <--> Data
```

### 워크스페이스 구성
- `packages/core`: 결정론적 구간/문장 분리, 한국어 조사 정규화, 4대 기울기 지표 계산, 프리셋/민감도 스케일링, 규칙 기반 진단, 경로 안전 로컬 파일 스토리지(`@texttilt/core/node-storage`)
- `packages/server`: 로컬 PC 임시 API 서버 (`GET /api/health`, `POST /api/analyze`, `GET /api/documents`, `GET /api/documents/:id`, `GET/POST/DELETE /api/reports`, `GET/PATCH/DELETE /api/reports/:reportId`)
- `packages/mcp`: 표준 MCP 서버 + **SEP-1865 대화형 MCP App UI** (`ui://texttilt/analyzer.html`, 7개 도구: `open_texttilt_app`, `list_local_documents`, `read_local_document`, `analyze_document`, `save_diagnosis_report`, `list_diagnosis_reports`, `read_diagnosis_report`)
- `packages/web`: 모바일 퍼스트(390px 3-탭) → 데스크톱 단일 세로 집중형(`960px`) 확장 웹 앱

---

## 4. 로컬 PC 서버 실행 및 모바일 접속 방법

> 별도 클라우드 서버 없이 로컬 PC에서 서버와 웹 앱을 실행하는 방식으로 제작되었습니다. 아래 절차만으로 새 환경에서 바로 실행할 수 있습니다.

### 사전 요구 사항
- **Node.js 20 이상** (개발·검증 환경: Node.js `v24.16.0`, npm `11.13.0`)

### 4-1. 설치 및 원클릭 동시 실행 (권장)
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

### 4-3. 개별 실행 및 프로덕션 단일 포트 실행
```bash
# 개발 모드 개별 실행
npm run dev:server   # 로컬 Express API 서버 (0.0.0.0:4000)
npm run dev:web      # Vite 모바일 퍼스트 웹 앱 (0.0.0.0:5173)

# 프로덕션 빌드 후 단일 포트(4000)로 웹 + API 통합 서빙
npm run build
npm --workspace @texttilt/server run start
# -> PC: http://localhost:4000 / 모바일: http://<PC-LAN-IP>:4000
```

---

## 5. MCP 서버 & Agent Skill 실행 방법

### 5-1. MCP 서버 연동 1초 데모 실행
로컬 MCP 서버의 `list_local_documents` → `analyze_document` → `save_diagnosis_report` 파이프라인을 실제 MCP 프로토콜(`InMemoryTransport`)로 즉시 실행해 `data/reports/proposal-draft-skill-demo.json`을 생성합니다.
```bash
npm run demo:mcp
```
실행 후 웹 앱의 **저장된 MCP · Agent Skill 진단 리포트** 카드에서 **`MCP 리포트 새로고침`**을 누르면 방금 저장된 진단 리포트를 바로 확인할 수 있습니다.

### 5-2. MCP 서버 Stdio 직접 실행 및 Antigravity 연동 설정
```bash
npm run dev:mcp
```
Antigravity의 전역 MCP 설정 파일(`~/.gemini/config/mcp_config.json`, Windows 예: `C:\Users\<사용자명>\.gemini\config\mcp_config.json`)에 아래 설정을 추가합니다.

> **주의:** Windows 환경에서 `npm run`으로 Stdio MCP를 실행하면 `> texttilt@0.1.0 dev:mcp` 배너가 `stdout`에 섞여 JSON-RPC가 깨질 수 있으므로, 아래와 같이 `node`로 `tsx/dist/cli.mjs`를 직접 실행하는 방식을 권장합니다.

```json
{
  "mcpServers": {
    "texttilt": {
      "command": "node",
      "args": [
        "C:/Users/hjs05/OneDrive/Desktop/TextTilt/node_modules/tsx/dist/cli.mjs",
        "C:/Users/hjs05/OneDrive/Desktop/TextTilt/packages/mcp/src/index.ts"
      ]
    }
  }
}
```
*(다른 PC에서 실행할 때는 위 경로를 해당 PC의 `TextTilt` 클론 절대 경로로 변경하세요.)*

- **연결 확인 (Antigravity App):** 왼쪽 사이드바 **`Plugins` > `Installed` 탭 > `MCP Servers`**에서 `texttilt` 서버와 7개 도구(`open_texttilt_app` MCP App 포함)를 확인합니다. *(목록에 보이지 않으면 새로고침 또는 앱 재시작, `Settings > General > Interface Layout`이 `Software Engineering`인지 확인)*
- **MCP App 직접 열기 (텍스트 붙여넣기 분석):** Antigravity 사이드 팬 `+` 메뉴·왼쪽 사이드바의 **`TextTilt 분석기`**를 클릭하거나 채팅창에서 `"TextTilt MCP 열어줘"`라고 요청하면 대화형 MCP App(`ui://texttilt/analyzer.html`)이 열려 별도 웹 브라우저 없이 텍스트를 붙여넣고 즉시 분석·하이라이트·리포트 저장을 실행할 수 있습니다.
- **Agent Skill 연동 예시:** 에이전트에게 `.agent/skills/texttilt-diagnose/SKILL.md` 지침에 따라 `"TextTilt MCP로 proposal-draft.md를 분석하고 진단 리포트를 저장해 줘"`라고 요청하면, 결정론적 분석과 비대필 구조 진단 리포트 저장이 자동으로 연동되며 웹 앱의 **`MCP 리포트 새로고침`**으로 즉시 열람할 수 있습니다.

---

## 6. 테스트 방법과 결과

### 테스트 실행 명령
```bash
npm test       # Vitest 단위 테스트 + HTTP API 통합 테스트 + MCP 통합 테스트 전체 실행
npm run build  # 4개 패키지 TypeScript 타입체크 + Vite 프로덕션 번들 검증
```

### 테스트 결과 요약 (총 3개 테스트 스위트 · 18개 테스트 통과)
| 테스트 파일 | 범위 | 항목 수 | 주요 검증 내용 |
| --- | --- | --- | --- |
| `packages/core/src/__tests__/analyzer.test.ts` | 단위 테스트 | 10건 | 한/영 혼합·버전/숫자 보호 분리, 빈 입력·단일 구간 경계값, 동일 입력 5회 100% 재현성, 샘플 3종 편중·반복·단조로움 탐지, 프리셋/민감도 임계치, 규칙 기반 진단 생성 |
| `packages/server/src/__tests__/server.integration.test.ts` | API 통합 테스트 | 6건 | `/api/health`, `/api/analyze` 결정론적 일치, `/api/documents` 읽기 및 경로 이탈(`../`) 400 차단, `/api/reports` 유형별(`agent_skill`/`deterministic_snapshot`) 저장·이름 수정(`PATCH`)·개별 삭제·전체 삭제 |
| `packages/mcp/src/__tests__/mcp.integration.test.ts` | MCP 통합 테스트 | 2건 | 6개 MCP 도구 등록 검증, `list_local_documents` → `read_local_document` → `analyze_document` → `save_diagnosis_report` → `list/read_diagnosis_reports` E2E 흐름 및 `@texttilt/core` 결과 100% 일치 |

---

## 7. 역할 분담
- **1인 개인 프로젝트 (`intel-hyeon`)**: 기획(PRD/TODO 수립), 결정론적 분석 엔진 설계, 모바일 퍼스트 UI/시각화·형광펜 인터랙션, 로컬 Express API 서버, MCP 서버 및 Agent Skill(`SKILL.md`) 구현, 테스트 및 문서화 전 과정 단독 수행

---

## 8. 한계와 회고

### 한계
1. **형태소 분석기 미탑재(규칙 기반 조사 정리):** 외부 네이티브 형태소 분석기 의존성을 피하고 로컬 설치 재현성을 최대화하기 위해 결정론적 접미사/조사 제거 규칙을 사용했습니다. 대부분의 일반 명사·기술 용어는 안정적으로 정규화되지만, 불규칙 활용 동사나 복합 고유명사의 정밀 분석에는 한계가 있습니다.
2. **로컬 PC 임시 서버 의존:** 별도 상시 호스팅 서버 없이 로컬 PC에서 실행하는 구조이므로, 스마트폰 접속 시 동일 Wi-Fi 환경 및 Windows 방화벽 허용이 필요합니다.
3. **긴 문서의 의미적 중복(유의어) 미탐지:** 결정론적 표면어·어간 기반 계산이므로 `"자동화"`와 `"무인 처리"`처럼 단어 형태가 다른 의미적 중복은 Agent Skill 단계의 정성 진단으로 보완해야 합니다.

### 회고
- AI에게 모든 분석을 맡기기보다 **수치 계산은 결정론적 코드**, **구조 해석·수정 방향 제안은 표준 Agent Skill + MCP**로 역할을 분리함으로써, 결과의 일관성과 AI 활용의 타당성을 동시에 확보할 수 있었습니다.
- 1단계 화면 과밀 문제, `vite` 6/7 중복 충돌, 모바일 툴팁 `!important` 덮어쓰기 등 실제 개발 과정에서 마주친 문제를 브라우저 검증과 테스트로 빠르게 발견·교정하며 `PRD.md`와 `TODO.md`에 투명하게 기록한 경험이 프로젝트 완성도를 높이는 데 크게 기여했습니다.
