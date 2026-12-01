// WS-7 간략분석결과가 스킬 규칙대로 분류·계수·MVP 단계·주의 사항을 내는지 검증한다.
import { beforeEach, describe, expect, it } from 'vitest';
import { analyzeKanoBrief, attractiveLimitOf, quadrantOf, type KanoBriefInput, type KanoCode } from '../lib/kano-brief-analysis';

const counts = (partial: Partial<Record<KanoCode, number>>): Record<KanoCode, number> => ({ A: 0, O: 0, M: 0, I: 0, R: 0, Q: 0, ...partial });
const row = (id: string, partial: Partial<Record<KanoCode, number>>): KanoBriefInput => ({ requirementId: id, name: `기능${id}`, counts: counts(partial) });

const standardRows = [
    row('1', { M: 6, O: 2, A: 1, I: 1 }),
    row('2', { A: 6, O: 1, I: 3 }),
    row('3', { A: 5, O: 2, M: 1, I: 2 }),
    row('4', { I: 7, A: 2, O: 1 }),
    row('5', { R: 4, A: 3, I: 3 }),
    row('6', { A: 4, I: 4, O: 1, M: 1 }),
];

describe('사분면', () => {
    it.each([
        [0.5, -0.5, 'O'], [0.5, -0.49, 'A'], [0.49, -0.5, 'M'], [0.49, -0.49, 'I'], [0.9, 0, 'A'], [0, -1, 'M'],
    ])('만족 %s, 불만족 %s → %s', (better, worse, expected) => {
        expect(quadrantOf(better, worse)).toBe(expected);
    });
});

describe('기본 MVP 규칙', () => {
    // 분석을 describe 수준에서 부르면 예외가 테스트 수집을 깨뜨려 '테스트 없음'으로 끝난다.
    // 그러면 뮤테이션 도구가 실패를 생존으로 센다. 그래서 각 테스트 안에서 부른다.
    let result: ReturnType<typeof analyzeKanoBrief>;
    beforeEach(() => { result = analyzeKanoBrief(standardRows, 10); });
    const byId = (id: string) => result.items.find(item => item.requirementId === id)!;

    it('번호·이름·건수를 입력 순서대로 유지한다', () => {
        expect(result.items.map(item => item.number)).toEqual([1, 2, 3, 4, 5, 6]);
        expect(byId('2')).toMatchObject({ name: '기능2', counts: counts({ A: 6, O: 1, I: 3 }) });
        expect(result.respondentCount).toBe(10);
    });

    it('계수는 R·Q 를 분모에서 빼고 둘째 자리로 반올림한다', () => {
        expect(byId('1')).toMatchObject({ better: 0.3, worse: -0.8, quadrant: 'M', kano: 'M', mismatch: false, boundary: false });
        expect(byId('5')).toMatchObject({ better: 0.5, worse: 0, quadrant: 'A', boundary: true });
        expect(analyzeKanoBrief([row('x', { A: 1, O: 1, I: 1 })], 3).items[0]).toMatchObject({ better: 0.67, worse: -0.33 });
    });

    it('최다 유형으로 분류하고 동률·접전을 표시한다', () => {
        expect(byId('6')).toMatchObject({ kano: 'A', tie: true, rival: 'I', boundary: true });
        expect(byId('5')).toMatchObject({ kano: 'R', tie: false, rival: 'A', mismatch: true });
        expect(byId('2')).toMatchObject({ kano: 'A', tie: false, rival: null });
    });

    it('동률이면 M > O > A > I 순으로 정한다', () => {
        const items = analyzeKanoBrief([row('a', { O: 3, M: 3 }), row('b', { A: 2, O: 2 }), row('c', { I: 2, A: 2 })], 6).items;
        expect(items.map(item => [item.kano, item.rival, item.tie])).toEqual([['M', 'O', true], ['O', 'A', true], ['A', 'I', true]]);
    });

    it('MVP 단계를 나누고 매력 후보 3개 중 35%(최소 1개)인 1개를 고른다', () => {
        expect(result.standardRule).toBe(true);
        expect(result.items.map(item => item.tier)).toEqual(['must', 'later', 'attractive', 'review', 'review', 'later']);
        expect(result).toMatchObject({ attractivePool: 3, attractiveLimit: 1 });
        expect(result.items.map(item => item.attractiveRank)).toEqual([null, null, 1, null, null, null]);
        expect(result.items[0].attractiveReasons).toEqual([]);
    });

    it('분포와 결론 문장을 만든다', () => {
        expect(result.distribution).toEqual({ M: 1, O: 0, A: 3, I: 1, R: 1, Q: 0 });
        expect(result.noEssential).toBe(false);
        expect(result.headline).toBe('6개 기능은 당연적 1개, 매력적 3개, 무관심 1개, 역품질 1개로 분류됩니다. 불만족 계수 −0.5 이하인 1개 기능을 MVP에 최소 수준으로 모두 넣는 것이 기본안입니다.');
    });

    it('주의 사항에 표본·동률·경계·불일치·역품질·규칙 출처를 적는다', () => {
        expect(result.cautions).toEqual([
            '응답자 10명 — 1명이 계수를 약 0.10 움직입니다. 30명 미만이라 확정안이 아니라 검증할 가설로 다루고, 분류명보다 계수의 상대적 크기를 보세요.',
            '최다 유형 동률: 6번 — M > O > A > I 순으로 정했습니다.',
            '기준선(0.5, −0.5)에 걸린 항목: 5번, 6번 — 응답 1명에 따라 단계가 바뀝니다.',
            'Kano 분류와 Timko 사분면이 다른 항목: 5번 — 판단을 조심할 곳입니다.',
            '역품질 응답이 있는 항목: 5번 — 계수에는 드러나지 않으니 반감 이유를 인터뷰로 확인하세요(가설).',
            'MVP 단계 구분은 분석 도구의 판단 규칙이며 Kano 이론의 규칙이 아닙니다. 설문에 없는 구현 난도·비용·지불 의사·경쟁사 비교는 판단하지 않았습니다.',
        ]);
    });
});

describe('필수 기능이 없을 때', () => {
    it('대체 규칙으로 나누고 그 사실과 핵심 발견을 알린다', () => {
        const result = analyzeKanoBrief([row('1', { A: 7, I: 3 }), row('2', { A: 5, O: 1, I: 2, M: 2 }), row('3', { I: 8, A: 2 })], 10);
        expect(result.standardRule).toBe(false);
        expect(result.noEssential).toBe(true);
        expect(result.items.map(item => item.tier)).toEqual(['attractive', 'second', 'review']);
        expect(result.headline).toBe('3개 기능 중 당연적·일원적으로 분류된 기능이 없습니다(매력적 2개, 무관심 1개). 없으면 불만이 생기는 필수 기능이 확인되지 않았으므로, 불편 해소보다 새로운 이득을 앞세우고 도입 장벽을 낮추는 것이 과제입니다.');
        expect(result.cautions).toContain('불만족 계수 −0.5 이하 기능이 없어 기본 MVP 규칙 대신 만족·불만족 계수가 큰 순서로 나눴습니다.');
    });
});

describe('경계 상황', () => {
    it('기능이 없으면 결론과 규칙 출처만 낸다', () => {
        const result = analyzeKanoBrief([], 0);
        expect(result.headline).toBe('분석할 기능이 없습니다.');
        expect(result.cautions).toEqual(['MVP 단계 구분은 분석 도구의 판단 규칙이며 Kano 이론의 규칙이 아닙니다. 설문에 없는 구현 난도·비용·지불 의사·경쟁사 비교는 판단하지 않았습니다.']);
        expect(result.distribution).toEqual({ M: 0, O: 0, A: 0, I: 0, R: 0, Q: 0 });
    });

    it('응답이 전부 R·Q 이면 계수 0으로 두고 재검토로 보낸다', () => {
        expect(analyzeKanoBrief([row('1', { R: 2, Q: 1 }), row('2', { Q: 3 })], 3).items).toMatchObject([
            { better: 0, worse: 0, quadrant: 'I', kano: 'R', rival: 'Q', tie: false, tier: 'review', mismatch: true },
            { kano: 'Q', rival: null, tier: 'review' },
        ]);
    });

    it('응답이 하나도 없는 기능은 동률·접전으로 보지 않는다', () => {
        expect(analyzeKanoBrief([row('1', {})], 5).items[0]).toMatchObject({ kano: 'M', tie: false, rival: null, better: 0, worse: 0 });
    });

    it('30명 이상이면 가설 안내를 빼고, 1명의 영향을 반올림해 적는다', () => {
        expect(analyzeKanoBrief([row('1', { M: 40 })], 40).cautions[0]).toBe('응답자 40명 — 1명이 계수를 약 0.03 움직입니다.');
        expect(analyzeKanoBrief([row('1', { M: 30 })], 30).cautions[0]).toBe('응답자 30명 — 1명이 계수를 약 0.03 움직입니다.');
        expect(analyzeKanoBrief([row('1', { M: 29 })], 29).cautions[0]).toContain('30명 미만');
    });

    it('접전 기준은 응답자의 10%(내림)이되 최소 1명이다', () => {
        expect(analyzeKanoBrief([row('1', { A: 12, I: 10, M: 3 })], 25).items[0].rival).toBe('I');
        expect(analyzeKanoBrief([row('1', { A: 13, I: 10, M: 2 })], 25).items[0].rival).toBeNull();
        expect(analyzeKanoBrief([row('1', { A: 3, I: 2 })], 5).items[0].rival).toBe('I');
        expect(analyzeKanoBrief([row('1', { A: 4, I: 2 })], 6).items[0].rival).toBeNull();
    });

    it('불만족 계수 −0.2 경계에서 2차와 3차를 가른다', () => {
        const items = analyzeKanoBrief([
            row('top', { A: 9, I: 1 }),
            row('second', { A: 6, O: 1, M: 1, I: 2 }),
            row('later', { A: 6, O: 1, I: 3 }),
            row('must', { M: 8, I: 2 }),
        ], 10).items;
        expect(items.map(item => [item.worse, item.tier])).toEqual([[0, 'attractive'], [-0.2, 'second'], [-0.1, 'later'], [-0.8, 'must']]);
    });

    it('일원적 사분면은 기본 규칙에서 MVP 포함, 매력 후보에서는 같은 만족 계수면 앞 번호를 고른다', () => {
        const items = analyzeKanoBrief([row('o', { O: 6, A: 2, M: 2 }), row('a1', { A: 7, I: 3 }), row('a2', { A: 7, I: 3 })], 10).items;
        expect(items.map(item => [item.quadrant, item.tier])).toEqual([['O', 'must'], ['A', 'attractive'], ['A', 'later']]);
    });

    it('불만족 계수가 정확히 −0.5 이면 기본 규칙을 쓰고 MVP 에 넣으며 경계로 표시한다', () => {
        const result = analyzeKanoBrief([row('1', { M: 5, I: 5 }), row('2', { A: 8, I: 2 })], 10);
        expect(result.standardRule).toBe(true);
        expect(result.items[0]).toMatchObject({ better: 0, worse: -0.5, boundary: true, tier: 'must' });
    });

    it('회의적이 최다인 기능은 불만족 계수가 커도 재검토로 보낸다', () => {
        expect(analyzeKanoBrief([row('1', { Q: 5, M: 4, I: 1 }), row('2', { M: 8, I: 2 })], 10).items.map(item => item.tier)).toEqual(['review', 'must']);
    });

    it('당연적과 일원적이 하나씩이면 필수 기능이 있다고 본다', () => {
        expect(analyzeKanoBrief([row('1', { M: 8, I: 2 }), row('2', { O: 8, M: 2 })], 10).noEssential).toBe(false);
    });

    it('결론 문장에 일원적·회의적 개수도 적는다', () => {
        expect(analyzeKanoBrief([row('1', { O: 8, M: 2 }), row('2', { Q: 6, A: 4 })], 10).headline)
            .toBe('2개 기능은 일원적 1개, 회의적 1개로 분류됩니다. 불만족 계수 −0.5 이하인 1개 기능을 MVP에 최소 수준으로 모두 넣는 것이 기본안입니다.');
    });

    it('네 유형이 같으면 M, 그다음 O 를 동률 상대로 둔다', () => {
        expect(analyzeKanoBrief([row('1', { I: 1, A: 1, O: 1, M: 1 })], 4).items[0]).toMatchObject({ kano: 'M', rival: 'O', tie: true });
        expect(analyzeKanoBrief([row('1', { Q: 1, R: 1, I: 1 })], 3).items[0]).toMatchObject({ kano: 'I', rival: 'R', tie: true });
    });

    it.each([
        [['a', 'b']], [['b', 'a']],
    ])('만족 계수가 같으면 입력 순서와 관계없이 불만족 계수가 큰 쪽을 매력 요소로 고른다 (%j)', order => {
        const rows = { a: row('a', { A: 6, O: 1, I: 3 }), b: row('b', { A: 5, O: 2, M: 1, I: 2 }) };
        const items = analyzeKanoBrief(order.map(id => rows[id as 'a' | 'b']), 10).items;
        expect(items.find(item => item.tier === 'attractive')?.requirementId).toBe('b');
    });

    it('만족·불만족 계수가 모두 같으면 앞 번호를 매력 요소로 고른다', () => {
        const items = analyzeKanoBrief(['a', 'b', 'c', 'd'].map(id => row(id, { A: 7, I: 3 })), 10).items;
        expect(items.map(item => item.tier)).toEqual(['attractive', 'later', 'later', 'later']);
        expect(items[0].attractiveReasons[1]).toBe('두 계수가 2번과 같아 앞 번호를 먼저 둡니다.');
    });

    it('기본 규칙이 아닐 때 불만족 계수가 작은 당연적 성격 기능은 재검토로 보낸다', () => {
        expect(analyzeKanoBrief([row('1', { M: 4, I: 6 })], 10).items[0]).toMatchObject({ kano: 'I', quadrant: 'I', tier: 'review' });
    });
});

describe('매력 후보 제안', () => {
    it.each([[0, 0], [1, 1], [2, 1], [5, 1], [6, 2], [8, 2], [9, 3], [10, 3], [20, 7], [100, 35]])('후보 %i개면 %i개를 제안한다(35% 내림, 최소 1개)', (pool, limit) => {
        expect(attractiveLimitOf(pool)).toBe(limit);
    });

    it('후보가 없으면 0개로 둔다', () => {
        expect(analyzeKanoBrief([], 0)).toMatchObject({ attractivePool: 0, attractiveLimit: 0 });
    });

    // 후보 6개 → 2개 제안. 2순위(2번)와 3번은 만족 계수가 같고 불만족 계수만 다르다.
    const sixRows = [
        row('c1', { A: 9, I: 1 }),
        row('c2', { A: 6, O: 2, M: 1, I: 1 }),
        row('c3', { A: 6, O: 2, I: 2 }),
        row('c4', { A: 5, I: 5 }),
        row('c5', { A: 6, I: 4 }),
        row('c6', { A: 7, I: 3 }),
        row('m', { M: 8, I: 2 }),
    ];

    it('후보의 35%까지 만족 계수가 큰 순서로 순위를 매기고 나머지는 단계에 남긴다', () => {
        const result = analyzeKanoBrief(sixRows, 10);
        expect(result).toMatchObject({ attractivePool: 6, attractiveLimit: 2 });
        expect(result.items.map(item => [item.tier, item.attractiveRank])).toEqual([
            ['attractive', 1], ['attractive', 2], ['second', null], ['later', null], ['later', null], ['later', null], ['must', null],
        ]);
        expect(result.items[2].attractiveReasons).toEqual([]);
    });

    it('순위·계수·바로 아래 후보와의 비교·분류 일치를 이유로 적는다', () => {
        const [first, second] = analyzeKanoBrief(sixRows, 10).items;
        expect(first.attractiveReasons).toEqual([
            '매력 후보 6개 중 만족 계수가 가장 높습니다(0.90) — 있으면 만족한다는 응답이 90%입니다.',
            '불만족 계수 0.00 — 없어도 불만이 거의 없어, 넣었을 때 반기는지만 보고 시험하기 좋습니다.',
            'Kano 최빈 분류도 매력적이라 두 분석이 일치합니다.',
        ]);
        expect(second.attractiveReasons).toEqual([
            '매력 후보 6개 중 만족 계수 2위입니다(0.80) — 있으면 만족한다는 응답이 80%입니다.',
            '만족 계수가 3번과 같지만 불만족 계수가 더 커(없을 때 아쉬움이 커) 앞에 둡니다.',
            '불만족 계수 -0.30 — 없으면 아쉬워하는 고객도 있어, 차별화와 기본 기대를 함께 채웁니다.',
            'Kano 최빈 분류도 매력적이라 두 분석이 일치합니다.',
        ]);
    });

    it('무관심 접전과 기준선 걸림을 조심할 점으로 적는다', () => {
        expect(analyzeKanoBrief([row('1', { A: 5, I: 5 })], 10).items[0].attractiveReasons).toEqual([
            '매력 후보 1개 중 만족 계수가 가장 높습니다(0.50) — 있으면 만족한다는 응답이 50%입니다.',
            '불만족 계수 0.00 — 없어도 불만이 거의 없어, 넣었을 때 반기는지만 보고 시험하기 좋습니다.',
            'Kano 최빈 분류도 매력적이라 두 분석이 일치합니다.',
            '무관심과 접전이라 일부 고객층만 반길 수 있습니다 — 대상 고객을 좁혀 확인하세요.',
            '만족 계수가 기준선(0.5)에 걸려 응답 1명에 따라 후보에서 빠질 수 있습니다.',
        ]);
    });

    it('Kano 분류가 매력적이 아니면 불일치를, 불만족 −0.2 이면 아쉬움을 적는다', () => {
        expect(analyzeKanoBrief([row('1', { A: 3, O: 2, I: 5 })], 10).items[0].attractiveReasons).toEqual([
            '매력 후보 1개 중 만족 계수가 가장 높습니다(0.50) — 있으면 만족한다는 응답이 50%입니다.',
            '불만족 계수 -0.20 — 없으면 아쉬워하는 고객도 있어, 차별화와 기본 기대를 함께 채웁니다.',
            'Kano 최빈 분류는 무관심이라 Timko 결과와 다릅니다 — 인터뷰로 성격을 확인하세요.',
            '만족 계수가 기준선(0.5)에 걸려 응답 1명에 따라 후보에서 빠질 수 있습니다.',
        ]);
    });
});

describe('모순 응답자 주의', () => {
    const rows = [row('r1', { A: 5, I: 5 }), row('r2', { M: 6, Q: 2, I: 2 }), row('r3', { O: 6, Q: 1, M: 3 })];
    const caution = (text: string) => `${text} — 같은 기능의 긍정·부정 질문에 모두 ‘좋다’ 또는 모두 ‘싫다’로 답해 회의적(Q)에 집계됐습니다. 질문을 잘못 이해했거나 성의 없이 답했을 수 있으니 해당 응답자를 확인하거나 분석에서 뺄지 검토한 뒤 결과를 해석하세요.`;

    it('표본 크기 바로 다음에 모순 응답자 수·건수와 표 번호 순 문항을 적는다', () => {
        const result = analyzeKanoBrief(rows, 10, {
            respondentCount: 2, responseCount: 3,
            requirements: [{ requirementId: 'r3', count: 1 }, { requirementId: 'gone', count: 4 }, { requirementId: 'r2', count: 2 }],
        });
        expect(result.cautions[0]).toContain('응답자 10명');
        expect(result.cautions[1]).toBe(caution('모순 응답자 2명(모순 응답 3건): 2번(2건), 3번(1건)'));
    });

    it('문항을 표에서 찾지 못하면 문항 목록 없이 적는다', () => {
        expect(analyzeKanoBrief(rows, 10, { respondentCount: 1, responseCount: 1, requirements: [{ requirementId: 'gone', count: 1 }] }).cautions[1])
            .toBe(caution('모순 응답자 1명(모순 응답 1건)'));
    });

    it('모순 응답자가 없거나 요약이 없으면 적지 않는다', () => {
        const base = analyzeKanoBrief(rows, 10).cautions;
        expect(analyzeKanoBrief(rows, 10, null).cautions).toEqual(base);
        expect(analyzeKanoBrief(rows, 10, { respondentCount: 0, responseCount: 0, requirements: [] }).cautions).toEqual(base);
        expect(base.some(text => text.includes('모순 응답자'))).toBe(false);
    });
});
