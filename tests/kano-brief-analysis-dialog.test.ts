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
    expect(html).toContain('매력 요소로 1개만 고를 것');
    expect(html).toMatch(/data-mvp-tier="attractive"[\s\S]*>2<\/span><span[^>]*>자동 보관<\/span>/);
    expect(html).toContain('왜? ');
});

it('행이 없으면 버튼을 비활성화한다', () => {
    expect(renderToStaticMarkup(createElement(KanoBriefAnalysisDialog, { rows: [] }))).toMatch(/<button[^>]*disabled=""[^>]*>간략분석결과/);
});
