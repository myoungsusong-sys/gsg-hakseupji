// node --experimental-strip-types --import ./scripts/test-1201/ts-resolve.mjs scripts/test-1201/hoedok.test.ts — 📒 회독 칸·틀린 것만 다시 풀기 시험 (2026-12-01)
import { hoedokRows, wrongOnly, canSkip, addHoedok, hoedokKey, problemNo, HOEDOK_PASS } from '../../src/lib/hoedok.ts'
import { newMastery, step } from '../../src/lib/mastery.ts'
import { retryPlan, addRetryResult, retryKey } from '../../src/lib/masteryRetry.ts'
let fail = 0, pass = 0
const ok = (c: boolean, m: string) => { console.log((c ? '통과 ' : '실패 ') + m); if (c) pass++; else fail++ }
const S = 'stu1', T = 'm2-1-u0m0s0t0'
// 승강제: 1층에서 A 맞힘 · B 틀림(→0층) · 0층 개념은 기록 없음
let st = newMastery(S, T, 1)
st = step(st, 'A', true, '2026-11-28T10:00:00.000Z').next
st = step(st, 'B', false, '2026-11-28T10:05:00.000Z').next
const masteries = { [`${S}|${T}`]: st, [`other|${T}`]: step(newMastery('other', T, 1), 'A', false, '2026-11-28T09:00:00.000Z').next }
const frozen = JSON.stringify(masteries)
// 다음 수업 다시 풀기에서 B 를 또 틀림
const sess = addRetryResult(undefined, S, '2026-11-29', '2026-11-28', { problemId: 'B', typeId: T, floor: 1, wrongAt: '2026-11-28T10:05:00.000Z', correct: false, at: '2026-11-29T10:00:00.000Z' })
const retries = { [retryKey(S, '2026-11-29')]: sess }
const frozenR = JSON.stringify(retries)
let rows = hoedokRows(masteries, retries, {}, S)
const row = (id: string) => rows.find((r) => r.problemId === id)!
ok(rows.length === 2, '문항 2개(남의 기록은 안 섞임)')
ok(row('A').ok === 1 && row('A').n === 1 && row('A').lastOk, 'A 회독 1/1')
ok(row('B').ok === 0 && row('B').n === 2 && !row('B').lastOk, 'B 회독 0/2 (승강제 틀림 + 다시 풀기 틀림)')
ok(wrongOnly(rows).map((r) => r.problemId).join() === 'B', '틀린 것만 = B')
ok(hoedokRows(masteries, retries, {}, S, 'x-other-type').length === 0, '다른 유형으로 거르면 0')
ok(problemNo('B') === '#B', '문항번호 = #문항id')
// «틀린 것만 다시 풀기»로 B 를 맞힘 → 회독 1/3, 틀린 목록에서 빠짐
let extra: Record<string, any> = {}
const put = (pid: string, correct: boolean, at: string) => { const k = hoedokKey(S, pid); extra = { ...extra, [k]: addHoedok(extra[k], T, 1, correct, at) } }
put('B', true, '2026-12-01T10:00:00.000Z')
rows = hoedokRows(masteries, retries, extra, S)
ok(row('B').ok === 1 && row('B').n === 3 && row('B').lastOk, 'B 다시 풀어 맞힘 → 회독 1/3')
ok(wrongOnly(rows).length === 0, '맞히면 틀린 목록에서 빠짐')
// 또 틀리면 다시 들어옴
put('B', false, '2026-12-01T10:10:00.000Z')
rows = hoedokRows(masteries, retries, extra, S)
ok(row('B').ok === 1 && row('B').n === 4 && wrongOnly(rows).length === 1, 'B 또 틀림 → 1/4, 틀린 목록에 다시')
// 5번 맞히면 넘어가도 됩니다
for (let i = 0; i < 3; i++) put('B', true, `2026-12-01T11:0${i}:00.000Z`)
rows = hoedokRows(masteries, retries, extra, S)
ok(row('B').ok === 4 && !canSkip(row('B')), '4번 맞힘 — 아직 안내 없음')
put('B', true, '2026-12-01T11:10:00.000Z')
rows = hoedokRows(masteries, retries, extra, S)
ok(row('B').ok === HOEDOK_PASS && row('B').n === 8 && canSkip(row('B')), `B ${HOEDOK_PASS}/8 → «이 문제는 넘어가도 됩니다»`)
put('B', false, '2026-12-01T11:20:00.000Z')
rows = hoedokRows(masteries, retries, extra, S)
ok(wrongOnly(rows).length === 0, '5번 맞힌 문항은 그 뒤 틀려도 다시 풀기에 안 넣음(넘어가도 됨)')
// 기존 기록은 그대로
ok(JSON.stringify(masteries) === frozen, '승강제 기록(masteries) 한 글자도 안 바뀜')
ok(JSON.stringify(retries) === frozenR, '다시 풀기 기록(masteryRetries) 한 글자도 안 바뀜')
const p1 = JSON.stringify(retryPlan(masteries, retries, S, '2026-12-02'))
ok(p1 === JSON.stringify(retryPlan(masteries, retries, S, '2026-12-02')) && retryPlan(masteries, retries, S, '2026-12-02').due.length === 1, '다음 수업 다시 풀기 계획은 회독 칸과 무관(B 그대로 1문제)')
// 깨진 칸
ok(hoedokRows({ [`${S}|${T}`]: null as any }, undefined, { [hoedokKey(S, 'Z')]: { n: 'x' } as any, [hoedokKey(S, 'Y')]: undefined }, S).length === 0, '빈 칸·깨진 칸은 버림')
ok(addHoedok({ n: 2, ok: 9, lastOk: true, lastAt: 'a', typeId: T, floor: 1 }, T, 1, false, 'b').ok === 2, '맞힘 수는 푼 수를 못 넘음')
console.log(fail ? `실패 ${fail}` : `전부 통과 (${pass})`); process.exit(fail ? 1 : 0)
