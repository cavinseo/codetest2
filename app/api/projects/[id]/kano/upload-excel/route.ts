import { readKanoExcelQuestionLinks, KanoQuestionOrderError, type KanoExcelQuestionLinks } from '@/lib/kano-requirement-snapshot';
import { NextRequest, NextResponse } from 'next/server';
import * as XLSX from 'xlsx';
import { prisma } from '@/lib/prisma';
import { requireProjectAccess } from '@/lib/authorization';
import { checkExcelArchiveSafety, checkWorkbookSheetRanges, guardUploadedExcel } from '@/lib/upload-guard';
import type { KanoAnswer } from '@/lib/kano-algorithm';
// 응답 문구 해석은 lib 한 곳에만 둔다. 예전에는 이 파일에 내용이 다른 사본이 있어,
// 같은 엑셀이 어느 경로로 읽히느냐에 따라 점수가 달라졌다(감리 B6·D6).
import {
    findUnreadableKanoAnswerTexts,
    normalizeKanoUploadAnswer,
    parseGoogleFormsResponseSheet,
    parseKanoTemplateResponseSheet,
    parseWorksheetMatrixSheet,
    separateAnonymousRespondents,
    newAnonymousBatchId,
    type ParsedKanoUploadAnswer,
} from '@/lib/kano-upload-parser';
import {
    KanoUploadConflictError,
    parseWritePolicy,
    persistKanoUploadAnswers,
} from '@/lib/kano-response-store';
import { createLogger } from '@/lib/logger';

const log = createLogger('api/kano/upload-excel');

function selectedAnswerFromRow(row: unknown[], startCol: number): KanoAnswer | null {
    for (let offset = 0; offset < 5; offset++) {
        const value = row[startCol + offset];
        if (value === 1 || value === '1' || value === true || String(value ?? '').trim() === '○' || String(value ?? '').trim().toLowerCase() === 'x') {
            return (offset + 1) as KanoAnswer;
        }
    }
    return null;
}

function parseTabularResponses(sheet: XLSX.WorkSheet, requirementCount: number): ParsedKanoUploadAnswer[] {
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
    const parsed: ParsedKanoUploadAnswer[] = [];

    rows.forEach((row, rowIndex) => {
        const entries = Object.entries(row);
        const respondentEmail = String(
            row.email ?? row.Email ?? row['이메일'] ?? row['응답자'] ?? row['respondent'] ?? `excel-row-${rowIndex + 1}@import.local`
        ).trim();

        for (let reqIndex = 0; reqIndex < requirementCount; reqIndex++) {
            const positiveCandidates = [
                row[`Q${reqIndex + 1}_positive`],
                row[`q${reqIndex + 1}_positive`],
                row[`${reqIndex + 1}_positive`],
                row[`${reqIndex + 1} 긍정`],
                row[`긍정${reqIndex + 1}`],
            ];
            const negativeCandidates = [
                row[`Q${reqIndex + 1}_negative`],
                row[`q${reqIndex + 1}_negative`],
                row[`${reqIndex + 1}_negative`],
                row[`${reqIndex + 1} 부정`],
                row[`부정${reqIndex + 1}`],
            ];

            const loosePositive = entries.find(([key]) => key.includes(`${reqIndex + 1}`) && /positive|긍정/i.test(key))?.[1];
            const looseNegative = entries.find(([key]) => key.includes(`${reqIndex + 1}`) && /negative|부정/i.test(key))?.[1];
            const positiveAnswer = [...positiveCandidates, loosePositive].map(normalizeKanoUploadAnswer).find(Boolean);
            const negativeAnswer = [...negativeCandidates, looseNegative].map(normalizeKanoUploadAnswer).find(Boolean);

            if (positiveAnswer && negativeAnswer) {
                parsed.push({
                    respondentEmail,
                    requirementIndex: reqIndex,
                    positiveAnswer,
                    negativeAnswer,
                });
            }
        }
    });

    return parsed;
}

function pickKanoUploadSheet(workbook: XLSX.WorkBook, format: string): string | undefined {
    if (format === 'googleForms') {
        return workbook.SheetNames.find((name) => /form responses|responses|응답/i.test(name)) ?? workbook.SheetNames[0];
    }
    return workbook.SheetNames.find((name) => name.includes('KANO') || name.includes('Kano') || name.includes('질문지')) ?? workbook.SheetNames[0];
}

function parseByUploadFormat(
    sheet: XLSX.WorkSheet,
    requirementCount: number,
    format: string
): { answers: ParsedKanoUploadAnswer[]; isMatrix: boolean } {
    const parsers = format === 'googleForms'
        ? [parseGoogleFormsResponseSheet, parseKanoTemplateResponseSheet, parseTabularResponses, parseWorksheetMatrixSheet]
        : [parseKanoTemplateResponseSheet, parseWorksheetMatrixSheet, parseTabularResponses, parseGoogleFormsResponseSheet];

    for (const parser of parsers) {
        const answers = parser(sheet, requirementCount);
        if (answers.length > 0) return { answers, isMatrix: parser === parseWorksheetMatrixSheet };
    }
    return { answers: [], isMatrix: false };
}

// 건너뛴 문항을 알리지 않으면 응답 일부가 조용히 빠진 줄 모른다. 문장은 사용자가 만든 질문이라 짧게 자른다.
function skippedQuestionNotice(skipped: KanoExcelQuestionLinks['skipped']): string {
    if (!skipped.length) return '';
    const shown = skipped.map(({ number, question }) => `${number}번 "${question.length > 30 ? `${question.slice(0, 30)}…` : question}"`).join(', ');
    return ` 현재 고객요구사항에 없는 문항 ${skipped.length}개는 저장하지 않았습니다: ${shown}. 이 문항의 응답이 필요하면 같은 문장으로 요구사항을 다시 추가한 뒤 업로드하세요.`;
}

// 사용자에게 돌려줄 문구는 사용자가 올린 파일의 칸 값이다. 몇 개만, 짧게 보여 준다.
function unreadableAnswerMessage(texts: string[]): string {
    const shown = texts.slice(0, 5).map(text => `"${text.length > 30 ? `${text.slice(0, 30)}…` : text}"`).join(', ');
    const more = texts.length > 5 ? ` 외 ${texts.length - 5}개` : '';
    return `점수로 읽을 수 없는 응답 문구가 있습니다: ${shown}${more}. `
        + '이대로 저장하면 그 칸이 든 문항이 빠져 분석이 틀어지므로 업로드하지 않았습니다. '
        + '1~5 숫자나 "마음에 든다·당연하다·아무런느낌이 없다·하는수 없다·마음에 안든다"로 바꿔 다시 올려 주세요.';
}

export async function POST(request: NextRequest, props: { params: Promise<{ id: string }> }) {
    const { id: projectId } = await props.params;
    const accessResult = await requireProjectAccess(request, projectId, { write: true });
    if (accessResult instanceof NextResponse) return accessResult;

    try {
        const formData = await request.formData();
        const file = formData.get('file');
        const uploadFormat = String(formData.get('format') ?? 'template');
        const writePolicy = parseWritePolicy(formData.get('writePolicy'));
        const replaceExistingRespondents = formData.get('replaceExistingRespondents') === 'true';
        // 다른 업로드 라우트에는 있던 크기·확장자 검사가 여기만 빠져 있었다.
        const upload = guardUploadedExcel(file, { allowCsv: uploadFormat === 'googleForms' });
        if (!upload.ok) {
            return NextResponse.json({ error: upload.failure.error }, { status: upload.failure.status });
        }

        const requirements = await prisma.customerRequirement.findMany({
            where: { projectId },
            orderBy: { order: 'asc' },
        });
        if (requirements.length === 0) {
            return NextResponse.json({ error: '먼저 고객요구사항을 등록하세요.' }, { status: 400 });
        }

        const bytes = Buffer.from(await upload.file.arrayBuffer());
        const archiveFailure = checkExcelArchiveSafety(upload.file.name, bytes);
        if (archiveFailure) {
            return NextResponse.json({ error: archiveFailure.error }, { status: archiveFailure.status });
        }
        const workbook = XLSX.read(bytes, { type: 'buffer' });
        const rangeFailure = checkWorkbookSheetRanges(workbook);
        if (rangeFailure) {
            return NextResponse.json({ error: rangeFailure.error }, { status: rangeFailure.status });
        }
        const sheetName = pickKanoUploadSheet(workbook, uploadFormat);
        if (!sheetName) {
            return NextResponse.json({ error: '엑셀 파일에서 읽을 수 있는 시트를 찾지 못했습니다.' }, { status: 400 });
        }
        const sheet = workbook.Sheets[sheetName];
        if (!sheet) {
            return NextResponse.json({ error: '엑셀 파일에서 읽을 수 있는 시트를 찾지 못했습니다.' }, { status: 400 });
        }

        // 설문 배포 뒤 요구사항 순서가 바뀌어도 응답이 원래 문항에 붙도록 양식의 문항 스냅샷을 따른다.
        const links = readKanoExcelQuestionLinks(workbook, sheet, requirements);
        const requirementIds = links.ids;
        const parsed = parseByUploadFormat(sheet, requirementIds.length, uploadFormat);
        // 해석기는 못 읽은 칸이 든 문항을 건너뛴다. 일부만 저장되면 분석이 조용히
        // 틀어지므로(4·5점만 빠져 불만족 계수가 전부 0 이 된 사례) 아예 저장하지 않는다.
        if (!parsed.isMatrix) {
            const unreadable = findUnreadableKanoAnswerTexts(XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' }));
            if (unreadable.length > 0) {
                return NextResponse.json({ error: unreadableAnswerMessage(unreadable), code: 'KANO_ANSWER_UNREADABLE' }, { status: 400 });
            }
        }
        // 현재 요구사항에서 찾지 못한 문항(links.skipped)의 답은 저장하지 않는다.
        const answers = separateAnonymousRespondents(parsed.answers, newAnonymousBatchId())
            .flatMap(answer => {
                const requirementId = requirementIds[answer.requirementIndex];
                return requirementId ? [{ ...answer, requirementId }] : [];
            });
        if (answers.length === 0) {
            return NextResponse.json({ error: 'Kano 응답을 찾지 못했습니다. 전용 업로드 양식 또는 Google Forms 응답 시트의 1~5 점수/응답 텍스트를 확인하세요.' }, { status: 400 });
        }

        const { respondentCount, importedCount } = await persistKanoUploadAnswers({
            projectId,
            invitedBy: accessResult.user.userId,
            writePolicy,
            requirements,
            answers,
            replaceExistingRespondents,
        });

        return NextResponse.json({
            success: true,
            message: `${respondentCount}명 응답자의 ${importedCount}개 Kano 응답을 업로드했습니다.${skippedQuestionNotice(links.skipped)}`,
            respondentCount,
            importedCount,
            writePolicy,
            sheetName,
        });
    } catch (error) {
        if (error instanceof KanoQuestionOrderError) return NextResponse.json({ error: error.message, code: 'KANO_QUESTION_ORDER_UNKNOWN' }, { status: 400 });
        if (error instanceof KanoUploadConflictError) {
            return NextResponse.json({ error: error.message, code: 'KANO_RESPONSES_EXIST' }, { status: 409 });
        }
        log.error('Kano Excel upload failed', error);
        return NextResponse.json({ error: 'Kano 엑셀 업로드에 실패했습니다.' }, { status: 500 });
    }
}
