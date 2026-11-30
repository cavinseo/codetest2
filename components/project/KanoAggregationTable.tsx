'use client';

import { KanoCategory } from '@/lib/kano-algorithm';
import type { KanoQuestionableSummary } from '@/lib/kano-questionable-summary';
import { useState } from 'react';
import HeaderToast from '@/components/HeaderToast';
import { useUnsavedWorksheet } from './useUnsavedWorksheet';
import KanoBriefAnalysisDialog from './KanoBriefAnalysisDialog';

interface AnalysisResult {
    requirementId: string;
    requirementName?: string;
    aggregated: {
        M: number;
        O: number;
        A: number;
        I: number;
        R: number;
        Q: number;
        total: number;
        dominantCategory: KanoCategory;
    };
    better: number;
    worse: number;
    kanoWeight?: number | null;
    timkoCategory?: string | null;
    quadrant?: string | null;
}

interface KanoAggregationTableProps {
    analysis: AnalysisResult[];
    projectId?: string;
    onWeightsSaved?: () => void | Promise<void>;
    /** 모순 응답 요약. 있으면 표 밑에 '주의' 칸으로 알린다. */
    questionable?: KanoQuestionableSummary | null;
}

// 모순 응답이 있을 때만 표 밑에 그린다. 번호는 표의 No 와 같은 순서라 어느 행인지 바로 찾는다.
function QuestionableNotice({ analysis, questionable }: { analysis: AnalysisResult[]; questionable: KanoQuestionableSummary }) {
    const numberById = new Map(analysis.map((item, idx) => [item.requirementId, idx + 1]));
    const items = questionable.requirements
        .filter(({ requirementId }) => numberById.has(requirementId))
        .map(({ requirementId, count }) => ({ number: numberById.get(requirementId)!, count }))
        .sort((a, b) => a.number - b.number);

    return (
        <section data-kano-questionable-notice className="rounded-xl border border-yellow-500/40 bg-yellow-500/[0.08] px-5 py-4 text-sm text-yellow-100">
            <h4 className="mb-2 font-bold text-yellow-300">주의</h4>
            <p>
                모순 응답자가 <strong>{questionable.respondentCount}명</strong> 있습니다
                (모순 응답 {questionable.responseCount}건).
                같은 기능에 대해 긍정 질문과 부정 질문에 모두 &lsquo;좋다&rsquo; 또는 모두 &lsquo;싫다&rsquo;로 답한 경우로,
                표의 <strong>회의적(Q)</strong> 칸에 집계됩니다.
            </p>
            {items.length > 0 && (
                <p className="mt-1">
                    해당 문항: {items.map(({ number, count }) => `${number}번(${count}건)`).join(', ')}
                </p>
            )}
            <p className="mt-1 text-yellow-100/80">
                질문을 잘못 이해했거나 성의 없이 응답했을 가능성이 있습니다.
                해당 응답자에게 다시 확인하거나, 응답을 분석에서 제외할지 검토한 뒤 결과를 해석하세요.
            </p>
        </section>
    );
}

export function translateKanoCategory(cat: KanoCategory): string {
    switch (cat) {
        case 'M': return '당연적';
        case 'O': return '일원적';
        case 'A': return '매력적';
        case 'I': return '무관심';
        case 'R': return '역품질';
        case 'Q': return '회의적';
        default: return '알 수 없음';
    }
}

function kanoBadgeClass(cat: KanoCategory): string {
    switch (cat) {
        case 'A': return 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30';
        case 'O': return 'bg-blue-500/10 text-blue-400 border-blue-500/30';
        case 'M': return 'bg-rose-500/10 text-rose-400 border-rose-500/30';
        case 'R': return 'bg-purple-500/10 text-purple-400 border-purple-500/30';
        case 'Q': return 'bg-yellow-500/10 text-yellow-300 border-yellow-500/30';
        default: return 'bg-gray-500/10 text-gray-400 border-gray-500/30';
    }
}

function timkoBadgeClass(category?: string | null): string {
    switch (category) {
        case '매력': return 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30';
        case '일원': return 'bg-blue-500/10 text-blue-400 border-blue-500/30';
        case '당연': return 'bg-rose-500/10 text-rose-400 border-rose-500/30';
        case '무관심': return 'bg-gray-500/10 text-gray-400 border-gray-500/30';
        default: return 'bg-white/[0.04] text-gray-400 border-white/10';
    }
}

function countCell(value: number) {
    return value || '';
}

export default function KanoAggregationTable({ analysis, projectId, onWeightsSaved, questionable }: KanoAggregationTableProps) {
    const [weightDrafts, setWeightDrafts] = useState<Record<string, string>>({});
    const [isSaving, setIsSaving] = useState(false);
    const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
    // 초안은 손댄 칸만 들고 있다. 고쳤다가 원래 값으로 되돌린 칸은 저장해도 바뀌는 것이 없으므로,
    // 저장할 때와 같은 방식으로 숫자를 읽어 지금 가중치와 다른 칸만 편집으로 본다.
    const { markSaved } = useUnsavedWorksheet(
        analysis.flatMap((item) => {
            if (!(item.requirementId in weightDrafts)) return [];
            const value = weightDrafts[item.requirementId].trim();
            const kanoWeight = value === '' ? null : Number(value);
            return kanoWeight === (item.kanoWeight ?? null) ? [] : [{ requirementId: item.requirementId, value }];
        }),
        Boolean(projectId),
    );

    const handleSave = async () => {
        if (!projectId || isSaving) return;
        const weights = analysis.filter((item) => item.requirementId in weightDrafts).map((item) => {
            const value = weightDrafts[item.requirementId].trim();
            return { requirementId: item.requirementId, kanoWeight: value === '' ? null : Number(value) };
        });
        if (weights.some(({ kanoWeight }) => kanoWeight !== null && (!Number.isFinite(kanoWeight) || kanoWeight < 0 || kanoWeight > 5))) {
            setToast({ message: '가중치는 0부터 5 사이의 숫자로 입력해주세요.', type: 'error' });
            return;
        }
        setIsSaving(true);
        setToast(null);
        try {
            if (weights.length > 0) {
                const res = await fetch(`/api/projects/${projectId}/kano/analysis`, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ weights }),
                });
                if (!res.ok) {
                    const data = await res.json().catch(() => null);
                    throw new Error(data?.error || '가중치 저장에 실패했습니다.');
                }
            }
            await onWeightsSaved?.();
            setWeightDrafts({});
            markSaved();
            setToast({ message: '저장되었습니다.', type: 'success' });
        } catch (error) {
            setToast({ message: error instanceof Error ? error.message : '가중치 저장에 실패했습니다.', type: 'error' });
        } finally {
            setIsSaving(false);
        }
    };

    // 간략분석은 화면에 보이는 집계 건수만으로 계산한다. 가중치(kanoWeight)는 산출 기준이 다른 열이라 쓰지 않는다.
    const briefRows = analysis.map((item, idx) => ({
        requirementId: item.requirementId,
        name: item.requirementName || `요구사항 ${idx + 1}`,
        counts: { A: item.aggregated.A, O: item.aggregated.O, M: item.aggregated.M, I: item.aggregated.I, R: item.aggregated.R, Q: item.aggregated.Q },
    }));

    return (
        <div className="space-y-6">
            {toast && <HeaderToast message={toast.message} type={toast.type} />}
            {projectId && (
                <div className="flex items-center justify-between gap-3">
                    <p className="text-sm text-gray-400">가중치를 수정한 뒤 저장하세요.</p>
                    <button type="button" onClick={handleSave} disabled={isSaving || analysis.length === 0} className="btn-primary text-sm disabled:opacity-50">
                        {isSaving ? '저장 중...' : '저장'}
                    </button>
                </div>
            )}
            <div className="flex flex-col gap-3 mb-4 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex flex-wrap items-center gap-3">
                    <h3 className="text-xl font-bold text-white">KANO분석 집계표</h3>
                    <KanoBriefAnalysisDialog rows={briefRows} />
                </div>
                <div className="flex flex-wrap gap-4 text-xs">
                    <div className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-emerald-500" /><span className="text-gray-400">매력적(A)</span></div>
                    <div className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-blue-500" /><span className="text-gray-400">일원적(O)</span></div>
                    <div className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-rose-500" /><span className="text-gray-400">당연적(M)</span></div>
                    <div className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full text-purple-400 font-bold">R</span><span className="text-gray-400">역품질(R)</span></div>
                    <div className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-gray-500" /><span className="text-gray-400">무관심(I)</span></div>
                    <div className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-yellow-500" /><span className="text-gray-400">회의적(Q)</span></div>
                </div>
            </div>

            <div className="card overflow-hidden">
                <div className="overflow-x-auto">
                    <table className="w-full text-sm text-center">
                        <thead className="bg-white/[0.04] text-gray-400 border-b border-white/[0.08]">
                            <tr>
                                <th rowSpan={2} className="px-3 py-4 w-12 border-r border-white/5 font-bold">No</th>
                                <th rowSpan={2} className="px-4 py-4 text-left w-64 border-r border-white/5 font-bold">설문항목(요구사항)</th>
                                <th colSpan={7} className="px-4 py-2 border-b border-white/5 font-bold text-primary-400">KANO 응답 집계</th>
                                <th rowSpan={2} className="px-4 py-4 border-l border-white/5 text-emerald-400 font-bold">만족<br />계수</th>
                                <th rowSpan={2} className="px-4 py-4 text-rose-400 font-bold">불만족<br />계수</th>
                                <th rowSpan={2} className="px-4 py-4 text-cyan-400 font-bold">가중치</th>
                                <th rowSpan={2} className="px-4 py-4 text-primary-300 font-bold">KANO<br />분석결과</th>
                                <th rowSpan={2} className="px-4 py-4 text-amber-400 font-bold">TIMKO<br />분석결과</th>
                            </tr>
                            <tr className="text-[11px] text-gray-500 tracking-wider bg-white/[0.02]">
                                <th className="px-2 py-2">매력적<br />(A)</th>
                                <th className="px-2 py-2">일원적<br />(O)</th>
                                <th className="px-2 py-2">당연적<br />(M)</th>
                                <th className="px-2 py-2">역품질<br />(R)</th>
                                <th className="px-2 py-2">무관심<br />(I)</th>
                                <th className="px-2 py-2">회의적<br />(Q)</th>
                                <th className="px-2 py-2 bg-white/[0.04] font-bold text-white">합계</th>
                            </tr>
                        </thead>
                        <tbody>
                            {analysis.map((item, idx) => {
                                const kanoCategory = item.aggregated.dominantCategory;
                                const timkoLabel = item.timkoCategory ?? '가중치 입력';

                                return (
                                    <tr key={item.requirementId} className="border-t border-white/[0.04] transition-colors hover:bg-white/[0.02]">
                                        {/* 차트 점 라벨과 같은 배열·같은 순서(idx + 1)라 이 번호로 점을 찾는다. */}
                                        <td className="px-3 py-3 text-gray-500 border-r border-white/5">{idx + 1}</td>
                                        <td className="px-4 py-3 text-left text-white font-medium border-r border-white/5 whitespace-nowrap overflow-hidden text-ellipsis max-w-[250px]">
                                            {item.requirementName || `요구사항 ${idx + 1}`}
                                        </td>
                                        <td className="px-2 py-3 text-emerald-300 font-medium">{countCell(item.aggregated.A)}</td>
                                        <td className="px-2 py-3 text-blue-300 font-medium">{countCell(item.aggregated.O)}</td>
                                        <td className="px-2 py-3 text-rose-300 font-medium">{countCell(item.aggregated.M)}</td>
                                        <td className="px-2 py-3 text-purple-300">{countCell(item.aggregated.R)}</td>
                                        <td className="px-2 py-3 text-gray-400">{countCell(item.aggregated.I)}</td>
                                        <td className="px-2 py-3 text-yellow-300">{countCell(item.aggregated.Q)}</td>
                                        <td className="px-2 py-3 bg-white/[0.02] text-white font-mono">{item.aggregated.total}</td>
                                        <td className="px-4 py-3 border-l border-white/5 text-emerald-400 font-mono font-bold">{item.better.toFixed(2)}</td>
                                        <td className="px-4 py-3 text-rose-400 font-mono font-bold">{item.worse.toFixed(2)}</td>
                                        <td className="px-3 py-3">
                                            <input
                                                type="number"
                                                min="0"
                                                max="5"
                                                step="0.1"
                                                value={weightDrafts[item.requirementId] ?? item.kanoWeight ?? ''}
                                                onChange={(event) => setWeightDrafts((drafts) => ({ ...drafts, [item.requirementId]: event.target.value }))}
                                                disabled={!projectId || isSaving}
                                                aria-label={`${item.requirementName || `요구사항 ${idx + 1}`} 가중치`}
                                                className="w-20 rounded-md border border-white/10 bg-cyan-400/[0.08] px-2 py-1 text-center font-mono font-bold text-cyan-100 outline-none transition-colors focus:border-cyan-400/70 disabled:opacity-60"
                                                placeholder="입력"
                                            />
                                        </td>
                                        <td className="px-4 py-3">
                                            <span className={`px-2.5 py-1 rounded-lg text-xs font-bold border ${kanoBadgeClass(kanoCategory)}`}>
                                                {translateKanoCategory(kanoCategory)}
                                            </span>
                                        </td>
                                        <td className="px-4 py-3">
                                            <span className={`px-2.5 py-1 rounded-lg text-xs font-bold border ${timkoBadgeClass(item.timkoCategory)}`}>
                                                {timkoLabel}
                                            </span>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            </div>
            {questionable && questionable.respondentCount > 0 && (
                <QuestionableNotice analysis={analysis} questionable={questionable} />
            )}
        </div>
    );
}
