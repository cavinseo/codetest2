// Kano 응답 시트 머리글을 긍정·부정 칸으로 가르는 규칙을 검증한다.
import { expect, it } from 'vitest';
import { kanoAnswerColumnSide } from '../lib/kano-answer-column';

it.each([
    // 대괄호 표시가 있으면 질문 문장의 글자와 관계없이 표시를 따른다.
    ['[3-1] 부정확한 주소 자동 교정(이)라면 어떻게 생각하십니까?', 'positive'],
    ['[4-2] 긍정 리뷰 먼저 보기(이)가 아니라면 어떻게 생각하십니까?', 'negative'],
    ['[12-1] 질문', 'positive'],
    ['[12-2] 질문', 'negative'],
    ['👍 [긍정] [사용성] 부정확한 주소', 'positive'],
    ['👎 [부정] [사용성] 긍정 리뷰', 'negative'],
    // 표시가 없는 직접 만든 시트는 글자로 판단한다.
    ['Q1_positive', 'positive'],
    ['Q1_negative', 'negative'],
    ['1 긍정', 'positive'],
    ['부정1', 'negative'],
    ['Functional 1', 'positive'],
    ['Dysfunctional 1', 'negative'],
    ['NEGATIVE', 'negative'],
    // 표시처럼 생겼지만 규칙에 맞지 않는 대괄호는 표시로 보지 않는다.
    ['[1-3] 긍정', 'positive'],
    ['[a-2] 긍정', 'positive'],
    ['1-2] 긍정', 'positive'],
    ['[1-2 긍정', 'positive'],
    ['[중립] 부정', 'negative'],
    ['타임스탬프', null],
    ['이메일 주소', null],
] as const)('%s → %s', (header, side) => {
    expect(kanoAnswerColumnSide(header)).toBe(side);
});
