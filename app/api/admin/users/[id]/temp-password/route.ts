// 관리자가 멘토·멘티 계정에 새 임시 비밀번호를 만들어 본인 메일로 보낸다.
//
// 관리자는 회원의 비밀번호를 알 수 없다(해시로만 저장). 비밀번호를 잊은 회원을
// 지우고 다시 만드는 대신, 서버가 새 임시 비밀번호를 만들어 본인에게만 보낸다.
// 평문은 응답·로그 어디에도 남기지 않는다(lib/logger.ts 규칙).
import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import { createLogger } from '@/lib/logger';
import { requireAdmin } from '@/lib/authorization';
import { BCRYPT_ROUNDS } from '@/lib/constants';
import { toErrorResponse } from '@/lib/api-error';
import { sendMail } from '@/lib/email';
import { escapeHtml } from '@/lib/html-escape';
import { buildTempPasswordEmail } from '@/lib/temp-password-email';
import { generateTempPassword } from '@/lib/temp-password';
import { parseMemberRole, MEMBER_ROLE_LABELS } from '@/lib/member-roles';

const log = createLogger('api/admin/users/temp-password');
type Props = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, props: Props) {
    const adminResult = await requireAdmin(request);
    if (adminResult instanceof NextResponse) return adminResult;

    try {
        const { id } = await props.params;
        const target = await prisma.user.findUnique({
            where: { id },
            select: { id: true, email: true, role: true, isAdmin: true, passwordHash: true, mustChangePassword: true },
        });
        if (!target) return NextResponse.json({ error: '회원을 찾을 수 없습니다.' }, { status: 404 });
        // 관리자 계정을 다른 관리자가 초기화하면 관리자 세션 하나로 다른 관리자 계정을
        // 넘겨받을 수 있다. 관리자는 본인 비밀번호 변경으로만 바꾼다.
        const role = parseMemberRole(target.role);
        if (target.isAdmin || !role || role === 'ADMIN') {
            return NextResponse.json({ error: '관리자 계정은 임시 비밀번호를 재발송할 수 없습니다.' }, { status: 400 });
        }

        const tempPassword = generateTempPassword();
        const passwordHash = await bcrypt.hash(tempPassword, BCRYPT_ROUNDS);
        // 읽은 뒤 다른 요청이 비밀번호를 바꿨다면 덮어쓰지 않는다. 세션 버전을 올려
        // 이전 비밀번호로 로그인해 있던 기기를 모두 끊는다.
        const updated = await prisma.user.updateMany({
            where: { id, passwordHash: target.passwordHash },
            data: { passwordHash, mustChangePassword: true, sessionVersion: { increment: 1 } },
        });
        if (updated.count !== 1) {
            return NextResponse.json({ error: '다른 곳에서 비밀번호가 바뀌었습니다. 목록을 새로고침한 뒤 다시 시도하세요.' }, { status: 409 });
        }

        const mail = buildTempPasswordEmail({
            tempPassword,
            roleLabel: MEMBER_ROLE_LABELS[role],
            loginUrl: `${new URL(request.url).origin}/login`,
            escapeHtml,
            kind: 'reset',
        });
        const emailSent = await sendMail({ to: target.email, subject: mail.subject, html: mail.html });
        if (!emailSent) {
            // 메일이 안 가면 회원은 새 비밀번호를 알 길이 없다. 이전 비밀번호를 되살려
            // 로그인 수단을 잃지 않게 한다(그사이 다른 변경이 있었다면 건드리지 않는다).
            await prisma.user.updateMany({
                where: { id, passwordHash },
                data: { passwordHash: target.passwordHash, mustChangePassword: target.mustChangePassword },
            });
            log.warn('임시 비밀번호 재발송 메일 실패', { userId: id });
            return NextResponse.json({
                error: '임시 비밀번호 메일을 보내지 못해 기존 비밀번호를 그대로 두었습니다. 메일 설정을 확인한 뒤 다시 시도하세요.',
            }, { status: 502 });
        }

        log.info('임시 비밀번호 재발송', { userId: id, role, adminId: adminResult.userId });
        return NextResponse.json({ success: true, emailSent: true });
    } catch (error: unknown) {
        return toErrorResponse(error, { log, message: '임시 비밀번호 재발송에 실패했습니다.' });
    }
}
