'use client';
// 외부 AI에 붙여 넣을 기능분석(FAST) 프롬프트를 만드는 팝업이다.
// 개요의 상세제품(서비스)설명으로 바로 만들거나, 질문에 답해 만든다.
import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import {
    buildFunctionAnalysisPrompt,
    buildOverviewFunctionAnalysisPrompt,
    canBuildFromOverview,
    createFunctionAnalysisAnswers,
    createOverviewAnalysisOptions,
    fastViewpointOf,
    FUNCTION_ANALYSIS_JUDGMENTS,
    FUNCTION_ANALYSIS_PURPOSES,
    FUNCTION_ANALYSIS_SOURCE_URL,
    FUNCTION_ANALYSIS_STEPS,
    OVERVIEW_OPTION_MAX_LENGTH,
    toFunctionAnalysisOverview,
    validateFunctionAnalysisStep,
    validateOverviewAnalysis,
    type FunctionAnalysisAnswers,
    type FunctionAnalysisOverview,
    type FunctionAnalysisSpecRow,
    type OverviewAnalysisOptions,
} from '@/lib/function-analysis-prompt';

interface Props {
    open: boolean;
    projectId: string;
    project?: { name?: string; description?: string } | null;
    existingRows: readonly FunctionAnalysisSpecRow[];
    onClose: () => void;
}

type Mode = 'start' | 'overview' | 'questions';
type OverviewLoad = { status: 'loading' } | { status: 'ready'; overview: FunctionAnalysisOverview } | { status: 'error' };

/** 이보다 길면 일부 AI 채팅 창이 한 번에 받지 못할 수 있어 알린다. */
const LONG_PROMPT_CHARS = 30_000;

export default function FunctionAnalysisAssistant({ open, projectId, project, existingRows, onClose }: Props) {
    const [mode, setMode] = useState<Mode>('start');
    const [answers, setAnswers] = useState<FunctionAnalysisAnswers>(() => createFunctionAnalysisAnswers(project));
    const [stepIndex, setStepIndex] = useState(0);
    const [overviewOptions, setOverviewOptions] = useState<OverviewAnalysisOptions>(createOverviewAnalysisOptions);
    const [overviewPreview, setOverviewPreview] = useState(false);
    const [overviewLoad, setOverviewLoad] = useState<OverviewLoad>({ status: 'loading' });
    const [includeExisting, setIncludeExisting] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [copyStatus, setCopyStatus] = useState<'copying' | 'copied' | 'manual' | 'selected' | null>(null);
    const dialog = useRef<HTMLDialogElement>(null);
    const stepHeading = useRef<HTMLHeadingElement>(null);
    const errorNotice = useRef<HTMLParagraphElement>(null);
    const promptField = useRef<HTMLTextAreaElement>(null);
    const copying = useRef(false);
    const id = useId();
    const overview = overviewLoad.status === 'ready' ? overviewLoad.overview : null;
    const isPreview = mode === 'questions' ? stepIndex === FUNCTION_ANALYSIS_STEPS.length : mode === 'overview' && overviewPreview;
    const step = FUNCTION_ANALYSIS_STEPS[stepIndex];
    const availableRows = useMemo(() => existingRows.filter(row => [row.core, row.sub, row.detail, row.technology].some(value => value.trim())), [existingRows]);
    const rowsForPrompt = useMemo(() => includeExisting ? availableRows : [], [includeExisting, availableRows]);
    const prompt = useMemo(() => {
        try {
            if (mode === 'questions') return buildFunctionAnalysisPrompt(answers, rowsForPrompt);
            if (mode === 'overview' && overview) return buildOverviewFunctionAnalysisPrompt(overview, overviewOptions, rowsForPrompt);
            return '';
        } catch { return ''; }
    }, [mode, answers, overview, overviewOptions, rowsForPrompt]);

    useEffect(() => {
        const element = dialog.current;
        if (!open || !element) return;
        const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        if (!element.open) element.showModal();
        return () => {
            if (element.open) element.close();
            previousFocus?.focus({ preventScroll: true });
        };
    }, [open]);

    // 열 때마다 개요를 새로 읽는다. 방금 개요를 고쳤어도 그 내용으로 프롬프트를 만들어야 한다.
    useEffect(() => {
        if (!open) return;
        let active = true;
        setOverviewLoad({ status: 'loading' });
        fetch(`/api/projects/${projectId}/overview`)
            .then(response => response.ok ? response.json() : Promise.reject(new Error(String(response.status))))
            .then((data: { project?: Parameters<typeof toFunctionAnalysisOverview>[0] }) => {
                if (active) setOverviewLoad({ status: 'ready', overview: toFunctionAnalysisOverview(data.project) });
            })
            .catch(() => { if (active) setOverviewLoad({ status: 'error' }); });
        return () => { active = false; };
    }, [open, projectId]);

    useEffect(() => {
        if (open) stepHeading.current?.focus();
    }, [open, mode, stepIndex, overviewPreview]);

    useEffect(() => {
        if (error) errorNotice.current?.focus();
    }, [error]);

    useEffect(() => { setCopyStatus(null); }, [prompt]);

    function updateAnswer(key: keyof FunctionAnalysisAnswers, value: string) {
        setAnswers(previous => ({ ...previous, [key]: value }));
        setError(null);
        setCopyStatus(null);
    }

    function updateOption<K extends keyof OverviewAnalysisOptions>(key: K, value: OverviewAnalysisOptions[K]) {
        setOverviewOptions(previous => ({ ...previous, [key]: value }));
        setError(null);
    }

    function advance(event: FormEvent) {
        event.preventDefault();
        if (isPreview || mode === 'start') return;
        if (mode === 'overview') {
            const message = validateOverviewAnalysis(overview, overviewOptions);
            if (message) { setError(message); return; }
            setError(null);
            setOverviewPreview(true);
            return;
        }
        const message = validateFunctionAnalysisStep(answers, stepIndex);
        if (message) { setError(message); return; }
        if (stepIndex === FUNCTION_ANALYSIS_STEPS.length - 1) {
            try { buildFunctionAnalysisPrompt(answers, rowsForPrompt); }
            catch (cause) {
                setError(cause instanceof Error ? cause.message : '입력 내용을 확인해 주세요.');
                return;
            }
        }
        setError(null);
        setCopyStatus(null);
        setStepIndex(previous => previous + 1);
    }

    function goBack() {
        setError(null);
        setCopyStatus(null);
        if (mode === 'overview') {
            if (overviewPreview) setOverviewPreview(false);
            else setMode('start');
            return;
        }
        if (stepIndex === 0) setMode('start');
        else setStepIndex(previous => previous - 1);
    }

    async function copyPrompt() {
        if (!prompt || copying.current) return;
        copying.current = true;
        setCopyStatus('copying');
        try {
            await navigator.clipboard.writeText(prompt);
            setCopyStatus('copied');
        } catch {
            setCopyStatus('manual');
        } finally {
            copying.current = false;
        }
    }

    function selectPrompt() {
        const field = promptField.current;
        if (!field) return;
        field.focus();
        field.select();
        field.setSelectionRange(0, field.value.length);
        setCopyStatus('selected');
    }

    const stepTitles = mode === 'overview' ? ['개요 확인', '프롬프트 검토'] : [...FUNCTION_ANALYSIS_STEPS.map(item => item.title), '프롬프트 검토'];
    const currentStep = mode === 'overview' ? (overviewPreview ? 1 : 0) : stepIndex;
    const heading = mode === 'start' ? '만드는 방법 고르기'
        : isPreview ? '프롬프트 검토·복사'
            : mode === 'overview' ? '1단계. 개요 확인' : `${stepIndex + 1}단계. ${step.title}`;
    const overviewReady = canBuildFromOverview(overview);

    const existingRowsSection = availableRows.length > 0 && <section className="space-y-3 rounded-lg border border-white/10 p-4">
        <label className="flex items-center gap-2 text-sm font-medium text-gray-200">
            <input type="checkbox" checked={includeExisting} onChange={event => { setIncludeExisting(event.target.checked); setCopyStatus(null); }} />
            현재 WS-2 내용 포함
        </label>
        <p className="text-xs text-gray-400">{includeExisting ? '아래 내용을 참고 자료로 프롬프트에 포함합니다.' : '현재 WS-2 내용은 프롬프트에서 제외됩니다.'}</p>
        {includeExisting && <div className="max-h-64 overflow-auto">
            <table className="w-full min-w-[560px] border-collapse text-left text-xs">
                <thead><tr>{['핵심기능', '세부기능', '세세부기능', '적용기술'].map(title => <th key={title} className="border border-white/10 bg-white/5 px-3 py-2 font-medium text-gray-300">{title}</th>)}</tr></thead>
                <tbody>{availableRows.map((row, index) => <tr key={index}>{[row.core, row.sub, row.detail, row.technology].map((value, column) => <td key={column} className="whitespace-pre-wrap break-words border border-white/10 px-3 py-2 text-gray-400">{value || '—'}</td>)}</tr>)}</tbody>
            </table>
        </div>}
    </section>;

    return <dialog ref={dialog} onCancel={event => { event.preventDefault(); onClose(); }}
        aria-labelledby={`${id}-title`} aria-describedby={`${id}-description`}
        className="w-[calc(100%_-_2rem)] max-w-3xl overflow-hidden rounded-xl border border-white/10 bg-gray-950 p-0 text-white shadow-2xl backdrop:bg-black/70">
        <form onSubmit={advance} noValidate className="flex max-h-[88vh] flex-col">
            <div className="flex items-start justify-between gap-3 border-b border-white/10 px-6 py-5">
                <div>
                    <h2 id={`${id}-title`} className="text-lg font-semibold">기능분석 작성 도우미</h2>
                    <p id={`${id}-description`} className="mt-1 text-sm text-gray-400">개요나 질문 답변으로 Claude·OpenAI에 HTML 기능분석(FAST) 보고서를 요청할 프롬프트를 만듭니다.</p>
                </div>
                <button type="button" onClick={onClose} className="rounded-lg px-3 py-1.5 text-sm text-gray-300 hover:bg-white/10 hover:text-white" aria-label="기능분석 작성 도우미 닫기">닫기</button>
            </div>

            <div className="min-h-0 space-y-6 overflow-y-auto px-6 py-5">
                {mode !== 'start' && <ol aria-label="작성 단계" className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                    {stepTitles.map((title, index) => <li key={title}
                        aria-current={currentStep === index ? 'step' : undefined}
                        className={`rounded-lg border px-3 py-2 ${currentStep === index ? 'border-primary-500/40 bg-primary-500/15 text-primary-200' : 'border-white/10 text-gray-500'}`}>
                        {index + 1}. {title}
                    </li>)}
                </ol>}
                <div>
                    <h3 ref={stepHeading} tabIndex={-1} className="text-base font-semibold outline-none">{heading}</h3>
                    <p className="mt-1 text-xs text-gray-400">{mode === 'start' ? '개요에 상세제품(서비스)설명이 있으면 질문 없이 바로 만들 수 있습니다.'
                        : isPreview ? '복사한 프롬프트를 Claude 또는 OpenAI에 붙여 넣으세요. 결과의 HTML 코드를 .html 파일로 저장하면 브라우저에서 열 수 있습니다.'
                            : mode === 'overview' ? '개요 내용을 그대로 넘깁니다. 아래 두 질문은 분석의 구조를 바꾸므로 알면 골라 주세요. 모르면 그대로 두면 됩니다.'
                                : '필수 항목은 반드시 입력해 주세요. 선택 항목을 모르면 비워 둘 수 있습니다.'}</p>
                </div>

                {error && <p ref={errorNotice} tabIndex={-1} role="alert" className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200 outline-none">{error}</p>}

                {mode === 'start' && <div className="grid gap-3 sm:grid-cols-2">
                    <button type="button" disabled={!overviewReady} onClick={() => { setMode('overview'); setOverviewPreview(false); setError(null); }}
                        className="rounded-lg border border-primary-500/30 bg-primary-500/10 p-4 text-left hover:bg-primary-500/20 disabled:cursor-not-allowed disabled:opacity-50">
                        <span className="block text-sm font-semibold text-white">개요로 바로 만들기</span>
                        <span className="mt-1 block text-xs text-gray-300">상세제품(서비스)설명·목표 고객·시장정의를 그대로 넘겨 질문 없이 만듭니다.</span>
                        <span role={overviewReady ? undefined : 'status'} className="mt-2 block text-xs text-gray-400">
                            {overviewLoad.status === 'loading' ? '개요를 불러오는 중...'
                                : overviewLoad.status === 'error' ? '개요를 불러오지 못했습니다. 질문에 답하며 만들 수 있습니다.'
                                    : overviewReady ? '추천 — 개요에 상세 설명이 있습니다.' : '개요의 상세제품(서비스)설명이 비어 있습니다. 개요 탭에서 먼저 작성해 주세요.'}
                        </span>
                    </button>
                    <button type="button" onClick={() => { setMode('questions'); setStepIndex(0); setError(null); }}
                        className="rounded-lg border border-white/10 p-4 text-left hover:bg-white/5">
                        <span className="block text-sm font-semibold text-white">질문에 답하며 만들기</span>
                        <span className="mt-1 block text-xs text-gray-300">제품·사용자, 현행 대안, 기능·제약을 3단계로 직접 적습니다.</span>
                    </button>
                </div>}

                {mode === 'overview' && !overviewPreview && overview && <div className="space-y-5">
                    <section aria-label="넘길 개요 내용" className="space-y-2 rounded-lg border border-white/10 p-4 text-sm">
                        {([['제품(서비스) 명', overview.productName], ['간단 설명', overview.description], ['목표 고객', overview.targetCustomer], ['시장정의', overview.marketDefinition]] as const).map(([label, value]) =>
                            <p key={label}><span className="text-gray-400">{label}: </span><span className="text-gray-100">{value.trim() || '(비어 있음 — 확인 필요로 넘깁니다)'}</span></p>)}
                        <div>
                            <p className="text-gray-400">상세제품(서비스)설명 ({overview.detailedDescription.trim().length.toLocaleString()}자)</p>
                            <p className="mt-1 max-h-40 overflow-y-auto whitespace-pre-wrap rounded-md bg-white/[0.03] p-3 text-xs leading-relaxed text-gray-300">{overview.detailedDescription.trim()}</p>
                        </div>
                    </section>

                    <fieldset className="space-y-2">
                        <legend className="text-sm font-medium text-gray-200">이 분석의 용도는? <span className="text-gray-500">(선택)</span></legend>
                        <div className="flex flex-wrap gap-3 text-sm text-gray-300">
                            {FUNCTION_ANALYSIS_PURPOSES.map(choice => <label key={choice.value} className="flex items-center gap-1.5">
                                <input type="radio" name={`${id}-purpose`} value={choice.value} checked={overviewOptions.purpose === choice.value} onChange={() => updateOption('purpose', choice.value)} />
                                {choice.label}
                            </label>)}
                        </div>
                        <p className="text-xs text-gray-500">분석 관점: {fastViewpointOf(overviewOptions.purpose)}</p>
                    </fieldset>

                    <fieldset className="space-y-2">
                        <legend className="text-sm font-medium text-gray-200">시스템이 스스로 판단·분류·자동결정을 하거나 안전과 관련된 기능이 있나요? <span className="text-gray-500">(선택)</span></legend>
                        <div className="flex flex-wrap gap-3 text-sm text-gray-300">
                            {FUNCTION_ANALYSIS_JUDGMENTS.map(choice => <label key={choice.value} className="flex items-center gap-1.5">
                                <input type="radio" name={`${id}-judgment`} value={choice.value} checked={overviewOptions.judgment === choice.value} onChange={() => updateOption('judgment', choice.value)} />
                                {choice.label}
                            </label>)}
                        </div>
                        <p className="text-xs text-gray-500">‘있다’를 고르면 해당 기능의 고장모드(FMEA) 초안을 함께 요청합니다.</p>
                    </fieldset>

                    {([['constraints', '지켜야 할 제약', '예: 의료 진단을 하지 않고, 개인 건강정보는 기기 밖으로 내보내지 않습니다.'], ['scope', '시험·상용 범위', '예: 시험 — 30명 4주 기록. 상용 — 병원 연계까지. 제외 — 처방.']] as const).map(([key, label, placeholder]) => <div key={key}>
                        <label htmlFor={`${id}-${key}`} className="block text-sm font-medium text-gray-200">{label} <span className="text-gray-500">(선택)</span></label>
                        <textarea id={`${id}-${key}`} rows={2} maxLength={OVERVIEW_OPTION_MAX_LENGTH} placeholder={placeholder} value={overviewOptions[key]}
                            onChange={event => updateOption(key, event.target.value)} className="input mt-2 block w-full resize-y" />
                    </div>)}

                    {existingRowsSection}
                </div>}

                {mode === 'questions' && !isPreview && <>
                    <div className="space-y-5">
                        {step.fields.map(field => <div key={field.key}>
                            <label htmlFor={`${id}-${field.key}`} className="block text-sm font-medium text-gray-200">
                                {field.label} <span className={field.required ? 'text-amber-300' : 'text-gray-500'}>{field.required ? '(필수)' : '(선택)'}</span>
                            </label>
                            <p id={`${id}-${field.key}-question`} className="mt-1 text-sm text-gray-300">{field.question}</p>
                            {field.key === 'productName' ? <input id={`${id}-${field.key}`} value={answers[field.key]} onChange={event => updateAnswer(field.key, event.target.value)}
                                required={field.required} maxLength={field.maxLength} placeholder={field.placeholder}
                                aria-describedby={`${id}-${field.key}-question ${id}-${field.key}-hint`} className="input mt-2 block w-full" />
                                : <textarea id={`${id}-${field.key}`} value={answers[field.key]} onChange={event => updateAnswer(field.key, event.target.value)}
                                    required={field.required} maxLength={field.maxLength} placeholder={field.placeholder} rows={3}
                                    aria-describedby={`${id}-${field.key}-question ${id}-${field.key}-hint`} className="input mt-2 block w-full resize-y" />}
                            <div className="mt-1 flex items-start justify-between gap-3 text-xs text-gray-500">
                                <p id={`${id}-${field.key}-hint`}>{field.hint}</p>
                                <span className="shrink-0 tabular-nums">{answers[field.key].length.toLocaleString()}/{field.maxLength.toLocaleString()}</span>
                            </div>
                        </div>)}
                    </div>

                    {stepIndex === FUNCTION_ANALYSIS_STEPS.length - 1 && existingRowsSection}
                </>}

                {isPreview && <div className="space-y-4">
                    <div className="rounded-lg border border-primary-500/20 bg-primary-500/5 p-3 text-sm text-gray-300">
                        <p>모델마다 분석 내용은 달라질 수 있습니다. 이 프롬프트는 맨 위에 중복을 묶은 WS-2 현행 기능표(엑셀 내려받기 버튼 포함)를 두고 7개 분석 절을 이어 쓴 HTML 보고서를 요청합니다.</p>
                        {mode === 'overview' && <p className="mt-2 text-xs text-gray-400">개요 내용이 프롬프트에 그대로 들어갑니다. 붙여 넣는 AI 서비스로 전송된다는 점을 확인해 주세요.</p>}
                        <p className="mt-2 text-xs text-gray-400">{includeExisting && availableRows.length > 0 ? `현재 WS-2 내용 ${availableRows.length}개 행이 포함되어 있습니다.` : '현재 WS-2 내용은 포함되지 않았습니다.'}</p>
                        <p className="mt-2 text-xs text-gray-400">프롬프트 길이 {prompt.length.toLocaleString()}자{prompt.length > LONG_PROMPT_CHARS ? ' — 길어서 일부 AI 채팅 창은 한 번에 받지 못할 수 있습니다. 파일로 첨부하는 방법도 있습니다.' : ''}</p>
                    </div>
                    <label className="block text-sm font-medium text-gray-200" htmlFor={`${id}-prompt`}>생성된 기능분석 프롬프트</label>
                    <textarea ref={promptField} id={`${id}-prompt`} readOnly value={prompt} rows={18} spellCheck={false} className="input block w-full resize-y font-mono text-xs leading-relaxed" />
                    <div className="flex flex-wrap gap-2">
                        <button type="button" onClick={() => void copyPrompt()} disabled={copyStatus === 'copying' || !prompt} className="btn-primary text-sm disabled:opacity-50">{copyStatus === 'copying' ? '복사 중...' : '프롬프트 복사'}</button>
                        <button type="button" onClick={selectPrompt} disabled={!prompt} className="btn-secondary text-sm disabled:opacity-50">전체 선택</button>
                    </div>
                    {copyStatus === 'copied' && <p role="status" className="text-sm text-emerald-300">프롬프트를 복사했습니다. Claude 또는 OpenAI에 붙여 넣어 주세요.</p>}
                    {copyStatus === 'manual' && <p role="alert" className="text-sm text-amber-300">자동 복사를 사용할 수 없습니다. ‘전체 선택’을 누른 뒤 Ctrl+C(또는 ⌘+C)로 복사해 주세요.</p>}
                    {copyStatus === 'selected' && <p role="status" className="text-sm text-gray-300">프롬프트 전체를 선택했습니다. Ctrl+C(또는 ⌘+C)로 복사해 주세요.</p>}
                    <a href={FUNCTION_ANALYSIS_SOURCE_URL} target="_blank" rel="noopener noreferrer" className="inline-block text-xs text-gray-400 underline hover:text-white">기능분석 방법 참고 자료</a>
                </div>}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 px-6 py-4">
                <p className="text-xs text-gray-500">답변은 이 페이지를 벗어나기 전까지 유지됩니다.</p>
                <div className="flex items-center gap-2">
                    {mode !== 'start' && <button type="button" disabled={copyStatus === 'copying'} onClick={goBack} className="btn-secondary text-sm disabled:opacity-50">
                        {isPreview ? (mode === 'overview' ? '선택 수정' : '답변 수정') : '이전'}
                    </button>}
                    {mode !== 'start' && !isPreview && <button type="submit" className="btn-primary text-sm">
                        {mode === 'overview' || stepIndex === FUNCTION_ANALYSIS_STEPS.length - 1 ? '프롬프트 만들기' : '다음'}
                    </button>}
                </div>
            </div>
        </form>
    </dialog>;
}
