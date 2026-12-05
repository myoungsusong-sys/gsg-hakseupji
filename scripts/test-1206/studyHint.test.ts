// node --experimental-strip-types --import ./scripts/test-1201/ts-resolve.mjs scripts/test-1206/studyHint.test.ts — 💡 힌트 단계 질문·✏️ 한 줄 메모 칸 (2026-12-06 유튜브 조사 반영)
import { hintQuestions, addHintTap, cleanNote, noteOf, studyKey, NOTE_MAX, leaksAnswer } from '../../src/lib/studyHint.ts'
let fail = 0, n = 0; const ok = (c: boolean, m: string) => { n++; console.log((c ? '통과 ' : '실패 ') + m); if (!c) fail++ }
const base: any = { id: 'p1', typeId: 't', body: '', answer: '3', choices: [] }
// 수학·과학 — steps 단계마다 한 줄, 정답 값은 가림
const m = hintQuestions({ ...base, steps: ['판별식 계산', '근의 공식에 넣기', 'x = 3'] }, '수학')
ok(m.length === 3, '수학 steps 3 → 질문 3')
ok(m[0] === '«판별식 계산» — 이 단계에서 먼저 구할 값이 뭘까요?', '질문 꼴 «(단계)» — 이 단계에서 먼저 구할 값이 뭘까요?')
ok(!m.some((q) => leaksAnswer(q, base)), '어느 질문에도 정답 3 없음')
ok(m[2].includes('x = ?'), '정답 든 단계는 = 뒤를 ? 로 가림')
ok(hintQuestions({ ...base, steps: ['3'] }, '수학').length === 0, '가려도 정답만 남는 단계는 버림 → 단추 숨김')
ok(hintQuestions({ ...base, steps: [] }, '수학').length === 0, '수학 steps 비면 [] (단추 숨김)')
ok(hintQuestions({ ...base, keyTerm: 'abc' }, '수학').length === 0, '수학은 keyTerm 만으론 안 뜸')
// 영어 — keyTerm 에서 두 단계
const e = hintQuestions({ ...base, answer: '②', choices: ['apple', 'pear tree'], keyTerm: 'cannot be ignored' }, '영어')
ok(e.length === 2 && e[0].includes('cannot be ignored'), '영어 keyTerm → 질문 2개, 첫 줄에 근거 낱말')
ok(!e.some((q) => q.includes('②') || q.includes('pear tree')), '영어 질문에 정답 번호·보기 글 없음')
ok(hintQuestions({ ...base, answer: '①', choices: ['pear tree'], keyTerm: 'the pear tree grew' }, '영어').length === 0, 'keyTerm 이 정답 보기 글을 품으면 숨김')
ok(hintQuestions({ ...base, steps: ['a'] }, '영어').length === 0, '영어 keyTerm 비면 [] (steps 있어도)')
ok(hintQuestions({ ...base, steps: ['a'], keyTerm: 'x' }, '국어').length === 0, '국어·사회 등은 안 뜸')
// 누른 횟수
const t1 = addHintTap(undefined, 'A'), t2 = addHintTap(t1, 'B')
ok(t1.n === 1 && t2.n === 2 && t2.lastAt === 'B', '누른 횟수 1→2')
ok(addHintTap({ n: NaN as any, lastAt: '' }, 'C').n === 1, '망가진 칸이면 1부터')
// 한 줄 메모
ok(cleanNote('  부호  \n 확인 ') === '부호 확인', '공백·줄바꿈 정리')
ok(cleanNote('   ') === null, '빈 글은 null(지움·넘어감)')
ok([...(cleanNote('가'.repeat(100)) ?? '')].length === NOTE_MAX, `${NOTE_MAX}자에서 자름`)
const map = { [studyKey('s1', 'p1')]: { problemId: 'p1', note: '부호', at: 'x' } }
ok(noteOf(map, 's1', 'p1') === '부호' && noteOf(map, 's2', 'p1') === '', '학생id|문항id 로만 찾음')
console.log(fail ? `불통과 ${fail}` : `전부 통과 ${n}`)
process.exit(fail ? 1 : 0)
