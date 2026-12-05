// 관리자가 평문 비밀번호를 다루지 않도록 서버가 만드는 임시 비밀번호.
// 계정 생성과 임시 비밀번호 재발송이 같은 규칙을 쓰도록 한곳에 둔다.
import { randomBytes } from 'crypto';

/** 사람이 옮겨 적을 임시 비밀번호. 헷갈리는 글자를 빼고 14자를 만든다. */
export function generateTempPassword(): string {
    const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
    const bytes = randomBytes(12);
    let out = '';
    for (let i = 0; i < 12; i++) out += alphabet[bytes[i] % alphabet.length];
    // lib/password-policy.ts 는 최소 길이만 요구한다(복잡도 규칙 없음). 필수는
    // 아니지만 숫자와 기호를 하나씩 덧붙여 둔다.
    return `${out}7!`;
}
