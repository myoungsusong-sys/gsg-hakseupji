// node --experimental-strip-types --import ./scripts/test-1201/ts-resolve.mjs scripts/test-1201/engType3.test.ts [gen-eng-h3.json 경로] — 🔤 영어 3유형·해설 줄 시험 (2026-12-01)
import { readFileSync } from 'node:fs'
import { eng3OfName, eng3OfType, engSolution, BLANK_CHECK, ENG3 } from '../../src/lib/engType3.ts'
import { CURRICULA } from '../../src/data/curriculum.ts'
let fail = 0, pass = 0
const ok = (c: boolean, m: string) => { console.log((c ? '통과 ' : '실패 ') + m); if (c) pass++; else fail++ }
ok(eng3OfName('빈칸에 들어갈 말(단어)') === '빈칸 추론' && eng3OfName('빈칸에 들어갈 말(구·절)') === '빈칸 추론' && eng3OfName('빈칸 두 개') === '빈칸 추론', '빈칸 추론 3개')
ok(eng3OfName('주어진 문장이 들어갈 위치') === '문장 삽입', '문장 삽입')
ok(eng3OfName('함축적 의미') === '함축 의미' && eng3OfName('밑줄 친 부분이 뜻하는 것') === '함축 의미', '함축 의미 2개')
ok(eng3OfName('빈칸에 알맞은 연결어') === null && eng3OfName('한 문장 요약 빈칸 채우기') === null && eng3OfName('본문 빈칸 채우기') === null && eng3OfName('문장 빈칸 채우기') === null, '연결어·요약·서술형 빈칸은 3유형 아님')
ok(eng3OfName('글의 순서로 알맞은 것') === null && eng3OfName('빈칸·흐름(빈칸·순서·지칭)') === null, '순서·뭉친 유형은 아님')
// 실제 유형 트리
const types: { id: string; name: string; subject?: string }[] = []
for (const c of CURRICULA) for (const u of c.units) for (const m of u.mids) for (const s of m.subs) for (const t of s.types) types.push({ id: t.id, name: t.name, subject: c.subject })
const h3 = types.filter((t) => t.id.startsWith('eng-h3-u'))
const by = (k: string) => h3.filter((t) => eng3OfType(t.id) === k).map((t) => t.id).join()
ok(by('빈칸 추론') === 'eng-h3-u0m3s0t0,eng-h3-u0m3s0t1,eng-h3-u0m3s0t2', '고3 영어 빈칸 추론 유형 값 = u0m3s0t0~2 → ' + by('빈칸 추론'))
ok(by('문장 삽입') === 'eng-h3-u0m2s1t0', '고3 영어 문장 삽입 유형 값 = u0m2s1t0')
ok(by('함축 의미') === 'eng-h3-u0m3s1t0,eng-h3-u0m3s1t1', '고3 영어 함축 의미 유형 값 = u0m3s1t0·t1')
const non = types.filter((t) => (t.subject ?? '수학') !== '영어' && eng3OfType(t.id))
ok(non.length === 0, `영어 아닌 과목은 3유형에 안 걸림(${non.length})`)
for (const g of ['eng-m1', 'eng-m2', 'eng-m3', 'eng-h1', 'eng-h2', 'eng-h3']) {
  const n = ENG3.map((k) => types.filter((t) => t.id.startsWith(g + '-u') && eng3OfType(t.id) === k).length)
  ok(n.join() === '3,1,2', `${g} 3유형 유형 수 3·1·2 → ${n.join('·')}`)
}
// 해설 줄
const B = 'eng-h3-u0m3s0t1', I = 'eng-h3-u0m2s1t0', H = 'eng-h3-u0m3s1t1'
let s = engSolution(B, '앞 문장이 원인이고 빈칸이 결과다.\n왜 이 답: ②는 «늦추다», ④는 «멈추다»라 정도가 다르다.')
ok(s.check === BLANK_CHECK && s.check === '빈칸 앞에 부정어(cannot 등)가 있나 확인', '빈칸: 첫 줄 점검 줄')
ok(s.why === '②는 «늦추다», ④는 «멈추다»라 정도가 다르다.' && s.body === '앞 문장이 원인이고 빈칸이 결과다.', '빈칸: «왜 이 답» 줄을 따로 뗌')
s = engSolution(B, '해설만 있는 옛 문항')
ok(s.check === BLANK_CHECK && s.why === undefined && s.body === '해설만 있는 옛 문항', '옛 문항: 점검 줄만 붙고 «왜 이 답»은 지어내지 않음')
s = engSolution(I, '지시어 this 가 가리키는 말.\n💡 왜 이 답? — ③ 뒤의 However 가 주어진 문장과 맞선다.')
ok(s.check === undefined && s.why === '③ 뒤의 However 가 주어진 문장과 맞선다.', '문장 삽입: 부정어 줄 없음 · «왜 이 답» 있음')
ok(engSolution(H, '주제에 맞춰 풀어 쓴다.').check === undefined, '함축 의미: 부정어 줄 없음')
s = engSolution('eng-h3-u1m0s0t0', '어법 해설\n왜 이 답: 그대로')
ok(s.check === undefined && s.why === undefined && s.body === '어법 해설\n왜 이 답: 그대로', '3유형 아닌 문항은 해설 그대로')
ok(engSolution(B, 'https://x/y.png').check === undefined, '그림 해설은 그대로')
ok(engSolution('m2-1-u0m0s0t0', '수학 해설').body === '수학 해설', '수학은 그대로')
const file = process.argv[2]
if (file) {
  const d = JSON.parse(readFileSync(file, 'utf8')) as any[]
  const n = ENG3.map((k) => d.filter((p) => eng3OfType(p.typeId) === k).length)
  console.log(`실데이터 ${file.split('/').pop()}: ${d.length}문항 중 ` + ENG3.map((k, i) => `${k} ${n[i]}`).join(' · '))
  ok(n[0] > 0 && n[1] > 0, '실데이터에 빈칸 추론·문장 삽입 문항이 있음')
  const bl = d.filter((p) => eng3OfType(p.typeId) === '빈칸 추론')
  ok(bl.every((p) => engSolution(p.typeId, p.solution).check === BLANK_CHECK || String(p.solution ?? '').startsWith('http')), `빈칸 추론 ${bl.length}문항 전부 점검 줄 붙음`)
  console.log(`  «왜 이 답» 줄이 든 문항: ${d.filter((p) => engSolution(p.typeId, p.solution).why).length} (12/2 뒤 생성분부터 채움)`)
}
console.log(fail ? `실패 ${fail}` : `전부 통과 (${pass})`); process.exit(fail ? 1 : 0)
