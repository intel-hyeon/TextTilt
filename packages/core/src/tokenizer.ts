export interface RawSection {
  index: number;
  label: string;
  text: string;
  startOffset: number;
  endOffset: number;
}

export interface RawSentence {
  sectionIndex: number;
  text: string;
  startOffset: number;
  endOffset: number;
  endingPattern: string;
}

export interface ExtractedToken {
  normalized: string;
  surface: string;
  sectionIndex: number;
}

const KOREAN_STOPWORDS = new Set([
  '그리고',
  '하지만',
  '그러나',
  '또한',
  '특히',
  '따라서',
  '그래서',
  '만약',
  '이렇게',
  '통해',
  '위해',
  '대한',
  '관한',
  '따른',
  '있는',
  '없는',
  '하는',
  '되는',
  '있다',
  '없다',
  '한다',
  '된다',
  '했다',
  '하였다',
  '입니다',
  '합니다',
  '습니다',
  '것을',
  '것이',
  '것은',
  '수가',
  '수를',
  '수는',
  '경우',
  '부분',
  '때문',
  '가장',
  '매우',
  '다시',
  '바로',
  '모두',
  '각각',
  '여러',
  '기존',
  '현재',
  '이번',
  '오늘',
  '이제',
  '이상',
  '저희',
  '우리',
  '본',
  '및',
  '등',
  '수',
  '것',
  '더',
  '안',
  '잘',
  '꼭',
  '좀',
  '다만',
  '함께'
]);

const ENGLISH_STOPWORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'that',
  'this',
  'from',
  'have',
  'has',
  'are',
  'was',
  'were',
  'been',
  'will',
  'can',
  'not',
  'but',
  'you',
  'your',
  'our',
  'their',
  'into',
  'about',
  'also',
  'than',
  'then',
  'when',
  'where',
  'which',
  'what',
  'more',
  'some',
  'such',
  'only',
  'very',
  'just'
]);

// 긴 접미사/조사부터 우선 제거 (결정론적 어간 근사)
const KOREAN_SUFFIXES = [
  '에서부터',
  '으로부터',
  '으로써',
  '으로서',
  '에서는',
  '에서도',
  '에게서',
  '까지는',
  '부터는',
  '처럼은',
  '되었다',
  '하였다',
  '합니다',
  '습니다',
  '입니다',
  '에서는',
  '으로',
  '에서',
  '에게',
  '한테',
  '까지',
  '부터',
  '처럼',
  '보다',
  '마다',
  '조차',
  '마저',
  '에는',
  '에도',
  '이나',
  '이며',
  '이고',
  '이다',
  '한다',
  '된다',
  '했다',
  '은',
  '는',
  '이',
  '가',
  '을',
  '를',
  '에',
  '의',
  '와',
  '과',
  '로',
  '도',
  '만',
  '며',
  '고'
];

const HANGUL_REGEX = /^[가-힣]+$/;

export function normalizeNewlines(text: string): string {
  return text.replace(/\r\n/g, '\n');
}

function buildSectionLabel(sectionText: string, index: number): string {
  const firstLine = sectionText.split('\n')[0]?.trim() ?? '';
  const cleaned = firstLine.replace(/^#+\s*/, '').trim();

  // 첫 줄이 짧은 제목 형태(2~28자)이거나 숫자로 시작하는 헤딩이면 섹션 라벨로 활용
  if (
    sectionText.includes('\n') &&
    cleaned.length >= 2 &&
    cleaned.length <= 28
  ) {
    return `구간 ${index + 1} · ${cleaned}`;
  }
  const preview = cleaned.slice(0, 16);
  return preview.length < cleaned.length
    ? `구간 ${index + 1} · ${preview}…`
    : `구간 ${index + 1} · ${preview || '빈 구간'}`;
}

/**
 * 빈 줄(\n\n) 기준으로 결정론적 문단/구간 분할 및 원문 오프셋 보존
 */
export function splitSections(text: string): RawSection[] {
  const normalized = normalizeNewlines(text);
  const sections: RawSection[] = [];
  const regex = /\S[\s\S]*?(?=\n\s*\n|$)/g;

  let match: RegExpExecArray | null;
  while ((match = regex.exec(normalized)) !== null) {
    const raw = match[0];
    const trimmed = raw.trim();
    if (!trimmed) continue;

    const leadingSpaces = raw.length - raw.trimStart().length;
    const startOffset = match.index + leadingSpaces;
    const endOffset = startOffset + trimmed.length;
    const index = sections.length;

    sections.push({
      index,
      label: buildSectionLabel(trimmed, index),
      text: trimmed,
      startOffset,
      endOffset
    });
  }

  return sections;
}

/**
 * 한국어·영문 문장 종결 패턴 추출 (문장 단조로움 탐지용)
 */
export function extractEndingPattern(sentenceText: string): string {
  const cleaned = sentenceText
    .trim()
    .replace(/["'”’)\]}.,!?…~]+$/g, '')
    .trim();

  if (!cleaned) return '';

  const words = cleaned.split(/\s+/);
  const lastWord = words[words.length - 1] ?? '';

  // 대표 한국어 종결어미 패턴 정규화
  const koreanEndings = [
    '겠습니다',
    '었습니다',
    '았습니다',
    '했습니다',
    '였습니다',
    '하였습니다',
    '되었습니다',
    '있습니다',
    '없습니다',
    '합니다',
    '됩니다',
    '입니다',
    '습니다',
    'ㅂ니다',
    '했어요',
    '이에요',
    '예요',
    '해요',
    '네요',
    '지요',
    '군요',
    '하였다',
    '되었다',
    '했다',
    '된다',
    '한다',
    '있다',
    '없다',
    '이다',
    '니다',
    '다'
  ];

  if (/[가-힣]$/.test(lastWord)) {
    for (const ending of koreanEndings) {
      if (lastWord.endsWith(ending) && lastWord.length >= ending.length) {
        return `~${ending}`;
      }
    }
    const tail = lastWord.slice(-2);
    return `~${tail}`;
  }

  // 영문 문장의 경우 마지막 단어 형태 반환
  return lastWord.toLowerCase();
}

/**
 * 숫자 번호(1. 제목), 소수(3.14), 버전(v7.3.8), 약어(Node.js)를 깨지 않고
 * 한국어·영문 혼합 텍스트를 결정론적으로 문장 분리합니다.
 */
export function splitSentences(section: RawSection): RawSentence[] {
  const sentences: RawSentence[] = [];
  const lines = section.text.split('\n');
  let cursor = section.startOffset;

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const line = lines[lineIdx];
    const trimmedLine = line.trim();

    if (trimmedLine.length > 0) {
      // 제목 줄(예: "1. 프로젝트 배경", "# 서론")은 단독 짧은 헤딩일 경우 문장 리듬 왜곡을 막기 위해
      // 종결 부호가 없고 길이가 짧고 다음 줄이 있는 경우 문장 목록에서 제외
      const isHeadingLine =
        lineIdx === 0 &&
        lines.length > 1 &&
        trimmedLine.length <= 32 &&
        !/[.!?…]$/.test(trimmedLine);

      if (!isHeadingLine) {
        const lineStartInSection = cursor + (line.length - line.trimStart().length);
        let segStart = 0;

        for (let i = 0; i < trimmedLine.length; i++) {
          const ch = trimmedLine[i];
          const isTerminator = ch === '.' || ch === '!' || ch === '?' || ch === '…';
          if (!isTerminator) continue;

          const prev = trimmedLine[i - 1] ?? '';
          const next = trimmedLine[i + 1] ?? '';

          // 소수점/버전/목록번호/도메인(Node.js, 3.14, 1. 제목) 보호
          if (ch === '.') {
            const isDecimalOrVersion = /\d/.test(prev) && /\d/.test(next);
            const isDomainOrCode = /[A-Za-z0-9]/.test(prev) && /[A-Za-z]/.test(next);
            const isNumberedListPrefix =
              /^\d+$/.test(trimmedLine.slice(segStart, i).trim()) &&
              /\s/.test(next);

            if (isDecimalOrVersion || isDomainOrCode || isNumberedListPrefix) {
              continue;
            }
          }

          // 연속 문장부호(... ?!) 끝까지 포함
          while (
            i + 1 < trimmedLine.length &&
            /[.!?…"”'’)\]]/.test(trimmedLine[i + 1])
          ) {
            i++;
          }

          const rawPiece = trimmedLine.slice(segStart, i + 1);
          const piece = rawPiece.trim();
          if (piece.length > 0) {
            const offsetAdj = rawPiece.length - rawPiece.trimStart().length;
            const startOffset = lineStartInSection + segStart + offsetAdj;
            sentences.push({
              sectionIndex: section.index,
              text: piece,
              startOffset,
              endOffset: startOffset + piece.length,
              endingPattern: extractEndingPattern(piece)
            });
          }
          segStart = i + 1;
        }

        // 종결 부호 없이 끝난 잔여 문장 처리
        const tailRaw = trimmedLine.slice(segStart);
        const tail = tailRaw.trim();
        if (tail.length > 0) {
          const offsetAdj = tailRaw.length - tailRaw.trimStart().length;
          const startOffset = lineStartInSection + segStart + offsetAdj;
          sentences.push({
            sectionIndex: section.index,
            text: tail,
            startOffset,
            endOffset: startOffset + tail.length,
            endingPattern: extractEndingPattern(tail)
          });
        }
      }
    }

    cursor += line.length + 1; // +1 for '\n'
  }

  return sentences;
}

export function normalizeKoreanToken(token: string): string {
  if (!HANGUL_REGEX.test(token)) {
    return token.toLowerCase();
  }

  let stem = token;
  // 최대 2회 접미사 정리 (예: "측정되었다" -> "측정", "자동화가" -> "자동화")
  for (let step = 0; step < 2; step++) {
    let stripped = false;
    for (const suffix of KOREAN_SUFFIXES) {
      if (stem.endsWith(suffix) && stem.length - suffix.length >= 2) {
        stem = stem.slice(0, stem.length - suffix.length);
        stripped = true;
        break;
      }
    }
    if (!stripped) break;
  }

  return stem;
}

/**
 * 한/영/숫자 혼합 텍스트에서 분석용 핵심 내용어 토큰을 결정론적으로 추출합니다.
 */
export function extractContentTokens(
  text: string,
  sectionIndex: number
): ExtractedToken[] {
  const matches = text.match(/[\p{L}\p{N}]+(?:[.-][\p{L}\p{N}]+)*/gu) ?? [];
  const tokens: ExtractedToken[] = [];

  for (const surface of matches) {
    // 순수 숫자 토큰 제외 (1, 20, 100 등)
    if (/^\d+(?:\.\d+)*$/.test(surface)) continue;

    const normalized = normalizeKoreanToken(surface);

    // 1글자 노이즈 및 불용어 제외
    if (normalized.length < 2) continue;
    if (KOREAN_STOPWORDS.has(normalized) || ENGLISH_STOPWORDS.has(normalized)) {
      continue;
    }

    tokens.push({
      normalized,
      surface,
      sectionIndex
    });
  }

  return tokens;
}
