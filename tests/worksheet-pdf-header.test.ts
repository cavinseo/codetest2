// 개별 PDF 머리글이 개요의 작성자·아이템명으로 그려지고, 못 읽으면 머리글 없이 넘어가는지 검증한다.
// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { loadWorksheetPdfHeader, renderWorksheetPdfHeader } from '../lib/worksheet-pdf-header';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function fakeContext() {
    const calls: Array<{ font: string; text: string; x: number; y: number; fillStyle: string; baseline: string }> = [];
    const context = {
        font: '', fillStyle: '', textBaseline: '',
        measureText: vi.fn((text: string) => ({ width: text.length * 10.2 })),
        fillText: vi.fn((text: string, x: number, y: number) => {
            calls.push({ font: context.font, text, x, y, fillStyle: context.fillStyle, baseline: context.textBaseline });
        }),
    };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,AA');
    return { context, calls };
}

it('화면 글꼴로 3배 크기 글을 그려 그림으로 돌려준다', () => {
    document.body.style.fontFamily = 'Pretendard, sans-serif';
    const { context, calls } = fakeContext();
    const header = renderWorksheetPdfHeader('작성자: 홍길동');
    expect(context.measureText).toHaveBeenCalledWith('작성자: 홍길동');
    // 8글자 × 10.2 = 81.6 → 올림 82. 높이 12 × 1.4 × 3 = 50.4 → 51.
    expect(header).toEqual({ pngDataUrl: 'data:image/png;base64,AA', widthPx: 82, heightPx: 51, pixelRatio: 3 });
    expect(calls).toEqual([{ font: '36px Pretendard, sans-serif', text: '작성자: 홍길동', x: 0, y: 25.5, fillStyle: '#374151', baseline: 'middle' }]);
});

it('빈 글이어도 캔버스 폭은 1px 이상이다', () => {
    fakeContext();
    expect(renderWorksheetPdfHeader('')?.widthPx).toBe(1);
});

it('글꼴을 알 수 없으면 sans-serif 로 그린다', () => {
    document.body.style.fontFamily = '';
    const { calls } = fakeContext();
    renderWorksheetPdfHeader('가');
    expect(calls[0].font).toBe('36px sans-serif');
});

it('캔버스를 쓸 수 없으면 머리글을 두지 않는다', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    expect(renderWorksheetPdfHeader('가')).toBeNull();
});

it('개요에서 작성자와 아이템명을 읽어 머리글을 만든다', async () => {
    const { calls } = fakeContext();
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ project: { name: '회복 관리', ownerName: '홍길동' } })));
    vi.stubGlobal('fetch', fetchMock);
    const header = await loadWorksheetPdfHeader('p1');
    expect(fetchMock).toHaveBeenCalledWith('/api/projects/p1/overview');
    expect(header?.pixelRatio).toBe(3);
    expect(calls[0].text).toBe('작성자: 홍길동  |  아이템: 회복 관리');
});

it.each([
    ['응답 실패', async () => new Response('{}', { status: 403 })],
    ['네트워크 오류', async () => { throw new Error('끊김'); }],
    ['값 없음', async () => new Response(JSON.stringify({}))],
])('%s 이면 머리글 없이 진행한다', async (_label, impl) => {
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext');
    vi.stubGlobal('fetch', vi.fn(impl));
    expect(await loadWorksheetPdfHeader('p1')).toBeNull();
    expect(getContext).not.toHaveBeenCalled();
});
