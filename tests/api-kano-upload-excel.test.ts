// Kano 엑셀 업로드 라우트의 기존 저장 계약을 고정하는 특성화 테스트다.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import * as XLSX from 'xlsx';
import { KANO_ORDER_SHEET, kanoRequirementSnapshotRows } from '../lib/kano-requirement-snapshot';

const findManyRequirement = vi.fn();
const tx = {
    kanoResponse: {
        deleteMany: vi.fn(),
        createMany: vi.fn(),
        findMany: vi.fn(),
    },
    kanoSurveyInvitation: {
        deleteMany: vi.fn(),
        updateMany: vi.fn(),
        createMany: vi.fn(),
        findMany: vi.fn(),
    },
};
const transaction = vi.fn(async (fn: (client: typeof tx) => unknown) => fn(tx));

vi.mock('../lib/prisma', () => ({
    prisma: {
        customerRequirement: { findMany: findManyRequirement },
        $transaction: transaction,
    },
}));

const requireProjectAccess = vi.fn();
vi.mock('../lib/authorization', () => ({
    requireProjectAccess: (...args: unknown[]) => requireProjectAccess(...(args as [])),
}));

const { POST } = await import('../app/api/projects/[id]/kano/upload-excel/route');

const PROJECT_ID = 'project_1';
const USER = { userId: 'user_1', email: 'owner@example.test', name: null };
const REQUIREMENTS = [
    { id: 'requirement_1', requirement: '빠른 주문', kanoPositiveQ: null, kanoNegativeQ: null },
    { id: 'requirement_2', requirement: '안전한 보관', kanoPositiveQ: null, kanoNegativeQ: null },
];
const params = { params: Promise.resolve({ id: PROJECT_ID }) };

function kanoTemplateFile(responseRows: unknown[][] = [], snapshot: { id: string }[] | null = REQUIREMENTS): File {
    const rows = [
        ['테스트 프로젝트 Kano 응답 업로드 양식'],
        ['각 응답자는 한 행에 입력하고, 답변 칸에는 1~5 점수를 입력하세요.'],
        ['email', 'Q1_positive', 'Q1_negative', 'Q2_positive', 'Q2_negative'],
        ...responseRows,
    ];
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), 'Kano응답업로드');
    if (snapshot) XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(kanoRequirementSnapshotRows(snapshot)), KANO_ORDER_SHEET);
    const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

    return new File([new Uint8Array(buffer)], 'kano-responses.xlsx', {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
}

function uploadRequest(
    writePolicy: 'append' | 'replace' = 'append',
    responseRows: unknown[][] = [['respondent@example.test', 1, 5, 2, 4]],
    replaceExistingRespondents = false,
    snapshot: { id: string }[] | null = REQUIREMENTS
): NextRequest {
    const formData = new FormData();
    formData.append('file', kanoTemplateFile(responseRows, snapshot));
    formData.append('format', 'template');
    formData.append('writePolicy', writePolicy);
    if (replaceExistingRespondents) formData.append('replaceExistingRespondents', 'true');
    return new NextRequest(`http://localhost/api/projects/${PROJECT_ID}/kano/upload-excel`, {
        method: 'POST',
        body: formData,
    });
}

function googleFormsCsvRequest(format = 'googleForms'): NextRequest {
    const csv = '\uFEFF타임스탬프,이메일 주소,[1-1] 빠른 주문,[1-2] 빠른 주문,[2-1] 안전한 보관,[2-2] 안전한 보관\n2026-10-02,respondent@example.test,마음에 든다,마음에 안든다,당연하다,하는수 없다';
    const formData = new FormData();
    formData.append('file', new File([csv], 'Google Forms responses.csv', { type: 'text/csv' }));
    formData.append('format', format);
    formData.append('writePolicy', 'append');
    return new NextRequest(`http://localhost/api/projects/${PROJECT_ID}/kano/upload-excel`, {
        method: 'POST',
        body: formData,
    });
}

// 초대 테이블을 흉내 낸다 — 업로드는 프로젝트 초대 전체를 읽어 대소문자 없이 짝짓고, 없는 사람만 만든다.
let invitations: { id: string; email: string }[] = [];
function seedInvitations(rows: { id: string; email: string }[]) { invitations = [...rows]; }

beforeEach(() => {
    invitations = [];
    requireProjectAccess.mockResolvedValue({ user: USER, role: 'OWNER' });
    findManyRequirement.mockResolvedValue(REQUIREMENTS);
    tx.kanoResponse.findMany.mockResolvedValue([]);
    tx.kanoSurveyInvitation.findMany.mockImplementation(async () => [...invitations]);
    tx.kanoSurveyInvitation.createMany.mockImplementation(async ({ data }: { data: { email: string }[] }) => {
        invitations.push(...data.map(row => ({ id: `invitation_${row.email}`, email: row.email })));
    });
});

afterEach(() => {
    vi.clearAllMocks();
});

describe('POST /api/projects/[id]/kano/upload-excel', () => {
    it('다운로드 이후 순서 변경과 항목 추가가 있어도 답을 원래 문항 ID에 저장한다', async () => {
        findManyRequirement.mockResolvedValue([
            REQUIREMENTS[1], REQUIREMENTS[0], { id: 'requirement_3', requirement: '추가한 요구사항' },
        ]);
        const response = await POST(uploadRequest(), params);
        expect(response.status).toBe(200);
        expect(tx.kanoResponse.createMany).toHaveBeenCalledWith({ data: [
            expect.objectContaining({ requirementId: 'requirement_1', positiveAnswer: 1, negativeAnswer: 5, kanoCategory: 'O' }),
            expect.objectContaining({ requirementId: 'requirement_2', positiveAnswer: 2, negativeAnswer: 4, kanoCategory: 'I' }),
        ] });
        expect(tx.kanoResponse.createMany.mock.calls[0][0].data).toHaveLength(2);
        expect(tx.kanoResponse.deleteMany).not.toHaveBeenCalled();
    });

    it('원래 질문 문구를 가진 Google Forms 응답도 현재 순번을 추측하지 않고 ID에 연결한다', async () => {
        findManyRequirement.mockResolvedValue([
            REQUIREMENTS[1], REQUIREMENTS[0], { id: 'requirement_3', requirement: '추가한 요구사항' },
        ]);
        const response = await POST(googleFormsCsvRequest(), params);
        expect(response.status).toBe(200);
        expect(tx.kanoResponse.createMany).toHaveBeenCalledWith({ data: [
            expect.objectContaining({ requirementId: 'requirement_1', positiveAnswer: 1, negativeAnswer: 5 }),
            expect.objectContaining({ requirementId: 'requirement_2', positiveAnswer: 2, negativeAnswer: 4 }),
        ] });
    });

    it('Google Forms CSV에서 긍정 문항 블록 뒤에 부정 블록이 와도 같은 번호의 질문쌍을 연결한다', async () => {
        findManyRequirement.mockResolvedValue([
            REQUIREMENTS[1], REQUIREMENTS[0], { id: 'requirement_3', requirement: '추가한 요구사항' },
        ]);
        const csv = '\uFEFF타임스탬프,이메일 주소,[1-1] 빠른 주문,[2-1] 안전한 보관,[1-2] 빠른 주문,[2-2] 안전한 보관\n'
            + '2026-10-02,respondent@example.test,마음에 든다,당연하다,마음에 안든다,하는수 없다';
        const formData = new FormData();
        formData.append('file', new File([csv], 'Google Forms positive block.csv', { type: 'text/csv' }));
        formData.append('format', 'googleForms');
        formData.append('writePolicy', 'append');
        const request = new NextRequest(`http://localhost/api/projects/${PROJECT_ID}/kano/upload-excel`, { method: 'POST', body: formData });
        const response = await POST(request, params);
        expect(response.status).toBe(200);
        expect(tx.kanoResponse.createMany).toHaveBeenCalledWith({ data: [
            expect.objectContaining({ requirementId: 'requirement_1', positiveAnswer: 1, negativeAnswer: 5, kanoCategory: 'O' }),
            expect.objectContaining({ requirementId: 'requirement_2', positiveAnswer: 2, negativeAnswer: 4, kanoCategory: 'I' }),
        ] });
        expect(tx.kanoResponse.createMany.mock.calls[0][0].data).toHaveLength(2);
        expect(tx.kanoResponse.deleteMany).not.toHaveBeenCalled();
    });

    it('문항 ID나 질문목록 없이 순번만 있는 파일은 저장 트랜잭션 전에 거부한다', async () => {
        const response = await POST(uploadRequest('replace', undefined, false, null), params);
        expect(response.status).toBe(400);
        expect(await response.json()).toMatchObject({ code: 'KANO_QUESTION_ORDER_UNKNOWN' });
        expect(transaction).not.toHaveBeenCalled();
        expect(tx.kanoResponse.deleteMany).not.toHaveBeenCalled();
        expect(tx.kanoSurveyInvitation.deleteMany).not.toHaveBeenCalled();
        expect(tx.kanoResponse.createMany).not.toHaveBeenCalled();
    });

    it('파일의 원래 문항 ID가 삭제되었으면 교체 정책도 기존 데이터를 쓰기 전에 거부한다', async () => {
        findManyRequirement.mockResolvedValue([REQUIREMENTS[1]]);
        const response = await POST(uploadRequest('replace'), params);
        expect(response.status).toBe(400);
        expect(await response.json()).toMatchObject({ code: 'KANO_QUESTION_ORDER_UNKNOWN' });
        expect(transaction).not.toHaveBeenCalled();
        expect(tx.kanoResponse.deleteMany).not.toHaveBeenCalled();
        expect(tx.kanoSurveyInvitation.deleteMany).not.toHaveBeenCalled();
        expect(tx.kanoResponse.createMany).not.toHaveBeenCalled();
    });

    it('Google Forms에서 내려받은 CSV 응답을 질문 순서대로 저장한다', async () => {
        const response = await POST(googleFormsCsvRequest(), params);

        expect(response.status).toBe(200);
        expect(tx.kanoResponse.createMany).toHaveBeenCalledWith({
            data: [
                expect.objectContaining({ requirementId: 'requirement_1', positiveAnswer: 1, negativeAnswer: 5 }),
                expect.objectContaining({ requirementId: 'requirement_2', positiveAnswer: 2, negativeAnswer: 4 }),
            ],
        });
    });

    it('직접 만든 Google Forms 의 "어쩔 수 없다"·"마음에 들지 않는다" 를 4·5점으로 저장한다', async () => {
        const csv = '﻿타임스탬프,이메일 주소,[1-1] 빠른 주문,[1-2] 빠른 주문,[2-1] 안전한 보관,[2-2] 안전한 보관\n'
            + '2026-10-02,respondent@example.test,마음에 든다,마음에 들지 않는다,아무렇지 않다,어쩔 수 없다';
        const formData = new FormData();
        formData.append('file', new File([csv], 'own form.csv', { type: 'text/csv' }));
        formData.append('format', 'googleForms');
        formData.append('writePolicy', 'append');
        const response = await POST(new NextRequest(`http://localhost/api/projects/${PROJECT_ID}/kano/upload-excel`, { method: 'POST', body: formData }), params);

        expect(response.status).toBe(200);
        expect(tx.kanoResponse.createMany).toHaveBeenCalledWith({ data: [
            expect.objectContaining({ requirementId: 'requirement_1', positiveAnswer: 1, negativeAnswer: 5, kanoCategory: 'O' }),
            expect.objectContaining({ requirementId: 'requirement_2', positiveAnswer: 3, negativeAnswer: 4, kanoCategory: 'I' }),
        ] });
    });

    it('읽을 수 없는 응답 문구가 있으면 일부만 저장하지 않고 그 문구를 알려 거부한다', async () => {
        // 예전에는 그 칸이 든 문항만 조용히 빠진 채 저장돼 불만족 계수가 전부 0 으로 나왔다.
        const csv = '﻿타임스탬프,이메일 주소,[1-1] 빠른 주문,[1-2] 빠른 주문,[2-1] 안전한 보관,[2-2] 안전한 보관\n'
            + '2026-10-02,respondent@example.test,마음에 든다,그저 그렇다,당연하다,하는수 없다';
        const formData = new FormData();
        formData.append('file', new File([csv], 'odd labels.csv', { type: 'text/csv' }));
        formData.append('format', 'googleForms');
        formData.append('writePolicy', 'replace');
        const response = await POST(new NextRequest(`http://localhost/api/projects/${PROJECT_ID}/kano/upload-excel`, { method: 'POST', body: formData }), params);
        const body = await response.json();

        expect(response.status).toBe(400);
        expect(body.code).toBe('KANO_ANSWER_UNREADABLE');
        expect(body.error).toContain('"그저 그렇다"');
        // 교체 정책이어도 기존 응답을 지우기 전에 멈춘다.
        expect(transaction).not.toHaveBeenCalled();
    });

    it('전용 Excel 양식 경로에서는 CSV를 받지 않는다', async () => {
        const response = await POST(googleFormsCsvRequest('template'), params);

        expect(response.status).toBe(400);
        expect(tx.kanoResponse.createMany).not.toHaveBeenCalled();
    });

    it('요구사항이 없으면 기존 400 오류를 반환한다', async () => {
        findManyRequirement.mockResolvedValue([]);

        const response = await POST(uploadRequest(), params);

        expect(response.status).toBe(400);
        await expect(response.json()).resolves.toEqual({
            error: '먼저 고객요구사항을 등록하세요.',
        });
        expect(transaction).not.toHaveBeenCalled();
    });

    it('파싱된 응답이 없으면 기존 400 오류를 반환한다', async () => {
        const response = await POST(uploadRequest('append', []), params);

        expect(response.status).toBe(400);
        await expect(response.json()).resolves.toEqual({
            error: 'Kano 응답을 찾지 못했습니다. 전용 업로드 양식 또는 Google Forms 응답 시트의 1~5 점수/응답 텍스트를 확인하세요.',
        });
        expect(transaction).not.toHaveBeenCalled();
    });

    it('replace 정책은 응답 전부와 응답이 끝난 초대만 차례로 삭제한다', async () => {
        const response = await POST(uploadRequest('replace'), params);

        expect(response.status).toBe(200);
        expect(tx.kanoResponse.deleteMany).toHaveBeenCalledWith({
            where: { projectId: PROJECT_ID },
        });
        // 아직 응답하지 않은 이메일 초대는 남겨 이미 보낸 설문 링크가 끊기지 않게 한다(감리 B2).
        expect(tx.kanoSurveyInvitation.deleteMany).toHaveBeenCalledWith({
            where: { projectId: PROJECT_ID, respondedAt: { not: null } },
        });
        expect(tx.kanoResponse.deleteMany.mock.invocationCallOrder[0]).toBeLessThan(
            tx.kanoSurveyInvitation.deleteMany.mock.invocationCallOrder[0]
        );
    });

    // 이메일 칸이 빈 응답자는 행 번호로 합성 ID 를 받는다. 그 ID 가 파일마다 겹치면
    // 다른 파일의 같은 행 번호 응답자가 같은 사람으로 취급된다(감리 B2).
    describe('이메일 없는 응답자의 합성 ID', () => {
        function requestFromFile(file: File, writePolicy: 'append' | 'replace' = 'append'): NextRequest {
            const formData = new FormData();
            formData.append('file', file);
            formData.append('format', 'template');
            formData.append('writePolicy', writePolicy);
            return new NextRequest(`http://localhost/api/projects/${PROJECT_ID}/kano/upload-excel`, {
                method: 'POST',
                body: formData,
            });
        }

        function savedRespondentEmails(): string[] {
            return tx.kanoResponse.createMany.mock.calls.flatMap(([args]) =>
                (args.data as { respondentEmail: string }[]).map((row) => row.respondentEmail)
            );
        }

        it('업로드 표식을 붙여 저장한다', async () => {
            const response = await POST(requestFromFile(kanoTemplateFile([['', 1, 5, 2, 4]])), params);

            expect(response.status).toBe(200);
            const [email] = new Set(savedRespondentEmails());
            expect(email).toMatch(/^excel-row-\d+-[0-9a-f]{12}@import\.local$/);
        });

        it('서로 다른 파일의 같은 행 번호 응답자는 다른 응답자로 저장한다', async () => {
            await POST(requestFromFile(kanoTemplateFile([['', 1, 5, 2, 4]])), params);
            const first = savedRespondentEmails();
            tx.kanoResponse.createMany.mockClear();

            await POST(requestFromFile(kanoTemplateFile([['', 3, 3, 3, 3]])), params);
            const second = savedRespondentEmails();

            expect(first[0]).not.toBe(second[0]);
            // 앞 파일 응답자와 겹치는지 묻는 조회도 새 ID 로 한다.
            expect(tx.kanoResponse.findMany.mock.calls[1][0].where.respondentEmail.in).toEqual([second[0]]);
        });

        it('실제 이메일은 바꾸지 않는다', async () => {
            const response = await POST(uploadRequest('append', [['real@example.test', 1, 5, 2, 4]]), params);

            expect(response.status).toBe(200);
            expect(new Set(savedRespondentEmails())).toEqual(new Set(['real@example.test']));
        });
    });

    it('append 정책은 기존 응답이 없을 때 초대를 보존하고 삭제 없이 저장한다', async () => {
        seedInvitations([{ id: 'invitation_first', email: 'first@example.test' }]);
        const response = await POST(uploadRequest('append', [
            ['first@example.test', 1, 5, 2, 4],
            ['second@example.test', 2, 5, 3, 4],
        ]), params);

        expect(response.status).toBe(200);
        expect(tx.kanoSurveyInvitation.deleteMany).not.toHaveBeenCalled();
        expect(tx.kanoResponse.findMany).toHaveBeenCalledWith({
            where: {
                projectId: PROJECT_ID,
                respondentEmail: {
                    in: ['first@example.test', 'second@example.test'],
                },
            },
            select: { respondentEmail: true },
        });
        // 이미 초대한 first 는 응답 완료로 바꾸고, 초대가 없던 second 만 새로 만든다.
        expect(tx.kanoSurveyInvitation.updateMany).toHaveBeenCalledExactlyOnceWith({
            where: { projectId: PROJECT_ID, id: { in: ['invitation_first'] } },
            data: { respondedAt: expect.any(Date), isUsed: true },
        });
        expect(tx.kanoSurveyInvitation.createMany).toHaveBeenCalledExactlyOnceWith({
            data: [expect.objectContaining({ email: 'second@example.test' })], skipDuplicates: true,
        });
        expect(tx.kanoSurveyInvitation.findMany).toHaveBeenCalledTimes(2);
        expect(tx.kanoResponse.deleteMany).not.toHaveBeenCalled();
    });

    it('append 정책은 같은 응답자의 기존 응답을 명시적 확인 없이 덮어쓰지 않는다', async () => {
        tx.kanoResponse.findMany.mockResolvedValue([{ respondentEmail: 'respondent@example.test' }]);

        const response = await POST(uploadRequest(), params);

        expect(response.status).toBe(409);
        await expect(response.json()).resolves.toEqual({
            error: '이미 저장된 응답이 있습니다. 같은 응답자의 데이터를 바꾸려면 응답 교체를 선택하세요.',
            code: 'KANO_RESPONSES_EXIST',
        });
        expect(tx.kanoResponse.deleteMany).not.toHaveBeenCalled();
        expect(tx.kanoResponse.createMany).not.toHaveBeenCalled();
    });

    it('같은 응답자 교체를 명시하면 해당 응답만 삭제하고 다시 저장한다', async () => {
        tx.kanoResponse.findMany.mockResolvedValue([{ respondentEmail: 'respondent@example.test' }]);

        const response = await POST(uploadRequest('append', undefined, true), params);

        expect(response.status).toBe(200);
        expect(tx.kanoResponse.deleteMany).toHaveBeenCalledWith({
            where: { projectId: PROJECT_ID, respondentEmail: { in: ['respondent@example.test'] } },
        });
        expect(tx.kanoResponse.createMany).toHaveBeenCalledTimes(1);
    });

    it('성공 응답에 기존 메시지와 집계 결과를 담는다', async () => {
        const response = await POST(uploadRequest('append'), params);

        expect(response.status).toBe(200);
        await expect(response.json()).resolves.toEqual({
            success: true,
            message: '1명 응답자의 2개 Kano 응답을 업로드했습니다.',
            respondentCount: 1,
            importedCount: 2,
            writePolicy: 'append',
            sheetName: 'Kano응답업로드',
        });
    });

    it('초대를 일괄 저장하고 요구사항 순서에 맞춰 Kano 분류 행을 생성한다', async () => {
        const response = await POST(uploadRequest('append'), params);

        expect(response.status).toBe(200);
        // 초대가 없던 응답자라 기존 초대를 고칠 것이 없다.
        expect(tx.kanoSurveyInvitation.updateMany).not.toHaveBeenCalled();
        expect(tx.kanoSurveyInvitation.createMany).toHaveBeenCalledWith({
            data: [expect.objectContaining({
                projectId: PROJECT_ID,
                email: 'respondent@example.test',
                invitedBy: USER.userId,
                isUsed: true,
            })],
            skipDuplicates: true,
        });
        expect(tx.kanoResponse.createMany).toHaveBeenCalledWith({
            data: [
                expect.objectContaining({
                    invitationId: 'invitation_respondent@example.test',
                    requirementId: 'requirement_1',
                    positiveAnswer: 1,
                    negativeAnswer: 5,
                    kanoCategory: 'O',
                }),
                expect.objectContaining({
                    invitationId: 'invitation_respondent@example.test',
                    requirementId: 'requirement_2',
                    positiveAnswer: 2,
                    negativeAnswer: 4,
                    kanoCategory: 'I',
                }),
            ],
        });
    });
});
