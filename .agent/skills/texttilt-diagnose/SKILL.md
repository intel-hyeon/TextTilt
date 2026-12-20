---
name: texttilt-diagnose
description: Diagnoses structural text skew, keyword repetition/clustering, and sentence monotony from TextTilt deterministic analysis JSON via the TextTilt MCP server, and saves structured revision guides without rewriting the entire document.
---

# TextTilt Diagnose Skill (`texttilt-diagnose`)

이 스킬은 **TextTilt 결정론적 분석 엔진(`@texttilt/core`)**이 산출한 JSON 지표를 입력으로 받아, **임계치를 초과한 구간·키워드·문장만 선별해 구조적 진단 요약과 표현 개선 가이드**를 생성하고 **TextTilt MCP 서버**를 통해 리포트로 저장하는 표준 작업 지침입니다.

## 핵심 제약 조건 (반드시 준수)

1. **수치 계산은 결정론적 엔진에 위임한다:** LLM이 임의로 글자 수, 배수, 반복률, 점수를 추산하지 말고 반드시 `analyze_document` MCP 도구가 반환한 숫자를 그대로 근거로 사용한다.
2. **원문 전체 대필 금지 (`rewriteEntireDocument: false`):** 문서 전체를 새로 써 주지 않는다. 문제가 탐지된 구간·키워드·문장에 대해 **구조 분할, 표현 분산, 문장 리듬 변주 방향**만 제시한다.
3. **4대 지표 매핑 명시:** 모든 진단 항목(`findings[]`)은 다음 4개 지표 카테고리 중 해당하는 `targetType` 및 `metricLabel`을 명확히 연결한다.
   - `length_skew` → `구간 분량 편중`
   - `keyword_repetition` / `keyword_cluster` → `반복 · 어휘 다양성`
   - `sentence_monotony` → `문장 패턴 단조로움`

---

## 표준 실행 워크플로우

1. **문서 목록 확인 (선택):** 사용자가 특정 파일명을 지정하지 않았다면 `list_local_documents` 도구로 `data/documents/`의 문서를 조회한다.
2. **문서 읽기 및 결정론적 분석 실행:** `analyze_document` MCP 도구를 호출한다.
   - 파라미터: `{ documentId, preset: "proposal" | "speech" | "report", sensitivity: 50 }` (또는 직접 텍스트 전달 시 `text`)
3. **임계치 초과 항목 선별:** 반환된 JSON에서 아래 조건에 해당하는 항목만 진단 대상으로 추출한다.
   - `analysis.lengthSkew.sections[]` 중 `status !== "normal"`
   - `analysis.repetition.keywords[]` 중 `status !== "normal"`
   - `analysis.monotony.endingRuns[]` 전체 및 `analysis.monotony.lowVarianceWarning === true`
4. **구조 진단 및 표현 개선 가이드 작성:**
   - `overallDiagnosis`: 전체 기울기 점수(`overallTiltScore`), 등급(`grade`), 가장 시급한 구조 불균형 원인을 1~3문장으로 요약한다.
   - `findings[]`: 심각(`critical`) → 주의(`warning`) 순으로 정렬하고, 각 항목에 결정론적 수치 근거(`metricEvidence`)와 원문 의도를 보존하는 수정 가이드(`revisionGuide`)를 작성한다.
5. **리포트 저장:** `save_diagnosis_report` MCP 도구를 호출해 `data/reports/<reportId>.json`에 경량 JSON(`PortableDiagnosisReport`: 중복 `analysis` 제외)으로 저장한다. 저장된 JSON 파일은 TextTilt 웹 앱 또는 MCP App 상단 **`분석 대상 텍스트 > 리포트 불러오기`**에서 열어 **`본문 진단`** 하이라이트 및 **`진단 리포트`** 화면과 함께 확인할 수 있다.

---

## 입출력 JSON 스키마

### 입력 (`analyze_document` 반환 스키마 요약)
```json
{
  "documentId": "proposal-draft.md",
  "analysis": {
    "preset": "proposal",
    "sensitivity": 50,
    "summary": {
      "overallTiltScore": 65.8,
      "grade": "편중 경고",
      "status": "critical",
      "warningCount": 0,
      "criticalCount": 4
    },
    "lengthSkew": { "score": 100, "maxAvgRatio": 2.78, "sections": [] },
    "repetition": { "score": 64.5, "mattr": 0.771, "keywords": [] },
    "monotony": { "score": 12.9, "lengthCv": 0.278, "endingRuns": [] }
  },
  "deterministicFindings": []
}
```

### 출력 (`save_diagnosis_report` 호출 인자 스키마)
```json
{
  "reportId": "proposal-draft-skill-diagnosis",
  "title": "캠퍼스 일정 도우미 기획서 — Agent Skill 구조 진단",
  "documentId": "proposal-draft.md",
  "preset": "proposal",
  "sensitivity": 50,
  "overallDiagnosis": "전체 기울기 65.8점(편중 경고)입니다. 구간 2에 전체 분량의 69.6%(평균 대비 2.78배)가 몰려 있고 '일정'·'자동화' 표현이 집중 반복되어 중반부 가독성이 크게 저하됩니다.",
  "findings": [
    {
      "sectionIndex": 1,
      "targetType": "length_skew",
      "metricLabel": "구간 분량 편중",
      "severity": "critical",
      "metricEvidence": "구간 2가 전체의 69.6%(375자)로 평균 대비 2.78배(심각 기준 2.10배 초과)",
      "revisionGuide": "구간 2를 '2-1. 일정 추출 파이프라인', '2-2. 사용자 맞춤 규칙·팀플 동기화', '2-3. 변경 감지 및 시험 기간 재배치' 3개 하위 문단으로 분할하세요."
    },
    {
      "sectionIndex": 1,
      "keywordTerm": "일정",
      "targetType": "keyword_cluster",
      "metricLabel": "반복 · 어휘 다양성",
      "severity": "critical",
      "metricEvidence": "'일정' 16회 출현(10.2%), 이 중 88%가 구간 2에 집중",
      "revisionGuide": "반복되는 '일정 자동화 ~' 복합 명사를 문맥에 맞게 '추출 엔진', '타임라인 배치', '알림 큐', '복습 스케줄' 등으로 구체화해 중복 수식을 줄이세요."
    }
  ],
  "preserveConstraintNote": "원문 전체 대필 금지 준수 — 임계치 초과 구간 분할 및 어휘 분산 가이드만 제공"
}
```
