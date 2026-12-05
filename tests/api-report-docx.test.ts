// 결과보고서 .docx 직렬화 라우트가 권한을 확인하고, 모델을 그대로 넘겨 첨부로 내려주는지 검사한다.
// 직렬화 자체(블록별 렌더링)는 lib/final-report-docx.ts 쪽 tests/final-report-docx.test.ts 가 맡는다.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';
import { REPORT_MAX_BYTES } from '../lib/final-report-payload';

const renderFinalReportDocx = vi.fn();
vi.mock('../lib/final-report-docx', () => ({
    renderFinalReportDocx: (...args: unknown[]) => renderFinalReportDocx(...(args as [])),
}));

const requireProjectAccess = vi.fn();
const findProject = vi.fn();
const findReport = vi.fn();
vi.mock('../lib/authorization', () => ({
    requireProjectAccess: (...args: unknown[]) => requireProjectAccess(...(args as [])),
}));
vi.mock('../lib/prisma', () => ({ prisma: {
    project: { findUnique: (...args: unknown[]) => findProject(...(args as [])) },
    finalReport: { findUnique: (...args: unknown[]) => findReport(...(args as [])) },
} }));

const { GET, POST } = await import('../app/api/projects/[id]/report/docx/route');

const USER = { userId: 'user_1', role: 'MENTOR', name: '담당 멘토' };
const MODEL = { title: '결과보고서', fileName: '결과보고서_스마트팜.docx', blocks: [{ kind: 'paragraph', text: '본문' }] };

function call(body: unknown = MODEL, projectId = 'proj_1') {
    const request = new NextRequest(`http://localhost/api/projects/${projectId}/report/docx`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    });
    return POST(request, { params: Promise.resolve({ id: projectId }) });
}

function get(view?: string) {
    return GET(new NextRequest(`http://localhost/api/projects/proj_1/report/docx${view ? `?view=${view}` : ''}`),
        { params: Promise.resolve({ id: 'proj_1' }) });
}

beforeEach(() => {
    requireProjectAccess.mockResolvedValue({ user: USER, role: 'COACH' });
    findProject.mockResolvedValue({ companyName: '회사', owner: { profile: { companyName: '회사' },
        mentorAssignment: { mentorId: USER.userId, mentor: { name: USER.name } } } });
    findReport.mockResolvedValue({ published: MODEL, draft: null });
    renderFinalReportDocx.mockResolvedValue(new Blob(['PK\x03\x04dummy'], {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    }));
});

afterEach(() => {
    vi.clearAllMocks();
});

describe('POST /api/projects/[id]/report/docx', () => {
    it('.docx 첨부 파일로 내려준다', async () => {
        const res = await call();

        expect(res.status).toBe(200);
        expect(res.headers.get('Content-Type')).toBe(
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        );
        expect(res.headers.get('Content-Disposition')).toBe(
            `attachment; filename*=UTF-8''${encodeURIComponent('결과보고서_스마트팜.docx')}`
        );
        expect(res.headers.get('Cache-Control')).toBe('no-store');
        expect(renderFinalReportDocx).toHaveBeenCalledWith(MODEL);
    });

    it('권한이 없으면 접근 판정 결과를 그대로 돌려주고 문서를 만들지 않는다', async () => {
        requireProjectAccess.mockResolvedValue(NextResponse.json({ error: 'denied' }, { status: 403 }));

        const res = await call();

        expect(res.status).toBe(403);
        expect(renderFinalReportDocx).not.toHaveBeenCalled();
    });

    it('fileName 이 없으면 400 으로 막는다', async () => {
        const res = await call({ title: '결과보고서', blocks: [] });

        expect(res.status).toBe(400);
        expect(renderFinalReportDocx).not.toHaveBeenCalled();
    });

    it('blocks 가 배열이 아니면 400 으로 막는다', async () => {
        const res = await call({ ...MODEL, blocks: 'oops' });

        expect(res.status).toBe(400);
        expect(renderFinalReportDocx).not.toHaveBeenCalled();
    });

    it('블록 내부 형식이 잘못되면 직렬화하지 않는다', async () => {
        const res = await call({ ...MODEL, blocks: [{ kind: 'image', title: '사진', pngDataUrl: 'invalid', widthMm: 10, heightMm: 10, landscape: false }] });

        expect(res.status).toBe(400);
        expect(renderFinalReportDocx).not.toHaveBeenCalled();
    });

    it('용량 안에 들어도 표 셀 총합이 지나치게 많으면 직렬화하지 않는다', async () => {
        const headers = Array.from({ length: 100 }, () => '열');
        const row = Array.from({ length: 100 }, () => '');
        const table = { kind: 'dataTable', headers, rows: Array.from({ length: 100 }, () => row) };
        const res = await call({ ...MODEL, blocks: [table] });

        expect(res.status).toBe(400);
        expect(renderFinalReportDocx).not.toHaveBeenCalled();
    });

    it('요청 본문이 보고서 용량 제한을 넘으면 직렬화하지 않는다', async () => {
        const res = await call({ ...MODEL, blocks: [{ kind: 'paragraph', text: 'x'.repeat(REPORT_MAX_BYTES) }] });

        expect(res.status).toBe(413);
        expect(renderFinalReportDocx).not.toHaveBeenCalled();
    });

    it('Content-Length 가 제한을 넘으면 본문을 읽기 전에 거절한다', async () => {
        const request = new NextRequest('http://localhost/api/projects/proj_1/report/docx', {
            method: 'POST', headers: { 'Content-Length': String(REPORT_MAX_BYTES + 1) }, body: JSON.stringify(MODEL),
        });
        const res = await POST(request, { params: Promise.resolve({ id: 'proj_1' }) });

        expect(res.status).toBe(413);
        expect(renderFinalReportDocx).not.toHaveBeenCalled();
    });

    it('JSON 형식이 잘못되면 400 으로 응답한다', async () => {
        const request = new NextRequest('http://localhost/api/projects/proj_1/report/docx', { method: 'POST', body: '{bad json' });
        const res = await POST(request, { params: Promise.resolve({ id: 'proj_1' }) });

        expect(res.status).toBe(400);
        expect(renderFinalReportDocx).not.toHaveBeenCalled();
    });

    it('문서 생성이 실패하면 500 이고 원인을 응답에 담지 않는다', async () => {
        renderFinalReportDocx.mockRejectedValue(new Error('docx internal error at line 15115'));

        const res = await call();
        const body = await res.json();

        expect(res.status).toBe(500);
        expect(body.error).toBe('문서 생성에 실패했습니다.');
        expect(JSON.stringify(body)).not.toContain('line 15115');
    });
});

describe('GET /api/projects/[id]/report/docx', () => {
    it('완료본을 저장소에서 읽어 내려받으며 요청 본문을 사용하지 않는다', async () => {
        const res = await get();
        expect(res.status).toBe(200);
        expect(findReport).toHaveBeenCalledWith({ where: { projectId: 'proj_1' } });
        expect(renderFinalReportDocx).toHaveBeenCalledWith(MODEL);
    });

    it('저장된 초안과 완료본을 구분한다', async () => {
        const draft = { ...MODEL, blocks: [{ kind: 'paragraph', text: '초안' }] };
        findReport.mockResolvedValue({ published: MODEL, draft: { free: {
            productImageDataUrl: null, productImageWidthPx: null, productImageHeightPx: null,
            marketDefinition: '', targetCustomer: '', finalSpecExplanation: '', improvedProductName: '', improvedProductDescription: '',
        }, document: draft, previewNeedsRefresh: false } });
        const res = await get('draft');
        expect(res.status).toBe(200);
        expect(renderFinalReportDocx).toHaveBeenCalledWith(draft);
    });

    it('완료본이 없으면 404를 반환한다', async () => {
        findReport.mockResolvedValue(null);
        expect((await get('published')).status).toBe(404);
        expect(renderFinalReportDocx).not.toHaveBeenCalled();
    });

    it('저장된 초안 문서가 없으면 404를 반환한다', async () => {
        findReport.mockResolvedValue({ published: MODEL, draft: null });
        expect((await get('draft')).status).toBe(404);
        expect(renderFinalReportDocx).not.toHaveBeenCalled();
    });

    it('서버가 표지 작성일을 다운로드 당일로 갱신한다', async () => {
        const cover = { kind: 'cover', title: '결과보고서', projectName: '프로젝트', companyName: '회사',
            coachName: '담당 멘토', outputDate: '2020.01.01' };
        findReport.mockResolvedValue({ published: { ...MODEL, blocks: [cover] } });
        expect((await get()).status).toBe(200);
        expect(renderFinalReportDocx).toHaveBeenCalledWith({ ...MODEL, blocks: [{
            ...cover, outputDate: expect.stringMatching(/^\d{4}\.\d{2}\.\d{2}$/),
        }] });
    });

    it('멘티는 저장된 초안은 받지 못하지만 직접 만든 보고서는 멘토 완료 없이 Word 로 바꿀 수 있다', async () => {
        requireProjectAccess.mockResolvedValue({ user: { userId: 'owner', role: 'MENTEE' }, role: 'OWNER' });
        expect((await get('draft')).status).toBe(403);
        expect(findReport).not.toHaveBeenCalled();
        expect(renderFinalReportDocx).not.toHaveBeenCalled();
        const res = await call();
        expect(res.status).toBe(200);
        expect(renderFinalReportDocx).toHaveBeenCalledWith(MODEL);
        // 화면 문서 변환은 저장소의 보고서를 읽지 않는다.
        expect(findReport).not.toHaveBeenCalled();
    });

    it('멘티가 보낸 문서도 형식 검사를 거친다', async () => {
        requireProjectAccess.mockResolvedValue({ user: { userId: 'owner', role: 'MENTEE' }, role: 'OWNER' });
        expect((await call({ title: '결과보고서' })).status).toBe(400);
        expect(renderFinalReportDocx).not.toHaveBeenCalled();
    });

    it('관리자는 저장된 초안과 화면 문서를 모두 내려받을 수 있다', async () => {
        requireProjectAccess.mockResolvedValue({ user: { userId: 'admin', role: 'ADMIN' }, role: 'OWNER' });
        findReport.mockResolvedValue({ draft: { free: {
            productImageDataUrl: null, productImageWidthPx: null, productImageHeightPx: null,
            marketDefinition: '', targetCustomer: '', finalSpecExplanation: '', improvedProductName: '', improvedProductDescription: '',
        }, document: MODEL, previewNeedsRefresh: false } });
        expect((await get('draft')).status).toBe(200);
        expect((await call()).status).toBe(200);
    });
});
