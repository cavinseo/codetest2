// 우리가 내려 주는 Apps Script 로 만든 Google Forms 의 응답 시트를 그대로 내려받아 올렸을 때
// 업로드 라우트가 응답을 올바른 요구사항·점수로 저장하는지, 생성 → 응답 → 업로드 전 과정을 검증한다.
// 기존 테스트는 "[1-1] 빠른 주문" 같은 손으로 쓴 머리글만 썼다. 실제 머리글은 스크립트가 만든 질문 문장이다.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import * as XLSX from 'xlsx';
import { buildKanoGoogleFormScript } from '../lib/kano-google-form-script';
import { kanoSurveyAnswerLabels } from '../lib/kano-survey-document';

const findManyRequirement = vi.fn();
const tx = {
    kanoResponse: { deleteMany: vi.fn(), createMany: vi.fn(), findMany: vi.fn() },
    kanoSurveyInvitation: { deleteMany: vi.fn(), updateMany: vi.fn(), createMany: vi.fn(), findMany: vi.fn() },
};
vi.mock('../lib/prisma', () => ({
    prisma: {
        customerRequirement: { findMany: (...args: unknown[]) => findManyRequirement(...args) },
        $transaction: async (fn: (client: typeof tx) => unknown) => fn(tx),
    },
}));
vi.mock('../lib/authorization', () => ({
    requireProjectAccess: async () => ({ user: { userId: 'user_1', email: 'owner@example.test', name: null }, role: 'OWNER' }),
}));

const { POST } = await import('../app/api/projects/[id]/kano/upload-excel/route');

const REQUIREMENTS = [
    { id: 'r1', requirement: '빠른 주문', category: '사용성', kanoPositiveQ: null, kanoNegativeQ: null },
    // 직접 쓴 질문 문장에 쉼표가 있어 CSV 에서 따옴표로 감싸진다.
    { id: 'r2', requirement: '주문 확인', category: '신뢰성', kanoPositiveQ: '주문 내역을, 바로 확인할 수 있다면 어떻게 생각하십니까?', kanoNegativeQ: '주문 내역을 바로 확인할 수 없다면 어떻게 생각하십니까?' },
    // 질문 문장 안에 '부정'·'긍정' 글자가 들어 있어도 긍정·부정 열을 잘못 가르면 안 된다.
    { id: 'r3', requirement: '부정확한 주소 자동 교정', category: '편의성', kanoPositiveQ: null, kanoNegativeQ: null },
    { id: 'r4', requirement: '긍정 리뷰 먼저 보기', category: '탐색', kanoPositiveQ: null, kanoNegativeQ: null },
];

// 스크립트가 폼에 넣는 문항 제목을 그대로 꺼낸다 — 응답 시트 머리글이 곧 이 제목이다.
function generatedTitles(): string[] {
    const script = buildKanoGoogleFormScript(REQUIREMENTS, '테스트');
    const literal = script.match(/const questionTitles = (\[[\s\S]*?\]);/)![1];
    return JSON.parse(literal);
}

const LABELS = kanoSurveyAnswerLabels();
// 응답자별 [긍정, 부정] 점수 4쌍(요구사항 순서).
const ANSWERS: Record<string, Array<[number, number]>> = {
    'a@example.test': [[1, 5], [2, 4], [3, 3], [1, 3]],
    'b@example.test': [[4, 2], [1, 1], [2, 5], [5, 1]],
};

function sheetRows(): string[][] {
    const header = ['타임스탬프', '이메일 주소', ...generatedTitles()];
    const rows = Object.entries(ANSWERS).map(([email, pairs]) => [
        '2026. 12. 1 오후 3:10:00', email, ...pairs.flatMap(([positive, negative]) => [LABELS[positive - 1], LABELS[negative - 1]]),
    ]);
    return [header, ...rows];
}

function csvFile(): File {
    const quote = (value: string) => (/[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);
    const csv = sheetRows().map(row => row.map(quote).join(',')).join('\r\n');
    return new File(['﻿' + csv], '테스트 Kano 설문 (응답) - 설문지 응답 시트1.csv', { type: 'text/csv' });
}

function xlsxFile(): File {
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(sheetRows()), '설문지 응답 시트1');
    const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
    return new File([new Uint8Array(buffer)], '테스트 Kano 설문 (응답).xlsx');
}

function upload(file: File) {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('format', 'googleForms');
    formData.append('writePolicy', 'append');
    return POST(new NextRequest('http://localhost/api/projects/p1/kano/upload-excel', { method: 'POST', body: formData }),
        { params: Promise.resolve({ id: 'p1' }) });
}

beforeEach(() => {
    findManyRequirement.mockResolvedValue(REQUIREMENTS);
    tx.kanoResponse.findMany.mockResolvedValue([]);
    tx.kanoSurveyInvitation.findMany.mockImplementation(async ({ where }) =>
        where.email.in.map((email: string) => ({ id: `invitation_${email}`, email })));
});
afterEach(() => vi.clearAllMocks());

function expectedSaved() {
    return Object.entries(ANSWERS).flatMap(([email, pairs]) => pairs.map(([positiveAnswer, negativeAnswer], index) =>
        expect.objectContaining({ invitationId: `invitation_${email}`, requirementId: REQUIREMENTS[index].id, positiveAnswer, negativeAnswer })));
}

it.each([['CSV', csvFile], ['xlsx', xlsxFile]])('생성한 폼의 응답 시트(%s)를 올리면 응답자·요구사항·점수대로 저장한다', async (_name, file) => {
    const response = await upload(file());
    const body = await response.json();
    expect(body.error).toBeUndefined();
    expect(response.status).toBe(200);
    expect(body.message).toBe('2명 응답자의 8개 Kano 응답을 업로드했습니다.');
    const saved = tx.kanoResponse.createMany.mock.calls.flatMap(([arg]) => arg.data);
    expect(saved).toHaveLength(8);
    expect(saved).toEqual(expect.arrayContaining(expectedSaved()));
});
