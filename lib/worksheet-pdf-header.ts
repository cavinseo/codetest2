'use client';
// 개별 PDF 의 작성자·아이템명 머리글을 만든다.
//
// pdf-lib 기본 글꼴은 한글을 쓸 수 없고, 한글 글꼴 파일을 싣으면 PDF 마다 수 MB 가 붙는다.
// 그래서 브라우저 글꼴로 캔버스에 글을 그려 작은 그림으로 넣는다.
import { PDF_HEADER_CSS_PX, worksheetPdfHeaderText } from './worksheet-pdf-layout';
import type { WorksheetPdfHeader } from './worksheet-pdf';

/** 인쇄해도 글자가 흐리지 않게 화면의 3배로 그린다. */
const HEADER_PIXEL_RATIO = 3;

export function renderWorksheetPdfHeader(text: string): WorksheetPdfHeader | null {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) return null;
    const fontFamily = getComputedStyle(document.body).fontFamily || 'sans-serif';
    const font = `${PDF_HEADER_CSS_PX * HEADER_PIXEL_RATIO}px ${fontFamily}`;
    context.font = font;
    canvas.width = Math.max(1, Math.ceil(context.measureText(text).width));
    canvas.height = Math.ceil(PDF_HEADER_CSS_PX * 1.4 * HEADER_PIXEL_RATIO);
    // 캔버스 크기를 바꾸면 그리기 설정이 초기화되므로 다시 지정한다.
    context.font = font;
    context.fillStyle = '#374151';
    context.textBaseline = 'middle';
    context.fillText(text, 0, canvas.height / 2);
    return { pngDataUrl: canvas.toDataURL('image/png'), widthPx: canvas.width, heightPx: canvas.height, pixelRatio: HEADER_PIXEL_RATIO };
}

/** 프로젝트 개요에서 작성자(멘티)와 아이템명을 읽어 머리글을 만든다. 못 읽으면 머리글 없이 PDF 를 만든다. */
export async function loadWorksheetPdfHeader(projectId: string): Promise<WorksheetPdfHeader | null> {
    try {
        const response = await fetch(`/api/projects/${projectId}/overview`);
        if (!response.ok) return null;
        const data = await response.json() as { project?: { name?: string | null; ownerName?: string | null } };
        const text = worksheetPdfHeaderText(data.project?.ownerName, data.project?.name);
        return text ? renderWorksheetPdfHeader(text) : null;
    } catch {
        return null;
    }
}
