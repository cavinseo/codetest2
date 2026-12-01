'use client';
// WS-7 화면 제목줄에서 '간략분석결과'를 팝업으로 보여 준다(그래프 아래 집계표까지 내려가지 않아도 열 수 있게).
// 표를 보며 바로 대조할 수 있게 같은 번호를 쓰고, 캡처·PDF 에는 버튼이 찍히지 않게 한다.
import { useMemo, useRef } from 'react';
import { analyzeKanoBrief, KANO_LABELS, type KanoBriefInput, type KanoBriefItem, type KanoBriefQuestionable, type MvpTier } from '@/lib/kano-brief-analysis';

const TIER_ORDER: MvpTier[] = ['must', 'attractive', 'second', 'later', 'review'];
// 이유는 계수 용어를 모르는 멘티도 읽도록 '고객 반응 → 그래서 어떻게' 두 문장으로 쓴다.
// 근거 수치(불만족 −0.5 등)는 괄호로만 남겨, 멘토가 기준을 확인할 수 있게 한다.
const TIER_LABELS: Record<'standard' | 'fallback', Record<MvpTier, { title: string; reason: string }>> = {
    standard: {
        must: { title: '반드시 넣을 것 (MVP 포함)', reason: '이 기능이 없으면 고객 절반 이상이 불만을 느낍니다(불만족 계수 −0.5 이하). 화려할 필요는 없으니 기본 수준으로라도 빠짐없이 넣으세요.' },
        attractive: { title: '매력 요소 후보 (우선순서)', reason: '있으면 고객이 크게 반기는 기능입니다. 1순위부터 첫 버전의 "이 서비스를 써야 하는 이유"로 넣고, 한꺼번에 여러 개를 넣으면 무엇이 통했는지 알 수 없으니 순서대로 반응을 확인하세요.' },
        second: { title: '다음 버전(2차)으로 미룰 것', reason: '고객이 반기기는 하지만, 없다고 크게 불만을 갖지는 않습니다. 첫 출시 뒤 경쟁 서비스와 차이를 벌릴 때 추가하세요.' },
        later: { title: '3차 이후', reason: '없어도 불만이 거의 없거나, 반기는 사람과 관심 없는 사람이 비슷하게 나뉩니다. 일부 고객만 원하므로 여유가 생긴 뒤 검토하세요.' },
        review: { title: '만들지 않거나 재검토할 것', reason: '고객이 관심이 없거나, 오히려 싫어하거나, 답이 엇갈렸습니다. 지금 만들기보다 왜 이런 반응이 나왔는지 인터뷰로 먼저 확인하세요.' },
    },
    fallback: {
        must: { title: '반드시 넣을 것', reason: '' },
        attractive: { title: '핵심 후보 (우선순서)', reason: '고객이 크게 반기는 기능입니다. 없으면 크게 불만인 기능이 없으므로, 1순위를 서비스의 중심으로 삼고 다음 순위로 범위를 넓히세요.' },
        second: { title: '차별화 요소', reason: '고객이 반기고, 없으면 조금 아쉬워하는 기능입니다. 핵심 기능 다음으로 넣어 경쟁 서비스와 차이를 만드세요.' },
        later: { title: '선택 모듈', reason: '없어도 불만이 거의 없거나, 반기는 사람과 관심 없는 사람이 비슷하게 나뉩니다. 원하는 고객에게만 붙이는 선택 기능으로 두세요.' },
        review: { title: '보류·재검토', reason: '고객이 관심이 없거나, 오히려 싫어하거나, 답이 엇갈렸습니다. 수요가 확인될 때까지 보류하세요.' },
    },
};

// 단계마다 색을 달리해 한눈에 '넣을 것 / 미룰 것 / 뺄 것'이 갈리게 한다.
const TIER_TONE: Record<MvpTier, { bar: string; badge: string }> = {
    must: { bar: 'border-l-rose-400', badge: 'bg-rose-500/15 text-rose-300' },
    attractive: { bar: 'border-l-emerald-400', badge: 'bg-emerald-500/15 text-emerald-300' },
    second: { bar: 'border-l-blue-400', badge: 'bg-blue-500/15 text-blue-300' },
    later: { bar: 'border-l-gray-400', badge: 'bg-gray-500/15 text-gray-300' },
    review: { bar: 'border-l-yellow-400', badge: 'bg-yellow-500/15 text-yellow-300' },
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

export default function KanoBriefAnalysisDialog({ rows, questionable = null }: { rows: Array<KanoBriefInput>; questionable?: KanoBriefQuestionable | null }) {
    const dialog = useRef<HTMLDialogElement>(null);
    // 응답자마다 모든 문항에 답하므로 문항별 응답 수의 최댓값을 응답자 수로 본다.
    const respondentCount = Math.max(0, ...rows.map(row => Object.values(row.counts).reduce((sum, count) => sum + count, 0)));
    const analysis = useMemo(() => analyzeKanoBrief(rows, respondentCount, questionable), [rows, respondentCount, questionable]);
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
                    <ul className="space-y-3">
                        {TIER_ORDER.map(tier => {
                            // 매력 후보는 번호가 아니라 제안 순위대로 보여 준다 — 순서 자체가 제안이다.
                            const picked = analysis.items.filter(item => item.tier === tier)
                                .sort((left, right) => (left.attractiveRank ?? 0) - (right.attractiveRank ?? 0));
                            if (!picked.length) return null;
                            const tone = TIER_TONE[tier];
                            return <li key={tier} data-mvp-tier={tier} className={`rounded-lg border border-white/10 border-l-4 ${tone.bar} p-4`}>
                                <div className="flex items-center gap-2">
                                    <p className="text-base font-semibold text-white">{labels[tier].title}</p>
                                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${tone.badge}`}>{picked.length}개</span>
                                </div>
                                {labels[tier].reason && <p className="mt-1.5 leading-relaxed text-gray-300">
                                    <span className="font-semibold text-gray-200">왜? </span>{labels[tier].reason}
                                </p>}
                                {tier === 'attractive' && <p className="mt-1 text-xs text-gray-400">
                                    매력 후보 {analysis.attractivePool}개의 35%(최소 1개)인 {analysis.attractiveLimit}개를 만족 계수가 큰 순서로 제안합니다.
                                </p>}
                                {/* 기능 문장이 길어 한 줄에 이어 붙이면 경계가 안 보이므로 한 줄에 하나씩, 번호를 앞에 둔다. */}
                                <ol className="mt-3 space-y-1.5">
                                    {picked.map(item => <li key={item.requirementId} className="rounded-md bg-white/[0.03] px-3 py-2">
                                        <div className="flex items-start gap-3">
                                            {item.attractiveRank !== null && <span className="mt-0.5 shrink-0 whitespace-nowrap text-xs font-bold text-emerald-300">{item.attractiveRank}순위</span>}
                                            <span className={`mt-0.5 flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full px-1.5 text-xs font-bold ${tone.badge}`}>{item.number}</span>
                                            <span className="flex-1 leading-relaxed text-gray-100">{item.name}</span>
                                            <span className="shrink-0 whitespace-nowrap pt-0.5 text-xs text-gray-400" title="만족 계수 / 불만족 계수">
                                                만족 {format(item.better)} · 불만족 {format(item.worse)}
                                            </span>
                                        </div>
                                        {item.attractiveReasons.length > 0 && <ul aria-label={`${item.number}번 제안 이유`} className="mt-2 list-disc space-y-0.5 pl-[4.5rem] text-xs leading-relaxed text-gray-300">
                                            {item.attractiveReasons.map(reason => <li key={reason}>{reason}</li>)}
                                        </ul>}
                                    </li>)}
                                </ol>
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
