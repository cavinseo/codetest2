// AI 보고서에 그대로 들어가는 WS-2 엑셀 내려받기 스크립트가 rowspan 으로 묶은 표를 풀어 행마다
// 값을 채운 .xls 를 만들고, 그 파일을 WS-2 엑셀 업로드와 같은 SheetJS 로 읽을 수 있는지 검증한다.
// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import * as XLSX from 'xlsx';
import { WS2_EXPORT_SCRIPT } from '../lib/function-analysis-prompt';

afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
});

const MERGED_TABLE = `
<button type="button" id="ws2-export">엑셀로 내려받기</button>
<table id="ws2-table">
    <caption>WS-2 현행 기능표</caption>
    <thead><tr><th scope="col">핵심기능</th><th scope="col">세부기능</th><th scope="col">세세부기능</th><th scope="col">적용기술</th></tr></thead>
    <tbody>
        <tr><td rowspan="3">기념일 준비 조건을
            파악한다</td><td rowspan="2">기본 정보를 등록한다</td><td>이름을 입력받는다</td><td rowspan="2">프로필 &amp; 관리</td></tr>
        <tr><td>프로필로 저장한다</td></tr>
        <tr><td>성향을 분류한다</td><td>응답을 받는다</td><td>유형 &lt;구분&gt;</td></tr>
        <tr><td>구성을 제안한다</td><td>콘셉트를 추천한다</td><td>테마를 분류한다</td><td>추천 기준 연결</td></tr>
    </tbody>
</table>`;

// jsdom 의 Blob 에는 arrayBuffer() 가 없어 FileReader 로 읽는다.
function bytesOf(blob: Blob): Promise<Uint8Array> {
    return new Promise(resolve => {
        const reader = new FileReader();
        reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
        reader.readAsArrayBuffer(blob);
    });
}

async function runExport() {
    document.body.innerHTML = MERGED_TABLE;
    let blob: Blob | undefined;
    vi.spyOn(URL, 'createObjectURL').mockImplementation(value => { blob = value as Blob; return 'blob:ws2'; });
    let download = '';
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { download = this.download; });
    new Function(WS2_EXPORT_SCRIPT)();
    document.getElementById('ws2-export')!.dispatchEvent(new MouseEvent('click'));
    return { blob: blob!, download };
}

it('묶은 셀을 풀어 행마다 값을 채운 엑셀 파일을 내려받게 한다', async () => {
    const { blob, download } = await runExport();
    expect(download).toBe('WS-2_기능표.xls');
    expect(blob.type).toBe('application/vnd.ms-excel');
    const bytes = await bytesOf(blob);
    // 엑셀이 한글을 깨뜨리지 않도록 UTF-8 BOM 으로 시작한다.
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(document.querySelector('a')).toBeNull();

    const sheet = XLSX.read(bytes, { type: 'array' });
    const rows = XLSX.utils.sheet_to_json<string[]>(sheet.Sheets[sheet.SheetNames[0]], { header: 1, defval: '', raw: false });
    expect(rows).toEqual([
        ['핵심기능', '세부기능', '세세부기능', '적용기술'],
        ['기념일 준비 조건을 파악한다', '기본 정보를 등록한다', '이름을 입력받는다', '프로필 & 관리'],
        ['기념일 준비 조건을 파악한다', '기본 정보를 등록한다', '프로필로 저장한다', '프로필 & 관리'],
        ['기념일 준비 조건을 파악한다', '성향을 분류한다', '응답을 받는다', '유형 <구분>'],
        ['구성을 제안한다', '콘셉트를 추천한다', '테마를 분류한다', '추천 기준 연결'],
    ]);
});

it('캡션과 버튼은 엑셀 파일에 넣지 않고 표만 담는다', async () => {
    const { blob } = await runExport();
    const html = new TextDecoder().decode(await bytesOf(blob));
    expect(html).not.toContain('WS-2 현행 기능표');
    expect(html).not.toContain('엑셀로 내려받기');
    expect(html).toContain('<meta charset="UTF-8">');
    expect(html).toContain('<tr><th>핵심기능</th><th>세부기능</th><th>세세부기능</th><th>적용기술</th></tr>');
    expect(html).toContain('<td>유형 &lt;구분&gt;</td>');
    expect(html.match(/<tr>/g)).toHaveLength(5);
});
