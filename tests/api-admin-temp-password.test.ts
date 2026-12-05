// 관리자 임시 비밀번호 재발송이 관리자 계정을 막고, 평문을 응답·로그에 남기지 않으며,
// 메일 실패 시 이전 비밀번호로 되돌리는지 검증한다.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';

const m = vi.hoisted(() => ({
    findUnique: vi.fn(), updateMany: vi.fn(), requireAdmin: vi.fn(), sendMail: vi.fn(),
    info: vi.fn(), warn: vi.fn(), error: vi.fn(),
}));
vi.mock('../lib/prisma', () => ({ prisma: { user: { findUnique: m.findUnique, updateMany: m.updateMany } } }));
vi.mock('../lib/authorization', () => ({ requireAdmin: m.requireAdmin }));
vi.mock('../lib/email', () => ({ sendMail: m.sendMail }));
vi.mock('../lib/logger', () => ({ createLogger: () => ({ info: m.info, warn: m.warn, error: m.error }) }));

const { POST } = await import('../app/api/admin/users/[id]/temp-password/route');

const ADMIN = { userId: 'admin_1', email: 'admin@x.com', name: '관리자' };
const TARGET = { id: 'user_2', email: 'mentee@x.com', role: 'MENTEE', isAdmin: false, passwordHash: 'old-hash', mustChangePassword: false };

function call(id = 'user_2') {
    return POST(new NextRequest(`https://app.example.com/api/admin/users/${id}/temp-password`, { method: 'POST' }),
        { params: Promise.resolve({ id }) });
}

/** 메일 본문에서 임시 비밀번호(14자)를 꺼낸다. */
function sentPassword(): string {
    const html = m.sendMail.mock.calls[0][0].html as string;
    return /letter-spacing: 2px; color: #0f172a;">([^<]+)</.exec(html)![1];
}

beforeEach(() => {
    m.requireAdmin.mockResolvedValue(ADMIN);
    m.findUnique.mockResolvedValue({ ...TARGET });
    m.updateMany.mockResolvedValue({ count: 1 });
    m.sendMail.mockResolvedValue(true);
});

afterEach(() => vi.resetAllMocks());

describe('POST /api/admin/users/[id]/temp-password', () => {
    it('관리자가 아니면 그대로 거부하고 아무것도 바꾸지 않는다', async () => {
        m.requireAdmin.mockResolvedValue(NextResponse.json({ error: 'Admin access required.' }, { status: 403 }));
        expect((await call()).status).toBe(403);
        expect(m.findUnique).not.toHaveBeenCalled();
        expect(m.updateMany).not.toHaveBeenCalled();
    });

    it('없는 회원은 404', async () => {
        m.findUnique.mockResolvedValue(null);
        expect((await call()).status).toBe(404);
        expect(m.updateMany).not.toHaveBeenCalled();
    });

    it.each([
        ['isAdmin 계정', { isAdmin: true, role: 'MENTOR' }],
        ['ADMIN 역할', { role: 'ADMIN' }],
        ['알 수 없는 역할', { role: 'WHATEVER' }],
    ])('%s은 재발송하지 않는다', async (_label, patch) => {
        m.findUnique.mockResolvedValue({ ...TARGET, ...patch });
        const res = await call();
        expect(res.status).toBe(400);
        expect((await res.json()).error).toBe('관리자 계정은 임시 비밀번호를 재발송할 수 없습니다.');
        expect(m.updateMany).not.toHaveBeenCalled();
        expect(m.sendMail).not.toHaveBeenCalled();
    });

    it.each([['MENTEE', '멘티'], ['MENTOR', '멘토'], ['PROGRAM_MANAGER', '프로그램 매니저']])(
        '%s에게 새 임시 비밀번호를 해시로 저장하고 본인 메일로만 보낸다', async (role, label) => {
            m.findUnique.mockResolvedValue({ ...TARGET, role });
            const res = await call();
            expect(res.status).toBe(200);
            const body = await res.json();
            expect(body).toEqual({ success: true, emailSent: true });

            expect(m.findUnique).toHaveBeenCalledWith({ where: { id: 'user_2' }, select: {
                id: true, email: true, role: true, isAdmin: true, passwordHash: true, mustChangePassword: true } });
            const [update] = m.updateMany.mock.calls[0];
            expect(update.where).toEqual({ id: 'user_2', passwordHash: 'old-hash' });
            expect(update.data).toMatchObject({ mustChangePassword: true, sessionVersion: { increment: 1 } });

            expect(m.sendMail).toHaveBeenCalledTimes(1);
            const mail = m.sendMail.mock.calls[0][0];
            expect(mail.to).toBe('mentee@x.com');
            expect(mail.subject).toBe(`[KS-QFD] ${label} 계정의 임시 비밀번호가 재발급되었습니다`);
            expect(mail.html).toContain('https://app.example.com/login');
            const password = sentPassword();
            expect(password).toMatch(/^[A-HJ-NP-Za-km-z2-9]{12}7!$/);
            expect(await bcrypt.compare(password, update.data.passwordHash)).toBe(true);

            // 평문 비밀번호·이메일은 응답과 로그에 남지 않는다.
            expect(JSON.stringify(body)).not.toContain(password);
            const logged = JSON.stringify([m.info.mock.calls, m.warn.mock.calls, m.error.mock.calls]);
            expect(logged).not.toContain(password);
            expect(logged).not.toContain('mentee@x.com');
            expect(m.info).toHaveBeenCalledWith('임시 비밀번호 재발송', { userId: 'user_2', role, adminId: 'admin_1' });
        });

    it('읽은 뒤 비밀번호가 바뀌었으면 409이고 메일을 보내지 않는다', async () => {
        m.updateMany.mockResolvedValue({ count: 0 });
        const res = await call();
        expect(res.status).toBe(409);
        expect((await res.json()).error).toBe('다른 곳에서 비밀번호가 바뀌었습니다. 목록을 새로고침한 뒤 다시 시도하세요.');
        expect(m.sendMail).not.toHaveBeenCalled();
    });

    it('메일이 실패하면 이전 비밀번호와 변경 필요 여부를 되돌리고 502를 준다', async () => {
        m.findUnique.mockResolvedValue({ ...TARGET, mustChangePassword: true });
        m.sendMail.mockResolvedValue(false);
        const res = await call();
        expect(res.status).toBe(502);
        expect((await res.json()).error).toBe('임시 비밀번호 메일을 보내지 못해 기존 비밀번호를 그대로 두었습니다. 메일 설정을 확인한 뒤 다시 시도하세요.');
        expect(m.updateMany).toHaveBeenCalledTimes(2);
        const newHash = m.updateMany.mock.calls[0][0].data.passwordHash;
        expect(m.updateMany.mock.calls[1][0]).toEqual({
            where: { id: 'user_2', passwordHash: newHash },
            data: { passwordHash: 'old-hash', mustChangePassword: true },
        });
        expect(m.warn).toHaveBeenCalledWith('임시 비밀번호 재발송 메일 실패', { userId: 'user_2' });
        expect(m.info).not.toHaveBeenCalled();
    });

    it('예상치 못한 오류는 500으로 감싼다', async () => {
        m.findUnique.mockRejectedValue(new Error('db down'));
        const res = await call();
        expect(res.status).toBe(500);
        expect(m.sendMail).not.toHaveBeenCalled();
    });
});
