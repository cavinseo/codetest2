'use client';
// WS-7 화면 제목줄에서 '간략분석결과'를 팝업으로 보여 준다(그래프 아래 집계표까지 내려가지 않아도 열 수 있게).
// 표를 보며 바로 대조할 수 있게 같은 번호를 쓰고, 캡처·PDF 에는 버튼이 찍히지 않게 한다.
import { useMemo, useRef } from 'react';
import { analyzeKanoBrief, KANO_LABELS, type KanoBriefInput, type KanoBriefItem, type MvpTier } from '@/lib/kano-brief-analysis';

const TIER_ORDER: MvpTier[] = ['must', 'attractive', 'second', 'later', 'review'];
const TIER_LABELS: Record<'standard' | 'fallback', Record<MvpTier, { title: string; reason: string }>> = {
    standard: {
        must: { title: '반드시 넣을 것 (MVP 포함)', reason: '불만족 계수 −0.5 이하 — 없으면 불만이 생기므로 최소 수준으로 모두 구현' },
        attractive: { title: '매력 요소로 1개만 고를 것', reason: '매력적 중 만족 계수 최상위 — 선택받을 이유를 확보하되 검증 대상을 흐리지 않음' },
        second: { title: '다음 버전(2차)으로 미룰 것', reason: '없어도 불만이 작아 출시 후 차별화에 활용' },
        later: { title: '3차 이후', reason: '불만족 계수가 0에 가깝거나 매력·무관심 접전 — 일부 고객만 반김' },
        review: { title: '만들지 않거나 재검토할 것', reason: '무관심·역품질·회의적 — 수요 미확인, 반감 원인부터 파악' },
    },
    fallback: {
        must: { title: '반드시 넣을 것', reason: '' },
        attractive: { title: '핵심으로 만들 것', reason: '만족 계수 최상위 매력적 기능' },
        second: { title: '차별화 요소', reason: '불만족 계수도 일부 있는 매력적 기능' },
        later: { title: '선택 모듈', reason: '불만족 계수가 0에 가깝거나 매력·무관심 접전' },
        review: { title: '보류·재검토', reason: '무관심·역품질·회의적 — 수요 미확인' },
    },
};

const format = (value: number) => value.toFixed(2);

// 간략분석은 화면에 보이는 집계 건수만으로 계산한다. 가중치(kanoWeight)는 산출 기준이 다른 열이라 쓰지 않는다.
// 번호는 집계표 No 와 같은 순서여야 대조가 되므로 analysis 순서를 그대로 따른다.
export function toKanoBriefRows(analysis: Array<{
    requirementId: string;
    requirementName?: string;
    aggregated: KanoBriefInput['counts'];
}>): KanoBriefInput[] {
    return analysis.map((item, idx) => ({
        requirementId: item.requirementId,
        name: item.requirementName || `요구사항 ${idx + 1}`,
        counts: { A: item.aggregated.A, O: item.aggregated.O, M: item.aggregated.M, I: item.aggregated.I, R: item.aggregated.R, Q: item.aggregated.Q },
    }));
}

function kanoText(item: KanoBriefItem) {
    const label = `${KANO_LABELS[item.kano]}(${item.kano})`;
    if (!item.rival) return label;
    return `${label}${item.tie ? ' =' : ' ≈'} ${KANO_LABELS[item.rival]}(${item.rival})`;
}

export default function KanoBriefAnalysisDialog({ rows }: { rows: Array<KanoBriefInput> }) {
    const dialog = useRef<HTMLDialogElement>(null);
    // 응답자마다 모든 문항에 답하므로 문항별 응답 수의 최댓값을 응답자 수로 본다.
    const respondentCount = Math.max(0, ...rows.map(row => Object.values(row.counts).reduce((sum, count) => sum + count, 0)));
    const analysis = useMemo(() => analyzeKanoBrief(rows, respondentCount), [rows, respondentCount]);
    const labels = TIER_LABELS[analysis.standardRule ? 'standard' : 'fallback'];

    return <>
        <button type="button" data-capture-exclude className="btn-secondary text-sm" disabled={rows.length === 0} onClick={() => dialog.current?.showModal()}>
            간략분석결과
        </button>
        <dialog ref={dialog} data-capture-exclude aria-labelledby="kano-brief-title" onClick={event => { if (event.target === event.currentTarget) dialog.current?.close(); }}
            className="w-full max-w-4xl rounded-xl border border-white/10 bg-gray-900 p-0 text-left text-white shadow-xl backdrop:bg-black/60">
            <div className="max-h-[85vh] space-y-5 overflow-y-auto p-6 text-sm">
                <div className="flex items-start justify-between gap-4">
                    <div>
                        <h2 id="kano-brief-title" className="text-lg font-bold">Kano·Timko 간략분석결과</h2>
                        <p className="mt-1 text-xs text-gray-400">기능 {analysis.items.length}개 · 응답자 {analysis.respondentCount}명 · 사분면 기준 만족 0.5 / 불만족 −0.5</p>
                    </div>
                    <button type="button" autoFocus className="btn-secondary text-sm" onClick={() => dialog.current?.close()}>닫기</button>
                </div>

                <section aria-label="핵심 결론" className="rounded-lg border border-primary-500/30 bg-primary-500/10 p-4 leading-relaxed text-gray-100">{analysis.headline}</section>

                <section className="space-y-2">
                    <h3 className="font-semibold text-gray-200">MVP 기능 구성 의견</h3>
                    <ul className="space-y-2">
                        {TIER_ORDER.map(tier => {
                            const picked = analysis.items.filter(item => item.tier === tier);
                            if (!picked.length) return null;
                            return <li key={tier} className="rounded-lg border border-white/10 p-3">
                                <p className="font-semibold text-white">{labels[tier].title}</p>
                                <p className="mt-0.5 text-xs text-gray-400">{labels[tier].reason}</p>
                                <p className="mt-1 text-gray-200">{picked.map(item => `${item.number}. ${item.name}`).join(' · ')}</p>
                            </li>;
                        })}
                    </ul>
                </section>

                <section className="space-y-2">
                    <h3 className="font-semibold text-gray-200">기능별 분류와 계수</h3>
                    <div className="overflow-x-auto">
                        <table className="w-full text-center text-xs">
                            <thead className="text-gray-400"><tr>
                                <th className="p-1.5">No</th><th className="p-1.5 text-left">기능</th>
                                {(['A', 'O', 'M', 'I', 'R', 'Q'] as const).map(code => <th key={code} className="p-1.5">{code}</th>)}
                                <th className="p-1.5">Kano(최빈)</th><th className="p-1.5">만족</th><th className="p-1.5">불만족</th><th className="p-1.5">Timko 사분면</th>
                            </tr></thead>
                            <tbody>
                                {analysis.items.map(item => <tr key={item.requirementId} className={`border-t border-white/5 ${item.mismatch || item.boundary ? 'bg-yellow-500/[0.06]' : ''}`}>
                                    <td className="p-1.5">{item.number}</td>
                                    <td className="p-1.5 text-left">{item.name}</td>
                                    {(['A', 'O', 'M', 'I', 'R', 'Q'] as const).map(code => <td key={code} className="p-1.5">{item.counts[code]}</td>)}
                                    <td className="p-1.5">{kanoText(item)}</td>
                                    <td className="p-1.5">{format(item.better)}</td>
                                    <td className="p-1.5">{format(item.worse)}</td>
                                    <td className="p-1.5">{KANO_LABELS[item.quadrant]}{item.boundary ? ' (경계)' : ''}{item.mismatch ? ' *' : ''}</td>
                                </tr>)}
                            </tbody>
                        </table>
                    </div>
                    <p className="text-xs text-gray-400">≈ 접전(1·2위 차이가 응답자 10% 이하), = 동률, * Kano 분류와 사분면이 다른 항목. Kano는 기능의 성격을, Timko는 그 크기를 보여 주므로 한쪽만 정답으로 보지 마세요.</p>
                </section>

                <section className="space-y-1">
                    <h3 className="font-semibold text-gray-200">주의할 점</h3>
                    <ul className="list-disc space-y-1 pl-5 text-gray-300">{analysis.cautions.map(text => <li key={text}>{text}</li>)}</ul>
                </section>
            </div>
        </dialog>
    </>;
}
