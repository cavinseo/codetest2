// 임시 비밀번호 메일 본문이 필요한 것을 담고, 값을 이스케이프하는지 본다.
import { describe, expect, it } from 'vitest';
import { buildTempPasswordEmail } from '../lib/temp-password-email';
import { escapeHtml } from '../lib/html-escape';

const params = {
    tempPassword: 'Abc123!xyz',
    roleLabel: '멘토',
    loginUrl: 'https://example.com/login',
    escapeHtml,
};

describe('buildTempPasswordEmail', () => {
    it('임시 비밀번호와 로그인 주소를 담는다', () => {
        const { subject, html } = buildTempPasswordEmail(params);

        expect(subject).toContain('멘토');
        expect(html).toContain('Abc123!xyz');
        expect(html).toContain('https://example.com/login');
    });

    it('첫 로그인 때 비밀번호를 바꿔야 한다고 알린다', () => {
        expect(buildTempPasswordEmail(params).html).toContain('변경');
    });

    it('역할 이름을 이스케이프한다', () => {
        const injected = buildTempPasswordEmail({ ...params, roleLabel: '<img src=x onerror=alert(1)>' });

        expect(injected.html).not.toContain('<img');
        expect(injected.html).toContain('&lt;img');
    });

    it('임시 비밀번호를 이스케이프한다', () => {
        // 생성 문자에 &, < 가 섞여도 본문이 깨지지 않아야 한다.
        const injected = buildTempPasswordEmail({ ...params, tempPassword: 'a<b&c' });

        expect(injected.html).toContain('a&lt;b&amp;c');
    });

    it('계정 생성 메일은 생성 문구만 담고 재발급 안내는 넣지 않는다', () => {
        for (const mail of [buildTempPasswordEmail(params), buildTempPasswordEmail({ ...params, kind: 'created' })]) {
            expect(mail.subject).toBe('[KS-QFD] 멘토 계정이 생성되었습니다');
            expect(mail.html).toContain('>KS-QFD 계정 생성</h1>');
            expect(mail.html).toContain('멘토 계정이 만들어졌습니다</p>');
            expect(mail.html).not.toContain('재발급');
            expect(mail.html).not.toContain('로그아웃');
            expect(mail.html).not.toContain('관리자에게 알려');
            // 재발급 안내 자리는 비어 있어야 한다 — 목록이 곧바로 첫 로그인 안내로 시작하고 전달 금지 안내로 끝난다.
            expect(mail.html).toMatch(/padding-left: 18px;">\s*<li>첫 로그인 때/);
            expect(mail.html).toMatch(/전달하지 마세요\.<\/li>\s*<\/ul>/);
        }
    });

    it('재발송 메일은 재발급 사실·기존 세션 종료·신고 경로를 알린다', () => {
        const { subject, html } = buildTempPasswordEmail({ ...params, kind: 'reset' });

        expect(subject).toBe('[KS-QFD] 멘토 계정의 임시 비밀번호가 재발급되었습니다');
        expect(html).toContain('>KS-QFD 임시 비밀번호 재발급</h1>');
        expect(html).toContain('멘토 계정의 비밀번호를 관리자가 초기화했습니다</p>');
        expect(html).toContain('<li>이전 비밀번호는 더 이상 쓸 수 없고, 로그인 중이던 기기는 모두 로그아웃되었습니다.</li><li>첫 로그인 때');
        expect(html).toContain('전달하지 마세요.</li><li>직접 요청하지 않았다면 관리자에게 알려 주세요.</li>');
        expect(html).not.toContain('계정이 만들어졌습니다');
        expect(html).toContain('Abc123!xyz');
    });
});
