import { Fragment } from 'react';

const SECTION_REF_REGEX = /(구간\s*#?\s*\d+)/g;

/**
 * 문장 속 "구간 2"(또는 구형 "구간 #2") 표현에서 샵(#)을 제거하고
 * 볼드체(<strong className="section-ref-bold">)로 강조 렌더링합니다.
 */
export function SectionRefText({ text }: { text: string }) {
  const parts = text.split(SECTION_REF_REGEX);
  return (
    <>
      {parts.map((part, index) => {
        if (/^구간\s*#?\s*\d+$/.test(part)) {
          const cleaned = part.replace(/\s*#?\s*/, ' ');
          return (
            <strong key={index} className="section-ref-bold">
              {cleaned}
            </strong>
          );
        }
        return <Fragment key={index}>{part}</Fragment>;
      })}
    </>
  );
}
