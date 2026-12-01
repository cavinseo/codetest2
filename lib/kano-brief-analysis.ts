// WS-7 집계표의 A·O·M·I·R·Q 건수로 '간략분석결과'를 만든다.
//
// 규칙은 kano-timko-mvp-analysis 스킬을 따른다. 집계표만 받으므로 응답자 단위 점검(동일
// 패턴·역품질 비율)은 하지 않고, 분류·계수·불일치·MVP 단계·한계만 낸다. 계수는 화면에
// 보이는 반올림 값과 같아야 멘토가 표와 대조할 수 있으므로 건수에서 다시 계산해 둘째 자리로
// 반올림한다.

export type KanoCode = 'A' | 'O' | 'M' | 'I' | 'R' | 'Q';
export type Quadrant = 'A' | 'O' | 'M' | 'I';
export type MvpTier = 'must' | 'attractive' | 'second' | 'later' | 'review';

export interface KanoBriefInput {
    requirementId: string;
    name: string;
    counts: Record<KanoCode, number>;
}

export interface KanoBriefItem {
    number: number;
    requirementId: string;
    name: string;
    counts: Record<KanoCode, number>;
    kano: KanoCode;
    /** 최다 유형이 둘 이상이었다. */
    tie: boolean;
    /** 1위와 근소한 차이의 2위 유형. 동률이면 동률 상대. */
    rival: KanoCode | null;
    better: number;
    worse: number;
    quadrant: Quadrant;
    /** 사분면 기준선(0.5, −0.5)에 정확히 걸렸다. */
    boundary: boolean;
    /** Kano 최빈 분류와 Timko 사분면이 다르다. */
    mismatch: boolean;
    tier: MvpTier;
    /** 매력 요소로 제안된 순위(1부터). 제안되지 않았으면 null. */
    attractiveRank: number | null;
    /** 매력 요소로 제안한 이유. 제안되지 않았으면 빈 배열. */
    attractiveReasons: string[];
}

export interface KanoBriefAnalysis {
    respondentCount: number;
    items: KanoBriefItem[];
    distribution: Record<KanoCode, number>;
    /** 당연적·일원적으로 분류된 기능이 하나도 없다 — 가장 중요한 발견이 된다. */
    noEssential: boolean;
    /** 불만족 계수 −0.5 이하 기능이 있어 기본 MVP 규칙을 썼다. 없으면 계수 크기 순 대체 규칙. */
    standardRule: boolean;
    /** 매력 후보(매력 사분면, 필수가 아닌 기능) 수. */
    attractivePool: number;
    /** 그중 제안한 수 — 후보의 35%(내림)이되 최소 1개. */
    attractiveLimit: number;
    headline: string;
    cautions: string[];
}

export const KANO_LABELS: Record<KanoCode, string> = { A: '매력적', O: '일원적', M: '당연적', I: '무관심', R: '역품질', Q: '회의적' };

/** 동률이면 M > O > A > I 순(스킬 3.1). R·Q 는 그 뒤에 둔다. */
const TIE_ORDER: KanoCode[] = ['M', 'O', 'A', 'I', 'R', 'Q'];

const round2 = (value: number) => Math.round(value * 100) / 100;

function coefficients(counts: Record<KanoCode, number>) {
    const denominator = counts.A + counts.O + counts.M + counts.I;
    // 분모가 0이면(전부 R·Q) 계수를 낼 수 없어 0으로 둔다. 화면 계산(calculateBetterWorse)과 같다.
    if (denominator === 0) return { better: 0, worse: 0 };
    return {
        better: round2((counts.A + counts.O) / denominator),
        // 0 - x 로 써야 불만 응답이 없을 때 −0 이 아니라 0 이 된다.
        worse: round2((0 - (counts.O + counts.M)) / denominator),
    };
}

export function quadrantOf(better: number, worse: number): Quadrant {
    if (better >= 0.5) return worse <= -0.5 ? 'O' : 'A';
    return worse <= -0.5 ? 'M' : 'I';
}

function classify(counts: Record<KanoCode, number>, respondentCount: number) {
    // sort 는 안정 정렬이라 건수가 같으면 TIE_ORDER 순서가 그대로 남는다 — 그것이 동률 규칙이다.
    const ranked = [...TIE_ORDER].sort((left, right) => counts[right] - counts[left]);
    const [first, second] = ranked;
    const gap = counts[first] - counts[second];
    // 접전 기준은 응답자의 10% 이하이되 최소 1명이다(스킬 3.1).
    const closeLimit = Math.max(1, Math.floor(respondentCount * 0.1));
    const tie = counts[first] > 0 && gap === 0;
    const close = counts[second] > 0 && gap <= closeLimit;
    return { kano: first, tie, rival: close ? second : null };
}

type BaseItem = Omit<KanoBriefItem, 'tier' | 'attractiveRank' | 'attractiveReasons'>;

/** 매력 후보 중 제안할 개수. 정수 연산으로 내려 0.35 부동소수 오차(20×0.35 등)를 피한다. */
export function attractiveLimitOf(pool: number): number {
    return pool === 0 ? 0 : Math.max(1, Math.floor(pool * 35 / 100));
}

// 제안 이유는 '왜 이 순위인가'(계수·바로 아래 후보와의 비교)와 '무엇을 조심할까'(분류 불일치·접전·경계)로 쓴다.
function attractiveReasonsOf(item: BaseItem, rank: number, pool: number, next: BaseItem | undefined): string[] {
    const reasons = [rank === 1
        ? `매력 후보 ${pool}개 중 만족 계수가 가장 높습니다(${item.better.toFixed(2)}) — 있으면 만족한다는 응답이 ${Math.round(item.better * 100)}%입니다.`
        : `매력 후보 ${pool}개 중 만족 계수 ${rank}위입니다(${item.better.toFixed(2)}) — 있으면 만족한다는 응답이 ${Math.round(item.better * 100)}%입니다.`];
    if (next && next.better === item.better) {
        reasons.push(next.worse === item.worse
            ? `두 계수가 ${next.number}번과 같아 앞 번호를 먼저 둡니다.`
            : `만족 계수가 ${next.number}번과 같지만 불만족 계수가 더 커(없을 때 아쉬움이 커) 앞에 둡니다.`);
    }
    reasons.push(item.worse <= -0.2
        ? `불만족 계수 ${item.worse.toFixed(2)} — 없으면 아쉬워하는 고객도 있어, 차별화와 기본 기대를 함께 채웁니다.`
        : `불만족 계수 ${item.worse.toFixed(2)} — 없어도 불만이 거의 없어, 넣었을 때 반기는지만 보고 시험하기 좋습니다.`);
    reasons.push(item.kano === 'A'
        ? 'Kano 최빈 분류도 매력적이라 두 분석이 일치합니다.'
        : `Kano 최빈 분류는 ${KANO_LABELS[item.kano]}이라 Timko 결과와 다릅니다 — 인터뷰로 성격을 확인하세요.`);
    if (item.rival === 'I') reasons.push('무관심과 접전이라 일부 고객층만 반길 수 있습니다 — 대상 고객을 좁혀 확인하세요.');
    if (item.boundary) reasons.push('만족 계수가 기준선(0.5)에 걸려 응답 1명에 따라 후보에서 빠질 수 있습니다.');
    return reasons;
}

function assignTiers(items: BaseItem[]) {
    const standardRule = items.some(item => item.worse <= -0.5);
    const tiers = items.map((item): MvpTier => {
        if (item.kano === 'R' || item.kano === 'Q') return 'review';
        if (standardRule && item.worse <= -0.5) return 'must';
        if (item.quadrant !== 'A') return 'review';
        // 매력·무관심 접전은 일부 고객만 반기는 신호라 뒤로 미룬다.
        if (item.rival === 'I') return 'later';
        return item.worse <= -0.2 ? 'second' : 'later';
    });
    // 매력 요소는 후보의 35%(최소 1개)까지 우선순서대로 제안한다. 순서는 만족 계수가 큰 것,
    // 같으면 불만족 계수가 더 큰 것(스킬 5). 스킬의 '1개만'을 넓힌 것은 사용자 결정(2026-12-01)이다 —
    // 후보가 많을 때 1개만 보여 주면 2·3순위의 근거를 멘토가 따로 계산해야 했다.
    const candidates = items
        .map((item, index) => ({ item, index }))
        .filter(({ index }) => tiers[index] === 'second' || tiers[index] === 'later');
    // 두 계수가 모두 같으면 안정 정렬이 입력(번호) 순서를 지켜 앞 번호가 앞선다.
    candidates.sort((left, right) => right.item.better - left.item.better || left.item.worse - right.item.worse);
    const limit = attractiveLimitOf(candidates.length);
    const ranks: Array<number | null> = items.map(() => null);
    const reasons: string[][] = items.map(() => []);
    candidates.slice(0, limit).forEach(({ item, index }, order) => {
        tiers[index] = 'attractive';
        ranks[index] = order + 1;
        reasons[index] = attractiveReasonsOf(item, order + 1, candidates.length, candidates[order + 1]?.item);
    });
    return { tiers, ranks, reasons, standardRule, pool: candidates.length, limit };
}

/** 서버가 응답자 단위로 센 모순 응답 요약(lib/kano-questionable-summary). 집계표만으로는 알 수 없어 따로 받는다. */
export interface KanoBriefQuestionable {
    respondentCount: number;
    responseCount: number;
    requirements: Array<{ requirementId: string; count: number }>;
}

export function analyzeKanoBrief(inputs: KanoBriefInput[], respondentCount: number, questionable: KanoBriefQuestionable | null = null): KanoBriefAnalysis {
    const base = inputs.map((input, index) => {
        const { kano, tie, rival } = classify(input.counts, respondentCount);
        const { better, worse } = coefficients(input.counts);
        const quadrant = quadrantOf(better, worse);
        return {
            number: index + 1, requirementId: input.requirementId, name: input.name, counts: input.counts,
            kano, tie, rival, better, worse, quadrant,
            boundary: better === 0.5 || worse === -0.5,
            mismatch: kano !== quadrant,
        };
    });
    const { tiers, ranks, reasons, standardRule, pool, limit } = assignTiers(base);
    const items = base.map((item, index) => ({ ...item, tier: tiers[index], attractiveRank: ranks[index], attractiveReasons: reasons[index] }));

    const distribution = Object.fromEntries(TIE_ORDER.map(code => [code, items.filter(item => item.kano === code).length])) as Record<KanoCode, number>;
    const noEssential = distribution.M + distribution.O === 0;
    const mustCount = tiers.filter(tier => tier === 'must').length;
    const parts = TIE_ORDER.filter(code => distribution[code] > 0).map(code => `${KANO_LABELS[code]} ${distribution[code]}개`);
    const headline = items.length === 0 ? '분석할 기능이 없습니다.'
        : noEssential ? `${items.length}개 기능 중 당연적·일원적으로 분류된 기능이 없습니다(${parts.join(', ')}). 없으면 불만이 생기는 필수 기능이 확인되지 않았으므로, 불편 해소보다 새로운 이득을 앞세우고 도입 장벽을 낮추는 것이 과제입니다.`
            : `${items.length}개 기능은 ${parts.join(', ')}로 분류됩니다. 불만족 계수 −0.5 이하인 ${mustCount}개 기능을 MVP에 최소 수준으로 모두 넣는 것이 기본안입니다.`;

    const cautions: string[] = [];
    if (respondentCount > 0) {
        cautions.push(`응답자 ${respondentCount}명 — 1명이 계수를 약 ${round2(1 / respondentCount).toFixed(2)} 움직입니다.${respondentCount < 30 ? ' 30명 미만이라 확정안이 아니라 검증할 가설로 다루고, 분류명보다 계수의 상대적 크기를 보세요.' : ''}`);
    }
    // 모순 응답은 응답 품질 문제라 표본 크기 바로 다음에 둔다 — 다른 주의 사항을 읽기 전에 결과를 얼마나 믿을지가 정해진다.
    if (questionable && questionable.respondentCount > 0) {
        const numberById = new Map(items.map(item => [item.requirementId, item.number]));
        const located = questionable.requirements
            .flatMap(({ requirementId, count }) => numberById.has(requirementId) ? [{ number: numberById.get(requirementId)!, count }] : [])
            .sort((left, right) => left.number - right.number)
            .map(({ number, count }) => `${number}번(${count}건)`);
        cautions.push(`모순 응답자 ${questionable.respondentCount}명(모순 응답 ${questionable.responseCount}건)${located.length ? `: ${located.join(', ')}` : ''} — 같은 기능의 긍정·부정 질문에 모두 ‘좋다’ 또는 모두 ‘싫다’로 답해 회의적(Q)에 집계됐습니다. 질문을 잘못 이해했거나 성의 없이 답했을 수 있으니 해당 응답자를 확인하거나 분석에서 뺄지 검토한 뒤 결과를 해석하세요.`);
    }
    const listOf = (picked: KanoBriefItem[]) => picked.map(item => `${item.number}번`).join(', ');
    const tied = items.filter(item => item.tie);
    if (tied.length) cautions.push(`최다 유형 동률: ${listOf(tied)} — M > O > A > I 순으로 정했습니다.`);
    const boundary = items.filter(item => item.boundary);
    if (boundary.length) cautions.push(`기준선(0.5, −0.5)에 걸린 항목: ${listOf(boundary)} — 응답 1명에 따라 단계가 바뀝니다.`);
    const mismatched = items.filter(item => item.mismatch);
    if (mismatched.length) cautions.push(`Kano 분류와 Timko 사분면이 다른 항목: ${listOf(mismatched)} — 판단을 조심할 곳입니다.`);
    const reverse = items.filter(item => item.counts.R > 0);
    if (reverse.length) cautions.push(`역품질 응답이 있는 항목: ${listOf(reverse)} — 계수에는 드러나지 않으니 반감 이유를 인터뷰로 확인하세요(가설).`);
    if (!standardRule && items.length) cautions.push('불만족 계수 −0.5 이하 기능이 없어 기본 MVP 규칙 대신 만족·불만족 계수가 큰 순서로 나눴습니다.');
    cautions.push('MVP 단계 구분은 분석 도구의 판단 규칙이며 Kano 이론의 규칙이 아닙니다. 설문에 없는 구현 난도·비용·지불 의사·경쟁사 비교는 판단하지 않았습니다.');

    return { respondentCount, items, distribution, noEssential, standardRule, attractivePool: pool, attractiveLimit: limit, headline, cautions };
}
