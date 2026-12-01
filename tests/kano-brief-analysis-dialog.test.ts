// '간략분석결과' 팝업이 캡처에서 빠지고, 집계 건수로 만든 결론·MVP 단계를 그리는지 검증한다.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import KanoBriefAnalysisDialog from '../components/project/KanoBriefAnalysisDialog';

const counts = (partial: Record<string, number>) => ({ A: 0, O: 0, M: 0, I: 0, R: 0, Q: 0, ...partial });

it('버튼과 팝업을 캡처 제외로 두고 분석 결과를 그린다', () => {
    const html = renderToStaticMarkup(createElement(KanoBriefAnalysisDialog, { rows: [
        { requirementId: 'r1', name: '전자서명', counts: counts({ M: 8, I: 2 }) },
        { requirementId: 'r2', name: '자동 보관', counts: counts({ A: 7, I: 3 }) },
    ] }));
    expect(html).toMatch(/<button[^>]*data-capture-exclude[^>]*>간략분석결과<\/button>/);
    expect(html).toMatch(/<dialog[^>]*data-capture-exclude/);
    expect(html).toContain('기능 2개 · 응답자 10명');
    expect(html).toContain('반드시 넣을 것 (MVP 포함)');
    // 기능은 단계 카드 안에 한 줄씩, 번호 배지와 함께 그린다.
    expect(html).toMatch(/data-mvp-tier="must"[\s\S]*>1<\/span><span[^>]*>전자서명<\/span>/);
    expect(html).toContain('매력 요소 후보 (우선순서)');
    expect(html).toContain('매력 후보 1개의 35%(최소 1개)인 1개를 만족 계수가 큰 순서로 제안합니다.');
    // 매력 후보는 순위 배지를 앞에 두고, 기능 아래에 제안 이유를 단다.
    expect(html).toMatch(/data-mvp-tier="attractive"[\s\S]*>1순위<\/span>/);
    expect(html).toMatch(/aria-label="2번 제안 이유"[\s\S]*Kano 최빈 분류도 매력적이라 두 분석이 일치합니다\./);
    expect(html).toMatch(/data-mvp-tier="attractive"[\s\S]*>2<\/span><span[^>]*>자동 보관<\/span>/);
    expect(html).toContain('왜? ');
});

it('행이 없으면 버튼을 비활성화한다', () => {
    expect(renderToStaticMarkup(createElement(KanoBriefAnalysisDialog, { rows: [] }))).toMatch(/<button[^>]*disabled=""[^>]*>간략분석결과/);
});

it('모순 응답 요약을 받으면 주의할 점에 적는다', () => {
    const html = renderToStaticMarkup(createElement(KanoBriefAnalysisDialog, {
        rows: [{ requirementId: 'r1', name: '전자서명', counts: counts({ M: 8, Q: 2 }) }],
        questionable: { respondentCount: 2, responseCount: 2, requirements: [{ requirementId: 'r1', count: 2 }] },
    }));
    expect(html).toMatch(/주의할 점[\s\S]*모순 응답자 2명\(모순 응답 2건\): 1번\(2건\)/);
});
