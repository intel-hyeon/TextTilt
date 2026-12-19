# TextTilt Agent Skills 명세 (`SKILLS.md`)

> 이 문서는 `TextTilt`에 구상·포함된 **Agent Skill**의 목적, 표준 파일 위치, 입출력 JSON 스키마 및 MCP 서버와의 연동 구조를 채점자가 한눈에 파악할 수 있도록 정리한 개요 문서입니다.
>
> - **실제 에이전트 자동 탐색용 표준 Skill 파일:** `.agent/skills/texttilt-diagnose/SKILL.md` *(4단계 `4-3`에서 최종 스키마 및 실행 지침 확정)*

---

## 1. Skill 설계 철학

- **역할 분리:** 텍스트의 분량 편중, 키워드 반복률, 위치 쏠림, 문장 단조로움 수치 계산은 LLM이 아니라 **결정론적 분석 엔진(`packages/core`)**이 수행합니다.
- **Agent Skill의 역할:** 결정론적 엔진이 산출한 분석 JSON에서 **임계치를 초과한 구간만 선별**해, 원문을 무단 대필하지 않고도 **구조적 원인 진단 요약과 구체적인 표현/구성 개선 가이드**를 표준 JSON 형식으로 생성합니다.
- **로컬 100% 재현성:** 외부 LLM API 키가 없는 환경에서도 웹 앱은 규칙 기반 기본 진단을 즉시 표시하며, 에이전트(Antigravity 등)가 `texttilt-diagnose` Skill과 로컬 MCP 서버를 함께 호출해 저장한 심화 진단 리포트를 웹 앱 리포트 뷰어에서 그대로 열람할 수 있습니다.

---

## 2. 포함된 Skill 목록

| Skill 이름 | 표준 경로 | 상태 | 핵심 역할 |
| --- | --- | --- | --- |
| `texttilt-diagnose` | `.agent/skills/texttilt-diagnose/SKILL.md` | 1단계 설계 완료 / 4단계 구현 예정 | 결정론적 분석 JSON 입력 → 임계치 초과 구간 진단 요약 및 수정 가이드 JSON 생성 + MCP 리포트 저장 |

---

## 3. 구상된 입출력 스키마 요약 (4단계 `4-3`에서 확정·검증 예정)

### 입력 (MCP `analyze_document` 결과 JSON)
- `documentId`, `preset` (`proposal` | `speech` | `report`), `sensitivity`
- `summary`: 전체 기울기 점수(`tiltScore`), 총 글자/어절/문장/구간 수, 경고 건수
- `sections[]`: 구간별 분량 비중, 평균 대비 배수, 임계치 초과 여부
- `keywords[]`: 반복 빈도, 구간 분포, 집중도 편향 경고 여부
- `monotony`: 문장 길이 편차, 연속 패턴 반복 경고 구간

### 출력 (진단 리포트 JSON → MCP `save_diagnosis_report`로 저장)
- `reportId`, `analyzedAt`, `sourceDocument`
- `overallDiagnosis`: 문서 전체 구조 불균형 1~3줄 요약
- `findings[]`:
  - `sectionIndex` / `targetType` (`length_skew` | `keyword_repetition` | `keyword_cluster` | `sentence_monotony`)
  - `severity` (`warning` | `critical`)
  - `metricEvidence`: 결정론적 지표 수치 근거
  - `revisionGuide`: 원문의 핵심 의미를 유지하면서 기울기를 완화하는 구체적 수정 방향
- `preserveConstraint`: 원문 전체 대필 금지 확인 플래그 (`rewriteEntireDocument: false`)

---

## 4. 변경 이력

| 일시 | 단계 | 내용 |
| --- | --- | --- |
| 2026-12-19 | 1단계 (`1-6`) | `SKILLS.md` 초기 설계 및 `texttilt-diagnose` 입출력 스키마 초안 작성 |
