// 전 문항 «정답 그대로 넣으면 정답 처리되는가» — 앱이 읽는 길(loadPool) 그대로. 12/02
// 쓰기: node scripts/점검/돌리기.mjs   (종료코드 1 = 고쳐야 할 것 있음)
import { readdirSync, writeFileSync, mkdirSync } from 'node:fs'
import { execSync } from 'node:child_process'
import { autoCorrect, isSelfGraded, choiceNums, toggleChoice } from '../../src/components/student/AnswerInput'
import { answerUnit, mathEqual } from '../../src/lib/mathAnswer'
import { answerParts, joinAnswerParts } from '../../src/lib/answers'
import { loadPool, POOL_COURSES, WANJA_COURSES, GEN_ONLY_COURSES } from '../../src/data/pool'
import { mergeKeys } from '../../src/lib/outbox'
import type { Problem } from '../../src/types'
const C: Record<string, number> = {}; const ex: Record<string, unknown[]> = {}
const bad = (k: string, f: string, p: Problem, why = '') => { C[k] = (C[k] ?? 0) + 1; (ex[k] ??= []).length < 300 && ex[k].push([f, p.id, String(p.answer).slice(0, 60), why.slice(0, 60)]) }
// 표기 차이 채점표 — [정답, 학생 답, 맞아야 하나]. 현장 문의로 고친 것은 여기에 한 줄씩 더한다.
const TABLE: [string, string, boolean][] = [
  ['Having finished her homework', 'having finished her homework.', true], ['Santiago’s determination', "Santiago's determination", true],
  ['ㄱ, ㄷ', 'ㄱㄷ', true], ['ㄱ, ㄷ', 'ㄷ, ㄱ', true], ['ㄱ, ㄹ, ㅂ', 'ㄱ,ㄹ,ㅂ', true], ['ㄱ, ㄹ, ㅂ', 'ㄱ, ㄹ', false], ['ㄱ, ㄷ', 'ㄱ, ㄴ', false], ['㉠, ㉢', '㉠㉢', true],
  ['②③', '②,③', true], ['②, ③', '③,②', true], ['②③', '②', false], ['②', '③', false],
  ['-3', '−3', true], ['3개', '3', true], ['1/2', '0.5', true], ['1,200원', '1200', true], ['H₂O', 'h2o', true], ['$\\frac{1}{2}$', '1/2', true], ['30°', '30', true],
  // 12/02 학생 쪽 점검 — 학생이 실제로 치는 모양
  ['45[세]', '45', true], ['45[세]', '45세', true], ['[x=]5', '5', true], ['[x=]5', 'x=5', true], ['[제]4[사분면]', '4', true], ['[제]4[사분면]', '제4사분면', true],
  ['SSS [합동]', 'SSS', true], ['2[시]42[분]31[초]', '2시 42분 31초', true], ['14[cm]1[mm]', '14cm 1mm', true], ['45[세]', '46', false], ['[x=]5', '6', false], ['10[초 후]', '10', true],
  ['2{2/3}', '2 2/3', true], ['2{2/3}', '8/3', true], ['2{2/3}', '22/3', false], ['{26/5}', '26/5', true], ['{26/5}', '5.2', true],
  ['x=0또는x=2', 'x=0, x=2', true], ['x=0또는x=2', '0, 2', true], ['x=0또는x=2', 'x=0', false], ['x>2ㅣ2<x', 'x>2', true], ['{26/5}ㅣ5.2', '5.2', true],
  ['x≥-5', '-5<=x', true], ['x≥-5', 'x>=-5', true], ['x≥-5', 'x<=-5', false], ['x>2', '2>x', false], ['@7,9,11', '7,9,11', true],
  ['O,X,X,O', 'X,O,X,O', false], ['O,X,X,O', 'oxxo', true], ['O,X,X,O', 'O, X, X, O', true], ['③,②,④,①,⑤', '①,②,③,④,⑤', false], ['③,②,④,①,⑤', '3,2,4,1,5', true], ['㉢,㉠,㉡', '㉠,㉡,㉢', false], ['㉢,㉠,㉡', '㉢㉠㉡', true],
  ['[1, 3]', '(1, 3)', false], ['@8,33', '8, 33', true], ['@8,33', '33, 8', false], ['x=0또는x=2', 'x=2 또는 x=0', true], ['3', '3개', true],
  ['135,589,375', '135, 589, 375', true], ['110[˚],120[˚],175[˚]', '110,120,175', true], ['135,589,375', '135, 589, 376', false], ['1,200', '1200', true],
  ['(2, 3)', '(3, 2)', false], ['2^5', '25', false], ['2(x+3)', '2x+3', false], ['(가) 그래프', '(나) 그래프', false], ['3', '4', false], ['광합성', '호흡', false],
]
const KEYPAD = '√π±°÷×≤≥≠∞∠△□○✕⊥∥∽≡→㉠㉡㉢㉣㉤㉥㉦²³'
const CH: Record<string, number> = {}; const CHX: Record<string, string[]> = {}
export async function run(): Promise<number> {
  // 설정 병합 저장 — 두 기기가 동시에 한 줄씩 더해도 둘 다 남는가
  { const J = JSON.stringify, fail = (m: string) => { C['설정 병합 저장 어긋남'] = (C['설정 병합 저장 어긋남'] ?? 0) + 1; console.log('  병합 ✗', m) }
    const srv = [{ id: 'a', v: 1 }, { id: 'b', v: 1 }]
    const afterA = mergeKeys(srv, { __arr: true, c: { id: 'c', v: 1 } }, [])          // 기기 A: c 더함
    const afterB = mergeKeys(afterA, { __arr: true, d: { id: 'd', v: 1 }, a: { id: 'a', v: 2 } }, ['b'])   // 기기 B(옛 목록에서): d 더하고 a 고치고 b 지움
    if (J(afterB) !== J([{ id: 'a', v: 2 }, { id: 'c', v: 1 }, { id: 'd', v: 1 }])) fail('목록 ' + J(afterB))
    if (J(mergeKeys(undefined, { __arr: 'front', x: { id: 'x' } }, [])) !== J([{ id: 'x' }])) fail('빈 목록')
    if (J(mergeKeys([{ id: 'a' }], { __arr: 'front', x: { id: 'x' } }, [])) !== J([{ id: 'x' }, { id: 'a' }])) fail('앞에 붙이기')
    if (J(mergeKeys({ s1: 1, s2: 2 }, { s3: 3 }, ['s1'])) !== J({ s2: 2, s3: 3 })) fail('칸 병합') }
  for (const [c, st, want] of TABLE) if (mathEqual(c, st) !== want) { C['표기 채점표 어긋남'] = (C['표기 채점표 어긋남'] ?? 0) + 1; (ex['표기 채점표 어긋남'] ??= []).push([c, st, want]); console.log('  채점표 ✗', JSON.stringify(c), '←', JSON.stringify(st), '기대', want) }
  const courses = [...new Set<string>([...POOL_COURSES, ...WANJA_COURSES, ...GEN_ONLY_COURSES])]
  const files = readdirSync('public').filter(x => /^gen-.*\.json$/.test(x)).map(x => x.slice(4, -5).replace(/-(fill|twin)$/, ''))
  const orphan = [...new Set(files)].filter(c => !courses.includes(c))
  // 앱 안 그림 파일 목록(받지 않은 그림도 저장소 목록으로 확인)
  const PUB = new Set(execSync('git ls-tree -r --name-only HEAD public', { maxBuffer: 1 << 28 }).toString().split('\n').map(x => x.slice('public'.length)))
  const figOk = (u: string) => !u.startsWith('/') || PUB.has(u.split('?')[0])
  let n = 0
  for (const f of courses) {
    const ps = await loadPool(f)
    if (!ps.length) { C['문항이 하나도 안 읽히는 과정'] = (C['문항이 하나도 안 읽히는 과정'] ?? 0) + 1; (ex['문항이 하나도 안 읽히는 과정'] ??= []).push(f); continue }
    for (const p of ps) {
    n++
    if (p.imageUrl && !figOk(p.imageUrl) && !(p as Problem & { noAnswer?: boolean }).noAnswer) bad('문제 그림 파일이 앱에 없음', f, p, p.imageUrl)
    for (const t of [p.body, p.solution, ...(p.choices ?? [])]) for (const m of String(t ?? '').matchAll(/\[\[그림:\/?(figs\/[^\]]+)\]\]/g)) if (!figOk('/' + m[1])) bad('본문·해설 그림 파일이 앱에 없음', f, p, m[1])
    if ((p as Problem & { noAnswer?: boolean }).noAnswer) { C['정답 없음 표시(출제에서 빠짐)'] = (C['정답 없음 표시(출제에서 빠짐)'] ?? 0) + 1; continue }
      try {
      const nums = p.kind === '객관식' ? choiceNums(p.answer) : []
      if (nums.length) {
        let v = ''; for (const k of nums) v = nums.length > 1 ? toggleChoice(v, '①②③④⑤⑥⑦⑧⑨⑩'[k - 1]) : '①②③④⑤⑥⑦⑧⑨⑩'[k - 1]
        if (!autoCorrect(p, v)) bad('객관식 정답 번호를 눌러도 오답', f, p, v)
        if (autoCorrect(p, nums[0] === 1 ? '②' : '①')) bad('객관식 틀린 번호가 정답 처리됨', f, p)
        continue
      }
      if (isSelfGraded(p)) continue
      if (!String(p.answer ?? '').trim()) { bad('주관식인데 정답이 비었음(무엇을 써도 오답)', f, p); continue }
      const parts = answerParts(p.answer)
      if (parts) { const v = joinAnswerParts(parts.map(x => x.value), p.answer); if (!autoCorrect(p, v)) bad('여러 칸 답 — 칸마다 정답을 써도 오답', f, p, v); continue }
      if (!autoCorrect(p, p.answer)) bad('주관식 정답을 그대로 써도 오답', f, p)
      { const a0 = String(p.answer).replace(/^@/, '')
        if (/\[[^\]\d]*\]/.test(a0)) {
          const v1 = a0.replace(/\s*\[[^\]\d]*\]\s*/g, ' ').replace(/\s+,/g, ',').trim(), v2 = a0.replace(/\[([^\]\d]*)\]/g, '$1')
          if (v1 && !autoCorrect(p, v1)) bad('대괄호 낱말을 빼고 값만 쓰면 오답', f, p, v1)
          if (!autoCorrect(p, v2)) bad('대괄호를 벗겨 낱말째 쓰면 오답', f, p, v2)
        }
        const mf = /^(\d+)\{(\d+)\/(\d+)\}$/.exec(a0)
        if (mf && !autoCorrect(p, `${mf[1]} ${mf[2]}/${mf[3]}`)) bad('대분수를 «2 2/3» 꼴로 쓰면 오답', f, p) }
      for (const ch of String(p.answer).replace(/\$[^$]*\$/g, '')) if (!/[\x20-\x7E가-힣ㄱ-ㅎㅏ-ㅣ\n]/.test(ch) && !KEYPAD.includes(ch)) { CH[ch] = (CH[ch] ?? 0) + 1; (CHX[ch] ??= []).length < 3 && CHX[ch].push(p.id + ' ' + String(p.answer).slice(0, 30)) }
      const u = answerUnit(p.answer)
      if (u) { const v = String(p.answer).replace(/\[[^\]]*\]\s*$/, '').replace(u.unit, '').replace(u.label, '').trim(); if (v && !autoCorrect(p, v)) bad('단위 뗀 값만 쓰면 오답(단위는 칸 밖에 보임)', f, p, v) }
      if ((p.kind as string) === '서술형') bad('서술형인데 기계 채점으로 감(스스로 채점 표시 없음)', f, p)
      else if (String(p.answer).length > 25) bad('주관식 정답이 25자 넘음(그대로 치기 어려움)', f, p)
    } catch (e) { bad('채점 함수가 죽음', '설정 병합 저장 어긋남', '문제 그림 파일이 앱에 없음', '본문·해설 그림 파일이 앱에 없음', '대괄호 낱말을 빼고 값만 쓰면 오답', '대괄호를 벗겨 낱말째 쓰면 오답', '대분수를 «2 2/3» 꼴로 쓰면 오답', '표기 채점표 어긋남', '객관식 틀린 번호가 정답 처리됨', f, p, String(e)) }
  }
}
  console.log('과정', courses.length, '· 전체 문항', n, '· 앱이 안 읽는 자료 파일(과정 목록에 없음)', orphan.length, orphan.slice(0, 12).join(' '))
  for (const [k, v] of Object.entries(C).sort((a, b) => b[1] - a[1])) console.log(String(v).padStart(7), k)
  console.log('키패드에도 한글 자판에도 없는 정답 글자:', Object.entries(CH).sort((a, b) => b[1] - a[1]).slice(0, 45).map(([c, n]) => `${c}×${n}`).join(' '))
  const dir = process.env.HOME + '/dev/summiton-g-점검'; mkdirSync(dir, { recursive: true })
  writeFileSync(dir + '/채점전수_결과.json', JSON.stringify({ n, C, ex, orphan, CH, CHX }))
  const FAIL = ['객관식인데 정답에 번호가 없음(무엇을 눌러도 오답)', '객관식 정답 번호를 눌러도 오답', '주관식인데 정답이 비었음(무엇을 써도 오답)', '여러 칸 답 — 칸마다 정답을 써도 오답', '주관식 정답을 그대로 써도 오답', '단위 뗀 값만 쓰면 오답(단위는 칸 밖에 보임)', '서술형인데 기계 채점으로 감(스스로 채점 표시 없음)', '채점 함수가 죽음', '설정 병합 저장 어긋남', '문제 그림 파일이 앱에 없음', '본문·해설 그림 파일이 앱에 없음', '대괄호 낱말을 빼고 값만 쓰면 오답', '대괄호를 벗겨 낱말째 쓰면 오답', '대분수를 «2 2/3» 꼴로 쓰면 오답', '표기 채점표 어긋남', '객관식 틀린 번호가 정답 처리됨', '문항이 하나도 안 읽히는 과정']
  return FAIL.reduce((s, k) => s + (C[k] ?? 0), 0)
}
