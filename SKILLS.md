# TextTilt Agent Skills 명세 (`SKILLS.md`)

> 이 문서는 `TextTilt`에 구상·구현된 **Agent Skill**의 목적, 표준 파일 위치, MCP 도구(대화형 MCP App 포함) 연동 흐름, 경량 입출력 JSON 스키마를 채점자가 한눈에 파악할 수 있도록 정리한 문서입니다.
>
> - **에이전트 자동 탐색용 표준 Skill 파일:** [.agent/skills/texttilt-diagnose/SKILL.md](./.agent/skills/texttilt-diagnose/SKILL.md)

---

## 1. Skill 설계 철학

- **역할 분리:** 텍스트의 구간 분량 편중, 키워드 반복률·구간 쏠림, 어휘 다양성(MATTR), 문장 단조로움 수치 계산은 LLM이 아니라 **결정론적 분석 엔진(`packages/core`)**이 수행합니다.
- **Agent Skill의 역할:** 결정론적 엔진이 산출한 분석 JSON에서 **임계치를 초과한 구간·단어·문장만 선별**해, 원문을 무단 대필하지 않고도(`rewriteEntireDocument: false`) **구조적 원인 진단 요약과 구체적인 표현/구성 개선 가이드**를 표준 JSON으로 생성합니다.
- **로컬 100% 재현성 & 경량 리포트 호환:** 외부 LLM API 키가 없는 환경에서도 웹 앱과 MCP App은 **기본 진단** 및 `texttilt-diagnose` 스키마 리포트 작성을 즉시 지원합니다. 에이전트가 `texttilt-diagnose` Skill과 로컬 MCP 서버(`packages/mcp`)로 저장한 경량 JSON 리포트 파일(`PortableDiagnosisReport`)은 웹 앱과 MCP App 상단의 **`분석 대상 텍스트 > 리포트 불러오기`**에서 그대로 열어 **`본문 진단`** 하이라이트 및 **`진단 리포트`** 화면과 함께 확인할 수 있습니다.

---

## 2. 포함된 Skill 목록

| Skill 이름 | 표준 경로 | 상태 | 핵심 역할 |
| --- | --- | --- | --- |
| `texttilt-diagnose` | [.agent/skills/texttilt-diagnose/SKILL.md](./.agent/skills/texttilt-diagnose/SKILL.md) | **구현 및 검증 완료** | MCP `analyze_document` JSON 입력 → 임계치 초과 구간 진단 요약 및 수정 가이드 생성 → MCP `save_diagnosis_report` 경량 JSON 저장 |

---

## 3. MCP 서버 연동 도구 매핑 (`packages/mcp`, 총 7개 도구)

| 단계 | MCP 도구 이름 | 설명 |
| --- | --- | --- |
| 0 | `open_texttilt_app` | **SEP-1865 대화형 MCP App UI(`ui://texttilt/analyzer.html`)** 실행 — Antigravity 사이드 팬/대화창/사이드바에서 텍스트를 붙여넣어 실시간 기울기 분석·본문 진단 하이라이트·경량 JSON 다운로드/불러오기 실행 |
| 1 | `list_local_documents` | `data/documents/`의 로컬 `.md`/`.txt` 문서 목록 조회 |
| 2 | `read_local_document` | 지정 문서 본문 및 메타데이터 읽기 |
| 3 | `analyze_document` | `@texttilt/core` 결정론적 엔진 실행 → 4대 기울기 지표 + 기본 진단 JSON 반환 |
| 4 | `save_diagnosis_report` | `texttilt-diagnose` Skill이 작성한 진단 요약·개선 가이드를 중복 `analysis` 없이 경량 JSON(`PortableDiagnosisReport`)으로 `data/reports/<reportId>.json`에 저장 (`rewriteEntireDocument: false` 강제) |
| 5 | `list_diagnosis_reports` | 저장된 리포트 목록 조회 (지표 요약은 결정론적 재계산) |
| 6 | `read_diagnosis_report` | 특정 리포트의 경량 JSON(`PortableDiagnosisReport`) 조회 |

---

## 4. 확정된 입출력 JSON 스키마

### 입력 (`analyze_document` 반환값)
- `documentId`: 원본 로컬 파일명 또는 `direct-input`
- `analysis`:
  - `preset` (`proposal` | `speech` | `report`), `sensitivity` (`10`~`90`), `thresholds`
  - `summary`: `overallTiltScore`, `grade`, `status`, `warningCount`, `criticalCount`
  - `lengthSkew`: `score`, `maxAvgRatio`, `sections[]`
  - `repetition`: `score`, `ttr`, `mattr`, `keywords[]` (`sectionCounts`, `maxSectionShare`, `repetitionStatus`, `clusterStatus`)
  - `monotony`: `score`, `lengthCv`, `lowVarianceWarning`, `endingRuns[]`, `flaggedSentenceIndices[]`
- `deterministicFindings[]`: 기본 진단 목록

### 출력 (`save_diagnosis_report` 저장 / `JSON 다운로드` 경량 포맷 `PortableDiagnosisReport`)
> 결정론적 분석 엔진으로 언제든 동일하게 재계산할 수 있는 `analysis` 덤프는 파일에 중복 저장하지 않고, 불러오기 시 `(sourceText, preset, sensitivity)`로 재계산합니다.

- `reportId`, `title`, `sourceDocumentId`, `sourceType` (`agent_skill` | `deterministic_snapshot`), `createdAt`
- `preset`, `sensitivity`, `sourceText`
- `overallDiagnosis`: 문서 전체 구조 불균형 1~3줄 요약
- `findings[]`:
  - `sectionIndex` (선택), `keywordTerm` (선택)
  - `targetType` (`length_skew` | `keyword_repetition` | `keyword_cluster` | `sentence_monotony`)
  - `metricLabel` (`구간 분량 편중` | `반복 · 어휘 다양성` | `문장 패턴 단조로움`)
  - `severity` (`warning` | `critical`)
  - `metricEvidence`: 결정론적 엔진 수치 근거
  - `revisionGuide`: 원문을 대필하지 않고 기울기를 완화하는 구체적 수정 방향
- `preserveConstraint`: `{ "rewriteEntireDocument": false, "note": "..." }`

---

## 5. 변경 이력

| 일시 | 단계 | 내용 |
| --- | --- | --- |
| 2026-12-19 | 1단계 (`1-6`) | `SKILLS.md` 초기 설계 및 `texttilt-diagnose` 입출력 스키마 초안 작성 |
| 2026-12-19 | 4단계 (`4-3`) | `.agent/skills/texttilt-diagnose/SKILL.md` 표준 파일 구현, MCP 도구 매핑 및 최종 JSON 스키마 확정 |
| 2026-12-20 | 6단계 (`6-24`, `6-37`, `6-43`) | SEP-1865 대화형 MCP App(`open_texttilt_app`) 도구 추가, 중복 `analysis`를 제거한 경량 출력 스키마(`PortableDiagnosisReport`) 및 최신 UI 명칭(`진단 리포트` / `리포트 불러오기`) 통일 |
