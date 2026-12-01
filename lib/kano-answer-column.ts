// Kano 응답 시트의 열 머리글이 긍정 질문 칸인지 부정 질문 칸인지 가른다.
//
// 우리가 만드는 폼은 머리글 앞에 [1-1]/[1-2](Apps Script) 또는 [긍정]/[부정](API 생성) 표시를 단다.
// 예전에는 머리글 어디에든 '긍정'·'부정' 글자가 있으면 그쪽으로 분류해, 요구사항 문장에 그 글자가
// 들어 있으면("부정확한 주소 자동 교정") 긍정 질문 칸이 부정으로 잘못 분류됐다 — 긍정·부정 칸 수가
// 어긋나 업로드 전체가 거부됐다(2026-12-01). 그래서 대괄호 표시가 있으면 그것만 믿고, 표시가 없는
// 직접 만든 시트에서만 글자로 판단한다.
export type KanoAnswerColumnSide = 'positive' | 'negative';

const MARKER = /\[(?:\d+-([12])|(긍정|부정))\]/;

export function kanoAnswerColumnSide(header: string): KanoAnswerColumnSide | null {
    const marker = MARKER.exec(header);
    if (marker) return marker[1] === '1' || marker[2] === '긍정' ? 'positive' : 'negative';
    // functional 은 dysfunctional 의 부분문자열이라 부정 판정을 먼저 한다.
    if (/부정|negative|dysfunctional/i.test(header)) return 'negative';
    if (/긍정|positive|functional/i.test(header)) return 'positive';
    return null;
}
