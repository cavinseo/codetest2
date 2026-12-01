'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import ProductAttributesTable from '@/components/project/ProductAttributesTable';
import SpecTable from '@/components/project/SpecTable';
import RequirementsTable from '@/components/project/RequirementsTable';
import QFDMatrix from '@/components/project/QFDMatrix';
import ThemeToggle from '@/components/ThemeToggle';
import WorksheetComments from '@/components/project/WorksheetComments';
import WorksheetImageExport from '@/components/project/WorksheetImageExport';
import WorksheetExcelDownload from '@/components/project/WorksheetExcelDownload';
import MentorWorksheetAnalysis from '@/components/project/MentorWorksheetAnalysis';
import ProductOverviewFields from '@/components/project/ProductOverviewFields';
import ProductOverviewDetailEditor from '@/components/project/ProductOverviewDetailEditor';
import ProductOverviewContent from '@/components/project/ProductOverviewContent';
import type { ProductOverview } from '@/lib/product-overview';
import { HEADER_TOAST_SLOT_ID } from '@/components/HeaderToast';
import KanoManager from '@/components/project/KanoManager';
import SalesTable from '@/components/project/SalesTable';
import FitnessMatrix from '@/components/project/FitnessMatrix';
import ImprovementsTable from '@/components/project/ImprovementsTable';
import TargetSpecTable from '@/components/project/TargetSpecTable';
import TechRoadmapTable from '@/components/project/TechRoadmapTable';
import TechTreeTable from '@/components/project/TechTreeTable';
import AssetsTable from '@/components/project/AssetsTable';
import FundingTable from '@/components/project/FundingTable';
import KanoSatisfactionGraph from '@/components/project/KanoSatisfactionGraph';
import KanoAggregationTable from '@/components/project/KanoAggregationTable';
import KanoBriefAnalysisDialog, { toKanoBriefRows } from '@/components/project/KanoBriefAnalysisDialog';
import { useRouter } from 'next/navigation';
import { isProjectWriteRole } from '@/lib/project-roles';
import { useProjectOverviewEditor } from '@/components/project/useProjectOverviewEditor';
import { UNSAVED_WORKSHEET_MESSAGE, WorksheetDirtyContext } from '@/components/project/useUnsavedWorksheet';
import { isKanoAnalysisWorksheet } from '@/lib/kano-analysis-access';

interface ProjectData extends ProductOverview {
    id: string;
    name: string;
    companyName?: string;
    description?: string;
    detailedDescription?: string;
    businessPlanFile?: string;
    ownerName?: string | null;
    createdAt: string;
    memberCount: number;
    role: string;
}

interface WorksheetCompletenessItem {
    key: string;
    title: string;
    required: boolean;
    status: 'EMPTY' | 'IN_PROGRESS' | 'COMPLETE';
    percent: number;
    worksheetKey: string;
    nextStep: string;
}

interface WorksheetCompleteness {
    status: 'IN_PROGRESS' | 'REPORT_READY';
    percent: number;
    requiredComplete: boolean;
    completedRequired: number;
    totalRequired: number;
    items: WorksheetCompletenessItem[];
    blockers: WorksheetCompletenessItem[];
    nextAction: WorksheetCompletenessItem | null;
}

export default function ProjectDetailPage() {
    return <ProjectDetailWorkspace initialTab="overview" />;
}

export function ProjectDetailWorkspace({ initialTab }: { initialTab: string }) {
    const params = useParams();
    const projectId = params.id as string;
    const [activeTab, setActiveTab] = useState(initialTab);
    const mentorAnalysisDirty = useRef(false);
    const setMentorAnalysisDirty = useCallback((dirty: boolean) => { mentorAnalysisDirty.current = dirty; }, []);
    const qfdDirty = useRef(false);
    const setQfdDirty = useCallback((dirty: boolean) => { qfdDirty.current = dirty; }, []);
    // 나머지 워크시트 표는 useUnsavedWorksheet 가 이 통로로 편집 상태를 알린다.
    const dirtyWorksheets = useRef(new Set<string>());
    const setWorksheetDirty = useCallback((reporterId: string, dirty: boolean) => {
        if (dirty) dirtyWorksheets.current.add(reporterId);
        else dirtyWorksheets.current.delete(reporterId);
    }, []);
    const changeTab = (next: string) => {
        if (next === activeTab) return;
        if (mentorAnalysisDirty.current && !window.confirm('저장하지 않은 멘토 분석이 있습니다. 저장하지 않고 이동할까요?')) return;
        if (qfdDirty.current && !window.confirm('저장 중이거나 저장하지 못한 관계 강도가 있습니다. 저장하지 않고 이동할까요?')) return;
        if (dirtyWorksheets.current.size > 0 && !window.confirm(UNSAVED_WORKSHEET_MESSAGE)) return;
        setActiveTab(next);
    };
    const [project, setProject] = useState<ProjectData | null>(null);
    const [reqCount, setReqCount] = useState(0);
    const [kanoCount, setKanoCount] = useState(0);
    const [kanoAccess, setKanoAccess] = useState({ projectId: '', canRead: false, canEdit: false });
    const canReadKanoAnalysis = kanoAccess.projectId === projectId && kanoAccess.canRead;
    const canEditKanoAnalysis = kanoAccess.projectId === projectId && kanoAccess.canEdit;
    const [specCount, setSpecCount] = useState(0);
    const [kanoAnalysis, setKanoAnalysis] = useState<any>(null);
    const [kanoRequirements, setKanoRequirements] = useState<any[]>([]);
    const [isKanoAnalysisLoading, setIsKanoAnalysisLoading] = useState(false);
    const [kanoAnalysisError, setKanoAnalysisError] = useState('');
    const [kanoAnalysisReload, setKanoAnalysisReload] = useState(0);
    const [worksheetCompleteness, setWorksheetCompleteness] = useState<WorksheetCompleteness | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [loadError, setLoadError] = useState('');
    const {
        overviewForm, setOverviewForm, isOverviewEditing, setIsOverviewEditing, isOverviewSaving,
        isProductImageReading, setIsProductImageReading, isOverviewFileReading, overviewError, setOverviewError,
        overviewAutoFillNotice, projectBusinessPlanFile, formBusinessPlanFile, setOverviewRevision,
        handleOverviewCancel, handleOverviewFileSelect, handleTemplateDownload, handleOverviewFileRemove, handleOverviewSave,
    } = useProjectOverviewEditor(projectId, project, setProject);

    useEffect(() => {
        let active = true;
        async function loadData() {
            setIsLoading(true); setLoadError(''); setProject(null);
            setKanoAccess({ projectId, canRead: false, canEdit: false });
            // 서로 기다릴 이유가 없는 요청 다섯 개를 한꺼번에 보낸다. 예전에는 하나씩 차례로 보내
            // 첫 화면이 왕복 다섯 번만큼 늦게 떴다(2026-10-25 코드 리뷰 L5). 개요만 필수이고, 나머지
            // (목록의 멤버 수, 워크시트별 건수)는 실패해도 기본값으로 화면을 띄운다.
            const optional = (url: string) => fetch(url)
                .then((res) => (res.ok ? res.json() : null))
                .catch(() => null);
            const projectsRequest = optional('/api/projects');
            const requirementsRequest = optional(`/api/projects/${projectId}/requirements`);
            // 설문 진행 건수는 분석 열람 권한 없이도 확인할 수 있어야 하므로 요약 보기로 묻는다.
            const kanoAnalysisRequest = optional(`/api/projects/${projectId}/kano/analysis?view=summary`);
            const specRequest = optional(`/api/projects/${projectId}/spec`);
            try {
                const overviewRes = await fetch(`/api/projects/${projectId}/overview`);
                if (!overviewRes.ok) {
                    throw new Error(overviewRes.status === 403 ? '이 프로젝트에 접근할 권한이 없습니다. 멘토는 현재 배정된 멘티의 프로젝트만 열람·수정할 수 있습니다.'
                        : overviewRes.status === 401 ? '로그인이 필요합니다.' : '프로젝트를 불러오지 못했습니다. 다시 시도해 주세요.');
                }
                const [overviewData, projData, reqData, kanoAnalysisData, specData] = await Promise.all([
                    overviewRes.json(), projectsRequest, requirementsRequest, kanoAnalysisRequest, specRequest,
                ]);
                // 그사이 다른 프로젝트로 넘어갔으면 늦게 온 응답으로 화면을 덮지 않는다.
                if (!active) return;

                // 목록의 항목(멤버 수 등)을 먼저 넣고, 개요의 최신 값으로 덮는다.
                const found = projData?.projects?.find((p: any) => p.id === projectId);
                if (found) setProject(found);
                setOverviewRevision(typeof overviewData.revision === 'string' ? overviewData.revision : null);
                setWorksheetCompleteness(overviewData.worksheetCompleteness || null);
                if (overviewData.project) {
                    setProject((current) => ({
                        id: overviewData.project.id,
                        name: overviewData.project.name,
                        companyName: overviewData.project.companyName || '',
                        description: overviewData.project.description || '',
                        detailedDescription: overviewData.project.detailedDescription || '',
                        businessPlanFile: overviewData.project.businessPlanFile || '',
                        ownerName: overviewData.project.ownerName ?? null,
                        productName: overviewData.project.productName,
                        relatedImages: overviewData.project.relatedImages,
                        productImageDataUrl: overviewData.project.productImageDataUrl,
                        productImageWidthPx: overviewData.project.productImageWidthPx,
                        productImageHeightPx: overviewData.project.productImageHeightPx,
                        marketDefinition: overviewData.project.marketDefinition,
                        targetCustomer: overviewData.project.targetCustomer,
                        additionalMarketData: overviewData.project.additionalMarketData,
                        includeAdditionalMarketDataInReport: overviewData.project.includeAdditionalMarketDataInReport,
                        createdAt: overviewData.project.createdAt,
                        memberCount: current?.memberCount ?? 1,
                        role: overviewData.project.role || current?.role || 'COACH',
                    }));
                }

                if (reqData) setReqCount((reqData.requirements || []).length);
                if (kanoAnalysisData) {
                    setKanoCount(kanoAnalysisData.totalResponses || 0);
                    setKanoAccess({ projectId, canRead: kanoAnalysisData.canRead === true, canEdit: kanoAnalysisData.canEdit === true });
                }
                if (specData) setSpecCount(specData.specFunctions?.length || 0);
            } catch (error) {
                if (!active) return;
                setProject(null);
                setLoadError(error instanceof Error ? error.message : '프로젝트를 불러오지 못했습니다.');
            } finally {
                if (active) setIsLoading(false);
            }
        }
        loadData();
        return () => { active = false; };
        // setOverviewRevision 은 훅의 useState 세터라 바뀌지 않는다. 프로젝트가 바뀔 때만 다시 불러온다.
    }, [projectId, setOverviewRevision]);

    useEffect(() => {
        if (activeTab !== 'kano-aggregation' || !canReadKanoAnalysis) return;
        const controller = new AbortController();
        setIsKanoAnalysisLoading(true);
        setKanoAnalysisError('');
        async function loadAnalysis() {
            try {
                const options = { signal: controller.signal, cache: 'no-store' as const };
                const [analysisResponse, requirementsResponse] = await Promise.all([
                    fetch(`/api/projects/${projectId}/kano/analysis`, options),
                    fetch(`/api/projects/${projectId}/requirements`, options),
                ]);
                if (!analysisResponse.ok || !requirementsResponse.ok) throw new Error('분석 결과를 불러오지 못했습니다. 다시 시도해 주세요.');
                const [analysis, requirements] = await Promise.all([analysisResponse.json(), requirementsResponse.json()]);
                if (controller.signal.aborted) return;
                setKanoAnalysis(analysis);
                setKanoRequirements(requirements.requirements || []);
                setKanoCount(analysis.totalResponses || 0);
                setReqCount((requirements.requirements || []).length);
            } catch (error) {
                if (!controller.signal.aborted) setKanoAnalysisError(error instanceof Error ? error.message : '분석 결과를 불러오지 못했습니다.');
            } finally {
                if (!controller.signal.aborted) setIsKanoAnalysisLoading(false);
            }
        }
        void loadAnalysis();
        return () => controller.abort();
    }, [activeTab, projectId, kanoAnalysisReload, canReadKanoAnalysis]);

    const iconSvg = (d: string) => <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d={d} /></svg>;

    const tabs = [
        { id: 'overview', name: '개요', icon: iconSvg('M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zm10 0a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zm10 0a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z') },
        { id: 'sales', name: '[WS-1] 자사매출추정표', icon: iconSvg('M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z') },
        { id: 'spec', name: '[WS-2] AS-IS 스펙표', icon: iconSvg('M19.428 15.428a2 2 0 00-1.022-.547l-2.387-.477a6 6 0 00-3.86.517l-.318.158a6 6 0 01-3.86.517L6.05 15.21a2 2 0 00-1.806.547M8 4h8l-1 1v5.172a2 2 0 00.586 1.414l5 5c1.26 1.26.367 3.414-1.415 3.414H4.828c-1.782 0-2.674-2.154-1.414-3.414l5-5A2 2 0 009 10.172V5L8 4z') },
        { id: 'attributes', name: '[WS-3] 제품속성서', icon: iconSvg('M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z') },
        { id: 'fitness', name: '[WS-4] 제품속성적합도', icon: iconSvg('M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z') },
        { id: 'requirements', name: '[WS-5] 고객요구사항도출표', icon: iconSvg('M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2') },
        { id: 'kano', name: '[WS-6] KANO 질문지', icon: iconSvg('M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z') },
        { id: 'kano-aggregation', name: '[WS-7] TIMKO/만족계수 그래프', icon: iconSvg('M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10') },
        { id: 'qfd', name: '[WS-9] QFD', icon: iconSvg('M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1') },
        { id: 'tech-tree', name: '[WS-10] 기능기술체계도', icon: iconSvg('M19.428 15.428a2 2 0 00-1.022-.547l-2.387-.477a6 6 0 00-3.86.517l-.318.158a6 6 0 01-3.86.517L6.05 15.21a2 2 0 00-1.806.547M8 4h8l-1 1v5.172a2 2 0 00.586 1.414l5 5c1.26 1.26.367 3.414-1.415 3.414H4.828c-1.782 0-2.674-2.154-1.414-3.414l5-5A2 2 0 009 10.172V5L8 4z') },
        { id: 'improvements', name: '[WS-11] 개선포인트도출', icon: iconSvg('M13 10V3L4 14h7v7l9-11h-7z') },
        { id: 'target-spec', name: '[WS-12] 최종목표스펙도출', icon: iconSvg('M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z') },
        { id: 'tech-roadmap', name: '[WS-13] 향후목표고객LIST', icon: iconSvg('M9 20l-5.447-2.724A1 1 0 013 16.382V5.618a1 1 0 011.447-.894L9 7m0 13l6-3m-6 3V7m6 10l4.553 2.276A1 1 0 0021 18.382V7.618a1 1 0 00-.553-.894L15 4m0 13V4m0 0L9 7') },
        { id: 'assets', name: '[WS-14] 핵심자산 및 보완자산 도출표', icon: iconSvg('M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4') },
        { id: 'funding-plan', name: '[WS-15] 자금소요계획표', icon: iconSvg('M9 7h6m0 10v-3m-3 3h.01M9 17h.01M9 14h.01M12 14h.01M15 11h.01M12 11h.01M9 11h.01M7 21h10a2 2 0 002-2V5a2 2 0 00-2-2H7a2 2 0 00-2 2v14a2 2 0 002 2z') },
        { id: 'funding-source', name: '[WS-16] 자금조달계획표', icon: iconSvg('M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8V7m0 10v-1') },
        { id: 'import', name: '가져오기', icon: iconSvg('M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4') },
    ];

    const quickStartSteps = [
        {
            step: 1,
            title: '엑셀 파일 가져오기',
            desc: '기존 엑셀 파일의 데이터를 자동으로 가져옵니다',
            tab: 'import',
            active: true,
            gradient: 'from-blue-500/20 to-cyan-500/20',
        },
        {
            step: 2,
            title: 'AS-IS 스펙표 작성',
            desc: 'FAST 분석 기반으로 제품/서비스 기능을 구조화합니다',
            tab: 'spec',
            active: true,
            gradient: 'from-cyan-500/20 to-blue-500/20',
        },
        {
            step: 3,
            title: '제품 속성 정의',
            desc: '제품의 주요 속성과 목표값을 정의합니다',
            tab: 'attributes',
            active: true,
            gradient: 'from-blue-500/20 to-purple-500/20',
        },
        {
            step: 4,
            title: '속성 적합도 분석',
            desc: '각 속성의 중요도와 현재/목표 수준을 분석합니다',
            tab: 'fitness',
            active: true,
            gradient: 'from-purple-500/20 to-pink-500/20',
        },
        {
            step: 5,
            title: '고객 요구사항 입력',
            desc: '제품의 고객 요구사항을 카테고리별로 정리합니다',
            tab: 'requirements',
            active: true,
            gradient: 'from-pink-500/20 to-rose-500/20',
        },
        {
            step: 6,
            title: 'Kano 설문 생성',
            desc: '요구사항을 기반으로 Kano 설문을 자동 생성합니다',
            tab: 'kano',
            active: true,
            gradient: 'from-rose-500/20 to-orange-500/20',
        },
    ];

    const router = useRouter();

    // 개요뿐 아니라 모든 워크시트 탭의 편집 권한을 정한다.
    const canWriteProject = project !== null && isProjectWriteRole(project.role);
    const tabComponents: Record<string, React.ReactNode> = {
        attributes: <ProductAttributesTable projectId={projectId} />,
        spec: <SpecTable projectId={projectId} onSaved={() => changeTab('attributes')} />,
        requirements: <RequirementsTable projectId={projectId} />,
        qfd: <QFDMatrix projectId={projectId} onDirtyChange={setQfdDirty} readOnly={!canWriteProject} />,
        kano: <KanoManager projectId={projectId} />,
        sales: <SalesTable projectId={projectId} onSaved={() => changeTab('spec')} />,
        fitness: <FitnessMatrix projectId={projectId} />,
        improvements: <ImprovementsTable projectId={projectId} />,
        'target-spec': <TargetSpecTable projectId={projectId} />,
        'tech-roadmap': <TechRoadmapTable projectId={projectId} />,
        'tech-tree': <TechTreeTable projectId={projectId} />,
        'assets': <AssetsTable projectId={projectId} />,
        'funding-plan': <FundingTable projectId={projectId} mode="plan" />,
        'funding-source': <FundingTable projectId={projectId} mode="source" />,
        'kano-aggregation': isKanoAnalysisLoading ? (
            <p role="status" className="card py-10 text-center text-gray-500">분석 결과를 불러오는 중입니다.</p>
        ) : kanoAnalysisError ? (
            <div className="card space-y-3 py-10 text-center">
                <p role="alert" className="text-red-500">{kanoAnalysisError}</p>
                <button type="button" className="btn-secondary" onClick={() => setKanoAnalysisReload(value => value + 1)}>분석 다시 불러오기</button>
            </div>
        ) : kanoAnalysis ? (
            <div className="space-y-6">
                {(() => {
                    const analysis = kanoAnalysis.requirements.map((r: any) => ({
                        ...r,
                        requirementName: kanoRequirements.find((req: any) => req.id === r.requirementId)?.requirement
                    }));

                    return (
                        <>
                            {/* 간략분석결과는 그래프 아래 집계표까지 내려가지 않아도 열 수 있게 제목줄에 둔다. */}
                            <div className="flex flex-wrap items-center gap-3">
                                <h2 className="text-2xl font-display font-bold text-white">TIMKO/만족계수 그래프</h2>
                                <KanoBriefAnalysisDialog rows={toKanoBriefRows(analysis)} questionable={kanoAnalysis.questionable} />
                            </div>
                            <KanoSatisfactionGraph analysis={analysis} />
                            <KanoAggregationTable
                                projectId={canEditKanoAnalysis ? projectId : undefined}
                                onWeightsSaved={async () => {
                                    const res = await fetch(`/api/projects/${projectId}/kano/analysis`);
                                    if (res.ok) setKanoAnalysis(await res.json());
                                }}
                                analysis={analysis}
                                questionable={kanoAnalysis.questionable}
                            />
                        </>
                    );
                })()}
            </div>
        ) : (
            <div className="card text-center py-20 text-gray-500">Kano 분석 데이터가 없습니다.</div>
        ),
    };

    const renderTabContent = (tabId: string) => {
        if (isKanoAnalysisWorksheet(tabId) && !canReadKanoAnalysis) {
            return <p role="alert" className="card text-center">Kano 분석은 프로젝트 멘티와 담당 멘토·관리자만 열람할 수 있습니다.</p>;
        }
        if (tabComponents[tabId]) {
            return (
                <WorksheetImageExport key={tabId} title={tabs.find(tab => tab.id === tabId)?.name ?? tabId} projectId={projectId} worksheetId={tabId}>
                    <WorksheetDirtyContext.Provider value={setWorksheetDirty}>
                        <fieldset disabled={!canWriteProject && tabId !== 'qfd'} className="min-w-0 animate-fade-in">{tabComponents[tabId]}</fieldset>
                    </WorksheetDirtyContext.Provider>
                </WorksheetImageExport>
            );
        }

        const tabMeta: Record<string, { icon: React.ReactNode; title: string; desc: string; link: string; linkText: string }> = {
            import: {
                icon: <svg className="w-8 h-8 text-amber-400" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" /></svg>,
                title: '엑셀 파일 가져오기',
                desc: '전용 페이지에서 파일을 업로드하고 마이그레이션을 진행하세요',
                link: `/project/${projectId}/import`,
                linkText: '업로드 페이지로 이동',
            },
            settings: {
                icon: <svg className="w-8 h-8 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.066 2.573c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.573 1.066c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.066-2.573c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /></svg>,
                title: '프로젝트 설정',
                desc: '프로젝트를 설정하고 팀원을 관리하세요',
                link: `/project/${projectId}/settings`,
                linkText: '설정 페이지로 이동',
            },
        };

        const meta = tabMeta[tabId];
        if (!meta) return null;

        return (
            <div className="card max-w-lg mx-auto text-center py-16 animate-fade-in">
                <div className="w-16 h-16 mx-auto rounded-2xl bg-white/[0.04] border border-white/[0.08] flex items-center justify-center mb-6">
                    {meta.icon}
                </div>
                <h2 className="text-2xl font-display font-bold text-white mb-3">{meta.title}</h2>
                <p className="text-gray-400 mb-8 text-sm">{meta.desc}</p>
                <Link href={meta.link} className="btn-primary inline-flex items-center gap-2">
                    {meta.linkText}
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14 5l7 7m0 0l-7 7m7-7H3" /></svg>
                </Link>
            </div>
        );
    };

    if (loadError) return <div className="min-h-screen space-y-4 bg-surface-900 p-12">
        <p role="alert" className="text-rose-300">{loadError}</p>
        <Link href="/dashboard" className="btn-secondary inline-block">대시보드로</Link>
    </div>;

    if (isLoading || !project) {
        return (
            <div className="min-h-screen bg-surface-900 flex items-center justify-center">
                <div className="text-center">
                    <div className="animate-spin h-8 w-8 border-2 border-primary-500 border-t-transparent rounded-full mx-auto mb-4" />
                    <p className="text-gray-400">프로젝트 로딩 중...</p>
                </div>
            </div>
        );
    }


    const displayedBusinessPlanFile = isOverviewEditing ? formBusinessPlanFile : projectBusinessPlanFile;

    return (
        <div className="min-h-screen bg-surface-900 bg-grid relative">
            <div className="bg-orb w-[400px] h-[400px] bg-primary-600/50 top-[-200px] right-[10%] opacity-10" />

            {/* Header */}
            <header className="relative z-10 glass border-b border-white/[0.06] rounded-none">
                <div className="mx-auto w-full max-w-[1800px] px-3 py-4 sm:px-4 lg:px-6 2xl:px-8">
                    <div className="flex items-center justify-between">
                        <div className="flex items-center gap-4">
                            <Link href="/dashboard" className="btn-ghost text-sm flex items-center gap-1">
                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" /></svg>
                                대시보드
                            </Link>
                            <div className="w-px h-6 bg-white/10" />
                            <div>
                                <h1 className="text-xl font-display font-bold text-white">{project.name}</h1>
                                {/* 설명은 길고 마크다운 기호가 그대로 보여 상단을 덮었다. 설명은 개요 탭에서만 보이고 여기는 누구의 프로젝트인지만 밝힌다. */}
                                {project.ownerName && <p className="text-xs text-gray-500 mt-0.5">멘티 {project.ownerName}</p>}
                            </div>
                        </div>
                        <div className="flex items-center gap-3">
                            {/* 저장·오류 알림이 portal 로 이 자리에 들어온다. 버튼과 같은
                                flex 흐름이라 가리지 않고 gap 만큼 떨어져 보인다.
                                display:contents 라 알림이 없을 때는 상자를 만들지 않는다 —
                                빈 div 를 두면 gap-3 이 그대로 남아 버튼이 늘 밀린다. */}
                            <div id={HEADER_TOAST_SLOT_ID} className="contents" />
                            <Link href={`/project/${projectId}/report`} className="btn-secondary text-sm">
                                결과보고서
                            </Link>
                            <WorksheetExcelDownload projectId={projectId} />
                            {['OWNER', 'ADMIN'].includes(project.role) && <Link href={`/project/${projectId}/settings`} className="btn-secondary text-sm">
                                팀원 초대
                            </Link>}
                            {canWriteProject && <Link href={`/project/${projectId}/settings`} className="btn-secondary text-sm">
                                설정
                            </Link>}
                            <ThemeToggle />
                        </div>
                    </div>
                </div>
            </header>

            {/* Tab Navigation */}
            <div className="relative z-10 border-b border-white/[0.06] bg-surface-900/80 backdrop-blur-sm">
                <div className="mx-auto w-full max-w-[1800px] px-3 sm:px-4 lg:px-6 2xl:px-8">
                    <nav className="flex gap-1 py-2 overflow-x-auto">
                        {tabs.filter(tab => (canWriteProject || tab.id !== 'import') && (canReadKanoAnalysis || !isKanoAnalysisWorksheet(tab.id))).map((tab) => (
                            <button
                                key={tab.id}
                                onClick={() => changeTab(tab.id)}
                                className={activeTab === tab.id ? 'nav-tab-active' : 'nav-tab'}
                            >
                                <span className="flex items-center gap-2">
                                    {tab.icon}
                                    {tab.name}
                                </span>
                            </button>
                        ))}
                    </nav>
                </div>
            </div>

            {/* Main Content */}
            <main className="relative z-10 mx-auto w-full max-w-[1800px] px-3 py-8 sm:px-4 lg:px-6 2xl:px-8 page-enter">
                {activeTab === 'overview' && (
                    <div className="space-y-8 animate-fade-in">
                        <div className="card">
                            <div className="flex items-start justify-between gap-4 mb-6">
                                <div>
                                    <p className="text-xs font-semibold uppercase tracking-wider text-primary-300 mb-2">Product Overview</p>
                                    <h2 className="text-xl font-display font-bold text-white">제품개요</h2>
                                </div>
                                <div className="flex items-center gap-2">
                                    {isOverviewEditing ? (
                                        <>
                                            <button type="button" onClick={handleOverviewCancel} disabled={isOverviewSaving || isProductImageReading} className="btn-secondary text-xs">취소</button>
                                            <button type="button" onClick={handleOverviewSave} disabled={isOverviewSaving || isOverviewFileReading || isProductImageReading} className="btn-primary text-xs">
                                                {isOverviewSaving ? '저장 중...' : isOverviewFileReading ? '파일 읽는 중...' : '저장'}
                                            </button>
                                        </>
                                    ) : (
                                        canWriteProject && (
                                            <button type="button" onClick={() => { setOverviewError(''); setIsOverviewEditing(true); }} className="btn-secondary text-xs">수정</button>
                                        )
                                    )}
                                </div>
                            </div>

                            {overviewError && (
                                <div className="mb-4 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">
                                    {overviewError}
                                </div>
                            )}

                            {overviewAutoFillNotice && (
                                <div className="mb-4 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
                                    {overviewAutoFillNotice}
                                </div>
                            )}

                            {isOverviewEditing && (
                                <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary-500/25 bg-primary-500/10 px-4 py-3">
                                    <p className="text-xs text-primary-200">
                                        엑셀 양식에 프로젝트명 · 간단 설명 · 고객 정의 · 고객 문제 정의 · 핵심 기능을 적어
                                        올리면 아래 칸이 자동으로 채워집니다.
                                    </p>
                                    <button
                                        type="button"
                                        onClick={handleTemplateDownload}
                                        className="btn-secondary flex-shrink-0 text-xs"
                                    >
                                        양식 다운로드
                                    </button>
                                </div>
                            )}

                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                                {/* 누구의 어떤 프로젝트인지(기업명·프로젝트명) → 한 줄 요약(간단 설명) → 제품·시장·고객 → 상세 설명 순으로
                                    읽히게 둔다. 제품명은 시장정의 옆에 두면 그 높이만큼 늘어나 빈칸이 커지므로 자기 줄을 쓴다. */}
                                <div className="rounded-lg border border-white/[0.08] bg-white/[0.03] p-4">
                                    <p className="text-xs text-gray-500 mb-2">기업명(창업자)</p>
                                    {isOverviewEditing ? (
                                        <input
                                            type="text"
                                            aria-label="기업명(창업자)"
                                            value={overviewForm.companyName}
                                            onChange={(event) => setOverviewForm({ ...overviewForm, companyName: event.target.value })}
                                            maxLength={300}
                                            className="w-full rounded-md border border-white/[0.08] bg-gray-950 px-3 py-2 text-sm text-white outline-none focus:border-primary-500"
                                        />
                                    ) : (
                                        <p className="text-sm font-semibold text-white whitespace-pre-wrap">{project.companyName || '입력된 기업명(창업자)이 없습니다.'}</p>
                                    )}
                                </div>
                                <div className="rounded-lg border border-white/[0.08] bg-white/[0.03] p-4">
                                    <p className="text-xs text-gray-500 mb-2">프로젝트명</p>
                                    {isOverviewEditing ? (
                                        <input
                                            type="text"
                                            value={overviewForm.name}
                                            onChange={(event) => setOverviewForm({ ...overviewForm, name: event.target.value })}
                                            className="w-full rounded-md border border-white/[0.08] bg-gray-950 px-3 py-2 text-sm text-white outline-none focus:border-primary-500"
                                        />
                                    ) : (
                                        <p className="text-sm font-semibold text-white whitespace-pre-wrap">{project.name}</p>
                                    )}
                                </div>
                                <div className="rounded-lg border border-white/[0.08] bg-white/[0.03] p-4 lg:col-span-2">
                                    <p className="text-xs text-gray-500 mb-2">간단 설명</p>
                                    {isOverviewEditing ? (
                                        <textarea
                                            value={overviewForm.description}
                                            onChange={(event) => setOverviewForm({ ...overviewForm, description: event.target.value })}
                                            rows={3}
                                            className="w-full resize-y rounded-md border border-white/[0.08] bg-gray-950 px-3 py-2 text-sm leading-6 text-white outline-none focus:border-primary-500"
                                        />
                                    ) : (
                                        <p className="text-sm leading-6 text-white whitespace-pre-wrap">{project.description || '입력된 간단 설명이 없습니다.'}</p>
                                    )}
                                </div>
                                <div className="lg:col-span-2"><ProductOverviewFields value={isOverviewEditing ? overviewForm : project} editing={isOverviewEditing} disabled={isOverviewSaving || isProductImageReading} onChange={patch => setOverviewForm(current => ({ ...current, ...patch }))} onBusy={setIsProductImageReading} onError={setOverviewError} /></div>
                                <div className="rounded-lg border border-white/[0.08] bg-white/[0.03] p-4 lg:col-span-2">
                                    <p className="text-xs text-gray-500 mb-2">사업계획 파일</p>
                                    {isOverviewEditing ? (
                                        <div className="space-y-3">
                                            <div className="min-w-0 text-sm text-white">
                                                {displayedBusinessPlanFile ? (
                                                    displayedBusinessPlanFile.dataUrl ? (
                                                        <a
                                                            href={displayedBusinessPlanFile.dataUrl}
                                                            download={displayedBusinessPlanFile.fileName}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            className="text-primary-300 hover:text-primary-200 underline break-all"
                                                        >
                                                            {displayedBusinessPlanFile.fileName} 열기
                                                        </a>
                                                    ) : (
                                                        <span className="break-all">{displayedBusinessPlanFile.displayValue}</span>
                                                    )
                                                ) : (
                                                    <span className="text-gray-500">등록된 파일 없음</span>
                                                )}
                                            </div>
                                            <div className="flex flex-wrap items-center gap-2">
                                                <label className="btn-secondary cursor-pointer text-xs">
                                                    {displayedBusinessPlanFile ? '파일 교체' : '파일 선택'}
                                                    <input
                                                        type="file"
                                                        accept=".pdf,.doc,.docx,.txt,.xlsx,.xls"
                                                        className="hidden"
                                                        onChange={handleOverviewFileSelect}
                                                        disabled={isOverviewSaving || isOverviewFileReading}
                                                    />
                                                </label>
                                                {displayedBusinessPlanFile && (
                                                    <button
                                                        type="button"
                                                        onClick={handleOverviewFileRemove}
                                                        disabled={isOverviewSaving}
                                                        className="text-xs text-rose-300 hover:text-rose-200 disabled:opacity-50"
                                                    >
                                                        삭제
                                                    </button>
                                                )}
                                            </div>
                                            <p className="text-xs text-gray-500">
                                                PDF, DOC, DOCX, TXT, XLSX, XLS · 최대 10MB
                                                <br />
                                                엑셀 양식을 올리면 개요 칸이 자동으로 채워집니다.
                                            </p>
                                        </div>
                                    ) : (
                                        displayedBusinessPlanFile ? (
                                            displayedBusinessPlanFile.dataUrl ? (
                                                <a
                                                    href={displayedBusinessPlanFile.dataUrl}
                                                    download={displayedBusinessPlanFile.fileName}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="text-sm text-primary-300 hover:text-primary-200 underline break-all"
                                                >
                                                    {displayedBusinessPlanFile.fileName} 열기
                                                </a>
                                            ) : (
                                                <p className="text-sm text-white break-all">{displayedBusinessPlanFile.displayValue}</p>
                                            )
                                        ) : (
                                            <p className="text-sm text-gray-500">등록된 파일 없음</p>
                                        )
                                    )}
                                </div>
                                <div className="rounded-lg border border-white/[0.08] bg-white/[0.03] p-4 lg:col-span-2">
                                    <p className="text-xs text-gray-500 mb-2">상세제품(서비스)설명</p>
                                    {isOverviewEditing ? (
                                        <ProductOverviewDetailEditor
                                            value={overviewForm.detailedDescription}
                                            onChange={detailedDescription => setOverviewForm(current => ({ ...current, detailedDescription }))}
                                            disabled={isOverviewSaving}
                                        />
                                    ) : (
                                        <ProductOverviewContent value={project.detailedDescription} emptyMessage="입력된 상세제품(서비스)설명이 없습니다." />
                                    )}
                                </div>
                                <section aria-labelledby="additional-market-data-title" className="rounded-lg border border-white/[0.08] bg-white/[0.03] p-4 lg:col-span-2">
                                    <h3 id="additional-market-data-title" className="mb-2 text-sm font-semibold text-gray-300">추가 시장 자료</h3>
                                    {isOverviewEditing ? (
                                        <>
                                        <label className="mb-3 flex items-center gap-2 text-sm text-gray-300">
                                            <input type="checkbox" checked={Boolean(overviewForm.includeAdditionalMarketDataInReport)} disabled={isOverviewSaving}
                                                onChange={event => setOverviewForm(current => ({ ...current, includeAdditionalMarketDataInReport: event.target.checked }))} />
                                            결과보고서에 반영
                                        </label>
                                        <ProductOverviewDetailEditor label="추가 시장 자료" maxLength={20_000}
                                            value={overviewForm.additionalMarketData ?? ''}
                                            onChange={additionalMarketData => setOverviewForm(current => ({ ...current, additionalMarketData }))}
                                            disabled={isOverviewSaving}
                                        />
                                        </>
                                    ) : (
                                        <ProductOverviewContent value={project.additionalMarketData} emptyMessage="입력된 추가 시장 자료가 없습니다." />
                                    )}
                                </section>
                            </div>
                        </div>

                        {worksheetCompleteness && (
                            <div className="card">
                                <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                                    <div>
                                        <p className="text-xs font-semibold uppercase tracking-wider text-primary-300 mb-2">Worksheet Readiness</p>
                                        <h2 className="text-xl font-display font-bold text-white">
                                            {worksheetCompleteness.status === 'REPORT_READY' ? '보고서 초안 생성 준비 완료' : '워크시트 완성도'}
                                        </h2>
                                        <p className="text-sm text-gray-400 mt-2">
                                            필수 워크시트 {worksheetCompleteness.completedRequired}/{worksheetCompleteness.totalRequired}개 완료
                                        </p>
                                    </div>
                                    <div className="min-w-[180px]">
                                        <div className="flex items-end justify-between mb-2">
                                            <span className="text-3xl font-display font-bold text-white">{worksheetCompleteness.percent}%</span>
                                            <span className={`text-xs font-semibold px-2 py-1 rounded ${worksheetCompleteness.requiredComplete ? 'bg-emerald-500/15 text-emerald-300' : 'bg-amber-500/15 text-amber-300'}`}>
                                                {worksheetCompleteness.requiredComplete ? 'READY' : 'IN PROGRESS'}
                                            </span>
                                        </div>
                                        <div className="h-2 rounded-full bg-white/[0.06] overflow-hidden">
                                            <div className="h-full rounded-full bg-primary-500" style={{ width: `${worksheetCompleteness.percent}%` }} />
                                        </div>
                                    </div>
                                </div>

                                {worksheetCompleteness.nextAction && (
                                    <button
                                        type="button"
                                        onClick={() => setActiveTab(worksheetCompleteness.nextAction?.worksheetKey || 'overview')}
                                        className="mt-5 w-full text-left rounded-lg border border-white/[0.08] bg-white/[0.03] p-4 hover:bg-white/[0.06] transition-colors"
                                    >
                                        <div className="flex items-center justify-between gap-4">
                                            <div>
                                                <p className="text-xs text-gray-500 mb-1">다음 작업</p>
                                                <p className="text-sm font-semibold text-white">{worksheetCompleteness.nextAction.title}</p>
                                                <p className="text-xs text-gray-400 mt-1">{worksheetCompleteness.nextAction.nextStep}</p>
                                            </div>
                                            <svg className="w-5 h-5 text-gray-500 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                                            </svg>
                                        </div>
                                    </button>
                                )}

                                {worksheetCompleteness.blockers.length > 0 && (
                                    <div className="mt-5 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                                        {worksheetCompleteness.blockers.slice(0, 6).map((item) => (
                                            <button
                                                key={item.key}
                                                type="button"
                                                onClick={() => setActiveTab(item.worksheetKey)}
                                                className="rounded-lg border border-amber-500/20 bg-amber-500/[0.04] p-3 text-left hover:bg-amber-500/[0.08] transition-colors"
                                            >
                                                <div className="flex items-center justify-between gap-2">
                                                    <span className="text-sm font-semibold text-amber-200">{item.title}</span>
                                                    <span className="text-xs text-amber-300">{item.percent}%</span>
                                                </div>
                                                <p className="text-xs text-amber-100/70 mt-2">{item.nextStep}</p>
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}

                        <div className="hidden">
                            <div className="flex items-start justify-between gap-4 mb-6">
                                <div>
                                    <p className="text-xs font-semibold uppercase tracking-wider text-primary-300 mb-2">Product Overview</p>
                                    <h2 className="text-xl font-display font-bold text-white">제품개요</h2>
                                </div>
                                <span className="badge-primary text-[10px]">프로젝트 생성 정보</span>
                            </div>

                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                                <div className="rounded-lg border border-white/[0.08] bg-white/[0.03] p-4">
                                    <p className="text-xs text-gray-500 mb-2">프로젝트명</p>
                                    <p className="text-sm font-semibold text-white whitespace-pre-wrap">{project.name}</p>
                                </div>
                                <div className="rounded-lg border border-white/[0.08] bg-white/[0.03] p-4">
                                    <p className="text-xs text-gray-500 mb-2">사업계획 파일</p>
                                    <p className="text-sm text-white break-all">
                                        {projectBusinessPlanFile?.displayValue || '등록된 파일 없음'}
                                    </p>
                                </div>
                                <div className="rounded-lg border border-white/[0.08] bg-white/[0.03] p-4 lg:col-span-2">
                                    <p className="text-xs text-gray-500 mb-2">간단 설명</p>
                                    <p className="text-sm leading-6 text-white whitespace-pre-wrap">
                                        {project.description || '입력된 간단 설명이 없습니다.'}
                                    </p>
                                </div>
                                <div className="rounded-lg border border-white/[0.08] bg-white/[0.03] p-4 lg:col-span-2">
                                    <p className="text-xs text-gray-500 mb-2">상세제품(서비스)설명</p>
                                    <p className="text-sm leading-6 text-white whitespace-pre-wrap">
                                        {project.detailedDescription || '입력된 상세제품(서비스)설명이 없습니다.'}
                                    </p>
                                </div>
                            </div>
                        </div>

                        {/* Stats */}
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                            {[
                                { label: 'AS-IS 스펙', value: `${specCount}개`, sub: specCount > 0 ? '기능 분해 완료' : '아직 작성되지 않음', gradient: 'from-cyan-500/20 to-blue-500/20', icon: <svg className="w-6 h-6 text-cyan-400" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M19.428 15.428a2 2 0 00-1.022-.547l-2.387-.477a6 6 0 00-3.86.517l-.318.158a6 6 0 01-3.86.517L6.05 15.21a2 2 0 00-1.806.547M8 4h8l-1 1v5.172a2 2 0 00.586 1.414l5 5c1.26 1.26.367 3.414-1.415 3.414H4.828c-1.782 0-2.674-2.154-1.414-3.414l5-5A2 2 0 009 10.172V5L8 4z" /></svg> },
                                { label: '고객 요구사항', value: `${reqCount}개`, sub: reqCount > 0 ? '입력 완료' : '아직 입력되지 않음', gradient: 'from-blue-500/20 to-cyan-500/20', icon: <svg className="w-6 h-6 text-blue-400" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" /></svg> },
                                { label: 'Kano 응답', value: `${kanoCount}개`, sub: kanoCount > 0 ? '응답 수집됨' : '설문 응답 대기 중', gradient: 'from-purple-500/20 to-pink-500/20', icon: <svg className="w-6 h-6 text-purple-400" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" /></svg> },
                                { label: '팀원', value: `${project.memberCount}명`, sub: '협업 중', gradient: 'from-emerald-500/20 to-teal-500/20', icon: <svg className="w-6 h-6 text-emerald-400" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" /></svg> },
                            ].map((stat) => (
                                <div key={stat.label} className="stat-card flex items-start gap-4 text-left">
                                    <div className={`w-12 h-12 rounded-xl bg-gradient-to-br ${stat.gradient} flex items-center justify-center flex-shrink-0`}>
                                        {stat.icon}
                                    </div>
                                    <div>
                                        <p className="text-xs text-gray-500 mb-1">{stat.label}</p>
                                        <p className="text-2xl font-display font-bold text-white">{stat.value}</p>
                                        <p className="text-xs text-gray-500 mt-1">{stat.sub}</p>
                                    </div>
                                </div>
                            ))}
                        </div>

                        {/* Quick Start */}
                        <div className="card">
                            <div className="flex items-center gap-3 mb-6">
                                <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-primary-500/20 to-accent-500/20 flex items-center justify-center">
                                    <svg className="w-4 h-4 text-primary-400" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" /></svg>
                                </div>
                                <h2 className="text-xl font-display font-bold text-white">빠른 시작</h2>
                            </div>
                            <div className="space-y-3">
                                {quickStartSteps.map((item) => (
                                    <div
                                        key={item.step}
                                        className={`flex items-center gap-4 p-4 rounded-xl border transition-all duration-200 ${item.active
                                            ? 'bg-white/[0.03] border-white/[0.08] hover:bg-white/[0.06] hover:border-white/[0.12] cursor-pointer'
                                            : 'bg-white/[0.01] border-white/[0.04] opacity-50'
                                            }`}
                                        onClick={() => item.active && setActiveTab(item.tab)}
                                    >
                                        <div className={`w-10 h-10 rounded-xl bg-gradient-to-br ${item.gradient} flex items-center justify-center text-sm font-bold text-white flex-shrink-0`}>
                                            {item.step}
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <h3 className="text-sm font-semibold text-white">{item.title}</h3>
                                            <p className="text-xs text-gray-500 mt-0.5">{item.desc}</p>
                                        </div>
                                        {item.active ? (
                                            <svg className="w-5 h-5 text-gray-600" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" /></svg>
                                        ) : (
                                            <span className="badge-primary text-[10px]">대기</span>
                                        )}
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>
                )}

                {!canWriteProject && <p className="mb-4 text-sm text-amber-300">읽기 전용입니다. 워크시트 내용은 수정할 수 없습니다.</p>}
                {activeTab !== 'overview' && (canWriteProject || activeTab !== 'import') && (
                    renderTabContent(activeTab)
                )}
                <MentorWorksheetAnalysis projectId={projectId} worksheetId={activeTab} onDirtyChange={setMentorAnalysisDirty} />
                {activeTab !== 'import' && <WorksheetComments key={`${projectId}-${activeTab}`} projectId={projectId} worksheetId={activeTab} />}
            </main>
        </div>
    );
}
