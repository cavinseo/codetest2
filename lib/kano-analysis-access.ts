// 프로젝트 배정에 따라 Kano 분석 워크시트의 열람·편집 범위를 판정한다.
// 멘티는 자기 프로젝트의 분석을 읽기만 한다(2026-12-01 사용자 결정 — 처음 계획은 멘토 전용이었다).
// 가중치·의견 수정은 지금처럼 배정 멘토만 한다. 미배정 매니저는 여전히 볼 수 없다.
import type { ProjectAccess } from './authorization';

export function getKanoAnalysisAccess(access: ProjectAccess) {
    const memberRole = access.user?.role;
    const canEdit = access.role === 'EDITOR'
        && (memberRole === 'MENTOR' || memberRole === 'PROGRAM_MANAGER');
    return { canRead: canEdit || memberRole === 'ADMIN' || memberRole === 'MENTEE', canEdit };
}

export function isKanoAnalysisWorksheet(worksheetId: string) {
    return worksheetId === 'kano-aggregation' || worksheetId === 'kano/analysis' || worksheetId === 'timko';
}
