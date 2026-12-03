// npx tsx scripts/test-1204/hintLeak.test.ts — 승강제 힌트가 정답을 흘리지 않는지(12/04 codex 검수: ⑩ 보기·«9.» 끝 마침표)
// MasteryRunner.tsx 는 화면 파일이라 함수를 내보내지 않는다 → 그 부분만 잘라 임시 모듈로 불러 시험한다
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const src = readFileSync(new URL('../../src/components/MasteryRunner.tsx', import.meta.url), 'utf8')
const i = src.indexOf('const CIRCLED'), j = src.indexOf('function hintOf')
const tmp = join(mkdtempSync(join(tmpdir(), 'hint-')), 'm.ts')
writeFileSync(tmp, 'type Problem = any\n' + src.slice(i, j) + '\nexport { answerValues, leaksAnswer }\n')
const f = await import(tmp)
let fail = 0; const ok = (c: boolean, m: string) => { console.log((c ? '통과 ' : '실패 ') + m); if (!c) fail++ }
const L = (sent: string, p: any) => f.leaksAnswer(sent, f.answerValues(p))
ok(L('계산하면 42가 됩니다.', { answer: '⑩', choices: ['1','2','3','4','5','6','7','8','9','42'] }), '⑩ 정답 보기 값 42 가 힌트에 있으면 거름')
ok(L('계산 결과는 9.', { answer: '9' }), '끝 마침표 «9.» 거름')
ok(L('가장 큰 수는 9', { answer: '⑤', choices: ['1','2','3','4','9'] }), '옛 사례 «…가장 큰 수는 9» 거름')
ok(!L('각 자리 숫자의 합은 7+□+2=9+□이다.', { answer: '9' }), '식의 한 조각 9+□ 는 안 거름')
ok(!L('9.5 를 반올림해 생각한다.', { answer: '9' }), '소수 9.5 는 9 로 안 봄')
ok(L('따라서 =9 이다.', { answer: '9' }), '«=9» 거름')
console.log(fail ? '불통과' : '전부 통과 6')
process.exit(fail ? 1 : 0)
