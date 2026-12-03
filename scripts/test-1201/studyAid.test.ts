// node --experimental-strip-types --import ./scripts/test-1201/ts-resolve.mjs scripts/test-1201/studyAid.test.ts — 📋 3줄 요약·원인 태그 / 🧾 해설 칸 순서 시험 (2026-12-02 유튜브 조사 반영)
import { explainParts, causeOf, summary3, RESULT_CLOSING } from '../../src/lib/studyAid.ts'
let fail = 0, pass = 0
const ok = (c: boolean, m: string) => { console.log((c ? '통과 ' : '실패 ') + m); if (c) pass++; else fail++ }
const J = (x: unknown) => JSON.stringify(x)
const base: any = { id: 'p', typeId: 't', kind: '객관식', diff: 1, body: 'x', answer: '②', solution: '', source: '' }
// 해설 칸 순서
const mp = { ...base, choiceReasons: ['부호를 거꾸로 봄', '', '근을 하나만 셈'], keyTerm: '근의 공식', steps: ['판별식 계산', '근 구하기'] }
ok(J(explainParts(mp, '수학').map(x => x.key)) === J(['정답', '오답사유', '근거', '계산']), '수학 순서 정답→보기별 사유→근거→계산')
ok(J(explainParts(mp, '수학')[1].lines) === J(['① 부호를 거꾸로 봄', '③ 근을 하나만 셈']), '빈 사유 줄은 빼고 번호 유지')
ok(!explainParts(mp, '사회').some(x => x.key === '계산'), '계산 과정은 수학·과학만')
ok(explainParts(mp, '과학').some(x => x.key === '계산'), '과학은 계산 과정 있음')
ok(J(explainParts(base, '수학').map(x => x.key)) === J(['정답']), '사유·근거·계산 비면 칸 통째로 숨김')
ok(!J(explainParts(base, '수학')).includes('준비 중'), '«준비 중» 문구 없음')
ok(J(explainParts(mp, '수학', true).map(x => x.key)) === J(['근거', '계산']), '정답 비공개면 정답·보기별 사유 숨김')
ok(explainParts({ ...base, answer: 'https://x/a.png' }, '수학').length === 0, '그림 정답은 정답 줄 안 씀')
// 원인 태그
ok(causeOf({ ...base, answer: '12' }, '수학', '13') === '계산 실수', '숫자 답 다름 = 계산 실수')
ok(causeOf({ ...base, answer: '②', choices: ['3', '5', '7'] }, '수학', '③') === '계산 실수', '객관식 숫자 보기 = 계산 실수')
ok(causeOf({ ...base, body: 'a'.repeat(300) }, '영어', '①') === '지문 오독', '긴 영어 지문 = 지문 오독')
ok(causeOf(base, '과학', '①') === '개념 혼동', '나머지 = 개념 혼동')
ok(causeOf({ ...base, answer: '②', choices: ['3', '5', '7'] }, '수학', '') === '개념 혼동', '빈 답은 ①로 안 읽음(계산 실수 아님)')
ok(causeOf(undefined, '수학', '1') === '개념 혼동', '문항 없으면 개념 혼동')
// 3줄 요약
const s = summary3([{ no: 1, typeId: 'A', typeLabel: '덧셈', correct: true }, { no: 2, typeId: 'B', typeLabel: '뺄셈', correct: false }, { no: 3, typeId: 'B', typeLabel: '뺄셈', correct: true }, { no: 4, typeId: 'C', typeLabel: '곱셈', correct: false }])
ok(J(s) === J({ good: '덧셈', weak: '곱셈, 뺄셈', first: '2번, 4번', weakTypeIds: ['C', 'B'] }), '3줄 요약(약한 순)')
ok(summary3([{ no: 1, typeLabel: 'x', correct: true }]).first === '없어요', '다 맞으면 먼저 볼 문항 없어요')
ok(RESULT_CLOSING.endsWith('바랍니다'), '결과지 맺음 «바랍니다»')
console.log(fail ? `실패 ${fail} / 통과 ${pass}` : `전부 통과 ${pass}`)
process.exit(fail ? 1 : 0)
