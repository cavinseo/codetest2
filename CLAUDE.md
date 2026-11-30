# codetest2 감리(수퍼바이저) 프로필

이 파일은 **감리 AI(Claude Code)** 용이다. 감리 작업(위임 프롬프트 작성, 완료 보고
검증, 병합)을 할 때는 `supervising-dual-ai-delivery` 스킬을 사용하고, 아래 프로젝트
값을 그 스킬의 자리에 채워 넣는다. 실행 AI(코딩)는 계획서(`docs/superpowers/plans/`)와
`AGENTS.md`를 따른다.

## 검증 게이트 (스킬의 "게이트" 자리)

```sh
npx tsc --noEmit && npx vitest run && npx next lint && npx eslint .
```

- `npx eslint .` 는 CI(`npm run lint`)와 같은 검사다. `next lint` 는 `tests/` 등을
  보지 않아, 로컬 게이트가 통과한 PR 이 CI 에서 `tests/worksheet-pdf-download.test.ts`
  의 `react/no-children-prop` 으로 실패했다(2026-11-30). 둘 다 돌린다.

- 신규 순수 모듈에는 `npx stryker run stryker.crap.config.json --mutate <파일>`을
  추가로 요구할 수 있다 — mutation score 100%가 기준.
- **뮤테이션 회귀 방지**: `stryker.crap.config.json` 의 `mutate` 목록에 이미 올라 있는
  파일을 수정한 Task 는 그 파일에 stryker 를 재실행하고 점수를 보고서 VERIFIED BY 에
  담는다. 게이트 3종(tsc·vitest·lint)은 뮤테이션 점수 하락을 잡지 못하기 때문이다 —
  실제로 `lib/ai/personal-vendors.ts` 가 100%에서 68.75%로 떨어진 채 계획서 두 개를
  통과했다(2026-08-30 감리 적발).
- 등가 뮤턴트(동작이 동일해 어떤 테스트로도 죽일 수 없는 뮤턴트)는 테스트를 비틀어
  맞추지 말고 `// Stryker disable next-line <Mutator>: <이유>` 주석으로 제외한다.
  이유 없는 disable 은 금지 — 감리 표본 1순위다.
  주의: `disable next-line` 은 **그 줄의 해당 뮤테이터 전체**를 끈다. 한 줄에 같은
  뮤테이터의 다른 뮤턴트가 있으면 이미 죽고 있던 것까지 분모에서 빠진다
  (`ConditionalExpression` 은 `true`/`false` 두 개를 만들고, 한 줄에 문자열이 둘이면
  `StringLiteral` 은 둘 다 꺼진다). disable 을 건 뒤 총 뮤턴트 수가 몇 개 줄었는지
  세어 의도한 개수와 맞는지 확인하고, 어긋나면 보고서에 적어라 — 100% 가 분모
  축소로 만들어질 수 있다.

## ⚠️ 최우선 환경 제약 — 원격 실DB

`.env`의 `POSTGRES_PRISMA_URL`은 **실데이터가 있는 원격 Supabase**다.

- **절대 금지**: `prisma migrate deploy`/`db push`/`studio`, DB에 쓰는 스크립트,
  **dev 서버 기동**(신설 API 라우트라도 dev 서버로 실기동 검증하지 않는다).
- **안전**: `npx prisma validate`, `npx prisma generate`.
- 화면·API 실기동 검증이 필요하면 감리자가 직접 수행하거나, 사용자의 실계정으로
  검증하는 단계로 명시적으로 이월한다. 실행 AI에게 위임하지 않는다.
- `npx prisma generate`가 `EPERM ... query_engine-windows.dll.node`로 실패하면
  dev 서버가 DLL을 잠근 것이다. 직접 죽이지 말고 **중단·보고** — 감리자가 서버를 내린다.

## 계획서 관례

- 신규 기능은 `docs/superpowers/plans/<날짜>-<슬러그>.md`에 Task 단위 계획서를 먼저
  커밋한다(예: `2026-08-25-personal-ai-keys.md`). 계획서가 각 Task의 정본이며 코드
  스니펫까지 담는다 — 위임 프롬프트는 이 계획서 절을 감싸는 형태로 작성한다.
- 계획서는 체크박스(`- [ ]`)로 Step을 추적한다. 완료 시 `- [x]`로 갱신해 코드와
  함께 커밋한다.
- 각 Task 완료 기준: `npx tsc --noEmit` 통과 + `npx vitest run` 전체 통과 +
  (해당 시) `npx next lint` 와 `npx eslint .` 통과.

## 결과 보고서 관례

- 실행 AI 는 Task 완료 보고서를 채팅이 아니라 **저장소 파일**로 남긴다:
  `docs/superpowers/reports/<계획서-슬러그>/task-<식별자>.md`
  (예: `docs/superpowers/reports/2026-08-25-member-ai-modes/task-b.md`)
- 보고서 형식은 위임 프롬프트의 `[산출물·보고]` 절 그대로
  (RESULT / FILES CHANGED / COMMIT / VERIFIED BY / DEVIATIONS / RISKS / QUESTIONS).
  VERIFIED BY 에는 각 게이트의 실행 명령과 출력 마지막 줄을 원문으로 담는다.
- 보고서는 **작업 커밋과 별도의 둘째 커밋**으로 남긴다
  (`docs: Task <식별자> 결과 보고서`). 작업 커밋 해시가 보고서 본문에 들어가야
  하므로 순서를 바꿀 수 없다. 두 커밋 후 `git status` 는 깨끗해야 한다.
- 감리자는 채팅 붙여넣기 대신 이 파일을 직접 읽어 판정한다. 사용자는
  "Task <식별자> 완료"라고만 알리면 된다.

## 저장소 관례

- 커밋 메시지는 한국어, 본문에 "왜"를 적는다. 트레일러: `Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>`.
- 들여쓰기 4칸, 주석은 한국어 "~다" 체(이유 중심 — 무엇을 하는지가 아니라 왜 그런지).
- 테스트는 `tests/` 평면 배치, Prisma는 `vi.mock('../lib/prisma', ...)`로 전부 mock.
- **키·비밀번호·이메일을 로그·응답 본문에 남기지 않는다**(`lib/logger.ts` 규칙) —
  API 키를 다루는 Task는 이것이 1순위 판정 표본이다.
- 브랜치 전략 미확정 — 현재는 단일 브랜치에 연속 커밋, push는 사용자 지시 시에만.
