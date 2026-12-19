# TextTilt

> **‘전례 없는(Unprecedented)’ 한 문장 정의:** 문장을 AI가 대신 고쳐 써주거나 요약해 주는 기존 글쓰기 도구를 넘어, 글 안의 단어 반복·구간별 길이 편중·키워드 쏠림·문장 단조로움을 **LLM 추론 없는 결정론적 기울기(Tilt) 지표와 시각화**로 해부하고, **로컬 MCP + Agent Skill**로 구조 수정 방향을 진단하는 모바일 퍼스트 문서 구조 진단 앱

---

## 프로젝트 문서 (기획·진행·스킬)

- [PRD.md](./PRD.md) — 제품 요구 사항, 확정 설계 및 변경 이력
- [TODO.md](./TODO.md) — 단계별 구현 체크리스트 및 추가/변경/삭제 이력
- [SKILLS.md](./SKILLS.md) — Agent Skill(`texttilt-diagnose`) 설계 및 입출력 스키마 명세

---

## 로컬 실행 방법 (1단계 기준)

> 별도 클라우드 서버 없이 로컬 PC에서 임시 API 서버와 웹 앱을 함께 실행합니다. 동일 Wi-Fi에 연결된 모바일 기기에서도 바로 접속할 수 있습니다.

### 1. 의존성 설치
```bash
npm install
```

### 2. 원클릭 동시 실행 (로컬 API 서버 + 웹 앱)
```bash
npm run dev
```
- 데스크톱 접속: `http://localhost:5173`
- 로컬 API 서버 헬스체크: `http://localhost:4000/api/health`
- **모바일 접속:** `npm run dev` 실행 시 터미널 또는 웹 앱 상단의 **로컬 서버 연결됨** 배지를 클릭해 표시되는 `http://<PC-LAN-IP>:5173` 주소로 동일 Wi-Fi의 모바일 브라우저에서 접속합니다.

### 3. 개별 실행 명령
```bash
npm run dev:server   # 로컬 Node/Express API 서버 (포트 4000, 0.0.0.0 바인딩)
npm run dev:web      # React + Vite 모바일 퍼스트 웹 앱 (포트 5173, --host)
npm run build        # 전체 TypeScript 타입체크 및 프로덕션 빌드
```

---

## 현재 진행 상태
- 1단계 완료 후 2~5단계 기능 및 기말 프로젝트 최종 섹션(아키텍처, AI 활용 및 오류 보정 사례, 테스트 결과, 한계와 회고)이 순차적으로 반영됩니다.
