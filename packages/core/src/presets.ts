import type { PresetDefinition, PresetId, ThresholdConfig } from './types.js';

export const PRESET_DEFINITIONS: Record<PresetId, PresetDefinition> = {
  proposal: {
    id: 'proposal',
    label: '기획서',
    description: '섹션 간 분량 균형과 핵심 개념의 과도한 반복을 중점 점검합니다.',
    thresholds: {
      sectionSkewWarning: 1.55,
      sectionSkewCritical: 2.1,
      keywordRateWarning: 0.045,
      keywordRateCritical: 0.075,
      keywordClusterWarning: 0.72,
      keywordClusterCritical: 0.88,
      endingRunWarning: 3,
      endingRunCritical: 5,
      lengthCvWarning: 0.25
    }
  },
  speech: {
    id: 'speech',
    label: '발표 대본',
    description: '말하기 리듬(문장 길이·종결 어미 반복)과 구간 시간 편중을 민감하게 점검합니다.',
    thresholds: {
      sectionSkewWarning: 1.45,
      sectionSkewCritical: 1.95,
      keywordRateWarning: 0.04,
      keywordRateCritical: 0.07,
      keywordClusterWarning: 0.75,
      keywordClusterCritical: 0.9,
      endingRunWarning: 3,
      endingRunCritical: 4,
      lengthCvWarning: 0.28
    }
  },
  report: {
    id: 'report',
    label: '보고서',
    description: '근거/실험 구간 집중 편향과 특정 용어의 국소 쏠림을 중점 점검합니다.',
    thresholds: {
      sectionSkewWarning: 1.65,
      sectionSkewCritical: 2.25,
      keywordRateWarning: 0.05,
      keywordRateCritical: 0.08,
      keywordClusterWarning: 0.7,
      keywordClusterCritical: 0.86,
      endingRunWarning: 4,
      endingRunCritical: 6,
      lengthCvWarning: 0.23
    }
  }
};

export const PRESET_LIST: PresetDefinition[] = [
  PRESET_DEFINITIONS.proposal,
  PRESET_DEFINITIONS.speech,
  PRESET_DEFINITIONS.report
];

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function clampSensitivity(sensitivity: number | undefined): number {
  if (typeof sensitivity !== 'number' || Number.isNaN(sensitivity)) {
    return 50;
  }
  return Math.max(10, Math.min(90, Math.round(sensitivity)));
}

/**
 * 민감도(10~90, 기본 50)에 따라 프리셋 기본 임계치를 결정론적으로 스케일링합니다.
 * - 민감도가 높을수록(>50) 경고 임계치가 낮아져 더 미세한 기울기도 포착합니다.
 * - 민감도가 낮을수록(<50) 경고 임계치가 높아져 큰 기울기만 포착합니다.
 */
export function resolveThresholds(
  preset: PresetId = 'proposal',
  sensitivity = 50
): ThresholdConfig {
  const base = PRESET_DEFINITIONS[preset].thresholds;
  const clamped = clampSensitivity(sensitivity);

  // sensitivity 50 -> factor 1.00, 90 -> 0.76, 10 -> 1.24
  const ratioFactor = 1 + ((50 - clamped) * 0.006);
  // ending run adjustment: >=75 tighter (-1), <=25 looser (+1)
  const runDelta = clamped >= 75 ? -1 : clamped <= 25 ? 1 : 0;
  // CV warning: higher sensitivity catches slightly higher CV as monotonous
  const cvDelta = (clamped - 50) * 0.0015;

  const sectionSkewWarning = round3(
    Math.max(1.18, base.sectionSkewWarning * ratioFactor)
  );
  const sectionSkewCritical = round3(
    Math.max(sectionSkewWarning + 0.35, base.sectionSkewCritical * ratioFactor)
  );

  const keywordRateWarning = round3(
    Math.max(0.025, base.keywordRateWarning * ratioFactor)
  );
  const keywordRateCritical = round3(
    Math.max(keywordRateWarning + 0.02, base.keywordRateCritical * ratioFactor)
  );

  const keywordClusterWarning = round3(
    Math.min(0.92, Math.max(0.55, base.keywordClusterWarning * ratioFactor))
  );
  const keywordClusterCritical = round3(
    Math.min(
      0.98,
      Math.max(keywordClusterWarning + 0.08, base.keywordClusterCritical * ratioFactor)
    )
  );

  const endingRunWarning = Math.max(2, base.endingRunWarning + runDelta);
  const endingRunCritical = Math.max(
    endingRunWarning + 1,
    base.endingRunCritical + runDelta
  );

  const lengthCvWarning = round3(
    Math.min(0.4, Math.max(0.15, base.lengthCvWarning + cvDelta))
  );

  return {
    sectionSkewWarning,
    sectionSkewCritical,
    keywordRateWarning,
    keywordRateCritical,
    keywordClusterWarning,
    keywordClusterCritical,
    endingRunWarning,
    endingRunCritical,
    lengthCvWarning
  };
}
