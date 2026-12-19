/**
 * TextTilt MCP + Agent Skill 연동 데모 스크립트
 * 실행: npm run demo:mcp
 *
 * 실제 MCP Client <-> TextTilt MCP Server(InMemoryTransport) 연결로
 * 1) list_local_documents -> 2) analyze_document -> 3) save_diagnosis_report
 * 흐름을 실행하고 data/reports/proposal-draft-skill-demo.json에 저장합니다.
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createTextTiltMcpServer } from './server.js';

async function main() {
  const mcpServer = createTextTiltMcpServer();
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  const client = new Client({
    name: 'texttilt-demo-client',
    version: '0.4.0'
  });

  await Promise.all([
    mcpServer.connect(serverTransport),
    client.connect(clientTransport)
  ]);

  const docsRes = await client.callTool({
    name: 'list_local_documents',
    arguments: {}
  });
  console.log('[1/3] list_local_documents:', (docsRes.content as { text: string }[])[0].text);

  const analyzeRes = await client.callTool({
    name: 'analyze_document',
    arguments: {
      documentId: 'proposal-draft.md',
      preset: 'proposal',
      sensitivity: 50
    }
  });
  const analyzedJson = JSON.parse(
    (analyzeRes.content as { text: string }[])[0].text
  ) as {
    analysis: {
      summary: { overallTiltScore: number; grade: string };
      lengthSkew: { maxAvgRatio: number };
    };
  };
  console.log(
    `[2/3] analyze_document: 전체 기울기 ${analyzedJson.analysis.summary.overallTiltScore}점 (${analyzedJson.analysis.summary.grade}), 최대 구간 편중 ${analyzedJson.analysis.lengthSkew.maxAvgRatio}배`
  );

  const saveRes = await client.callTool({
    name: 'save_diagnosis_report',
    arguments: {
      reportId: 'proposal-draft-skill-demo',
      title: '캠퍼스 일정 도우미 기획서 — Agent Skill 구조 진단',
      documentId: 'proposal-draft.md',
      preset: 'proposal',
      sensitivity: 50,
      overallDiagnosis:
        '전체 기울기 점수 65.8점(편중 경고)입니다. 구간 #2에 전체 분량의 69.6%(평균 대비 2.78배)가 몰려 있고 "일정"·"자동화" 키워드가 반복·집중되어 중반부 가독성이 떨어집니다.',
      findings: [
        {
          sectionIndex: 1,
          targetType: 'length_skew',
          metricLabel: '구간 분량 편중',
          severity: 'critical',
          metricEvidence:
            '구간 #2가 전체 문서의 69.6%(375자)로 평균 대비 2.78배 (심각 기준 2.10배 초과)',
          revisionGuide:
            '2번 섹션을 "2-1. 일정 추출 파이프라인", "2-2. 사용자 규칙·팀플 동기화", "2-3. 변경 감지·시험 기간 재배치" 3개 하위 문단으로 분할해 전후 섹션과 호흡 균형을 맞추세요.'
        },
        {
          sectionIndex: 1,
          keywordTerm: '일정',
          targetType: 'keyword_cluster',
          metricLabel: '반복 · 어휘 다양성',
          severity: 'critical',
          metricEvidence:
            '"일정" 16회 출현(10.2%), 이 중 88%가 구간 #2에 집중 쏠림',
          revisionGuide:
            '연속 문장에 반복되는 "일정 자동화 ~" 복합 명사를 문맥에 맞게 "마감 추출 엔진", "주간 타임라인", "알림 큐", "복습 블록" 등으로 구체화해 중복 수식을 줄이세요.'
        },
        {
          sectionIndex: 1,
          keywordTerm: '자동화',
          targetType: 'keyword_repetition',
          metricLabel: '반복 · 어휘 다양성',
          severity: 'critical',
          metricEvidence: '"자동화" 13회 출현(8.3%, 심각 기준 7.5% 초과)',
          revisionGuide:
            '모든 모듈명 앞의 "자동화" 수식어를 첫 도입부 정의 1회로 압축하고 이후 문장에서는 각 모듈의 고유 동작(추출·계산·동기화·감지)으로 표현을 분산하세요.'
        }
      ],
      preserveConstraintNote:
        '원문 전체 대필 금지 준수 — texttilt-diagnose Skill이 임계치 초과 구간 수정 가이드만 생성'
    }
  });
  console.log(
    '[3/3] save_diagnosis_report:',
    (saveRes.content as { text: string }[])[0].text
  );

  await client.close();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
