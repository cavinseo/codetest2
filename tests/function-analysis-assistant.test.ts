// 기능분석 작성 도우미가 개요를 새로 읽어 '개요로 바로 만들기'를 제공하고, 상세 설명이 없거나
// 개요를 못 읽으면 질문 모드로 안내하는지 검증한다.
// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import FunctionAnalysisAssistant from '../components/project/FunctionAnalysisAssistant';

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    // jsdom 에는 dialog 의 모달 열기·닫기가 없다.
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
});
afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
});

function overviewResponse(project: Record<string, unknown>) {
    return vi.fn(async () => new Response(JSON.stringify({ project })));
}
async function render(rows = [{ core: '기록한다', sub: '', detail: '', technology: '' }]) {
    await act(async () => root.render(createElement(FunctionAnalysisAssistant, {
        open: true, projectId: 'p1', project: { name: '프로젝트', description: '설명' }, existingRows: rows, onClose: () => {},
    })));
}
const button = (text: string) => [...container.querySelectorAll('button')].find(item => item.textContent?.includes(text))!;
async function click(text: string) { await act(async () => button(text).click()); }
const promptText = () => container.querySelector<HTMLTextAreaElement>('textarea[readonly]')?.value ?? '';

it('개요를 새로 읽어 바로 만들고, 고른 용도·판단 기능을 프롬프트에 반영한다', async () => {
    const fetchMock = overviewResponse({ name: '프로젝트', productName: 'PCOS 앱', description: '간단', detailedDescription: '○ 핵심 기능\n- 기록', targetCustomer: '20대', marketDefinition: '헬스케어' });
    vi.stubGlobal('fetch', fetchMock);
    await render();
    expect(fetchMock).toHaveBeenCalledWith('/api/projects/p1/overview');
    expect(button('개요로 바로 만들기').disabled).toBe(false);
    expect(container.textContent).toContain('추천 — 개요에 상세 설명이 있습니다.');

    await click('개요로 바로 만들기');
    expect(container.textContent).toContain('1단계. 개요 확인');
    expect(container.querySelector('[aria-label="넘길 개요 내용"]')?.textContent).toContain('○ 핵심 기능');
    expect(container.textContent).toContain('분석 관점: Customer/Task FAST(가정: 개요가 고객 문제 중심이므로)');
    await act(async () => container.querySelector<HTMLInputElement>('input[type="radio"][value="costDown"]')!.click());
    await act(async () => container.querySelector<HTMLInputElement>('input[type="radio"][value="yes"]')!.click());
    expect(container.textContent).toContain('분석 관점: Technical FAST');

    await click('프롬프트 만들기');
    expect(container.textContent).toContain('프롬프트 검토·복사');
    expect(container.textContent).toContain('개요 내용이 프롬프트에 그대로 들어갑니다.');
    expect(container.textContent).toContain('현재 WS-2 내용 1개 행이 포함되어 있습니다.');
    const prompt = promptText();
    expect(prompt).toContain('간편모드다');
    expect(prompt).toContain('Technical FAST');
    expect(prompt).toContain('FMEA 초안 표');
    expect(prompt).toContain('"analysisPurpose": "원가절감·기존 제품 개선"');
    expect(container.textContent).toContain(`프롬프트 길이 ${prompt.length.toLocaleString()}자`);

    await click('선택 수정');
    expect(container.textContent).toContain('1단계. 개요 확인');
    await click('이전');
    expect(container.textContent).toContain('만드는 방법 고르기');
});

it('상세 설명이 비어 있으면 개요 모드를 막고 질문 모드로 갈 수 있다', async () => {
    vi.stubGlobal('fetch', overviewResponse({ name: '프로젝트', detailedDescription: ' ' }));
    await render([]);
    expect(button('개요로 바로 만들기').disabled).toBe(true);
    expect(container.textContent).toContain('개요의 상세제품(서비스)설명이 비어 있습니다.');
    await click('질문에 답하며 만들기');
    expect(container.textContent).toContain('1단계. 제품·사용자');
    await click('이전');
    expect(container.textContent).toContain('만드는 방법 고르기');
});

it('개요를 읽지 못하면 그 사실을 알리고 개요 모드를 막는다', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 500 })));
    await render();
    expect(button('개요로 바로 만들기').disabled).toBe(true);
    expect(container.textContent).toContain('개요를 불러오지 못했습니다.');
});
