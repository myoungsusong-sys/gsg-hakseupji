// 전 문항 수식($…$)이 깨지지 않고 그려지는가 — 12/02. 쓰기: npx tsx scripts/점검/수식전수.ts
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import katex from 'katex'
const ex: unknown[] = []; let bad = 0, n = 0, spans = 0; const byFile: Record<string, number> = {}
for (const f of readdirSync('public').filter(x => /^gen-.*\.json$/.test(x))) {
  for (const p of JSON.parse(readFileSync('public/' + f, 'utf8'))) {
    n++; let hit = false
    for (const s of [p.body, p.solution, p.answer, ...(p.choices ?? [])]) {
      for (const m of String(s ?? '').match(/\$[^$]+\$/g) ?? []) {
        if (!m.includes('\\') && /[A-Za-z]{3,}\s+[A-Za-z]{3,}\s+[A-Za-z]{2,}/.test(m)) continue
        spans++
        try { katex.renderToString(m.slice(1, -1), { throwOnError: true, strict: false }) }
        catch (e) { if (!hit) { hit = true; bad++; byFile[f] = (byFile[f] ?? 0) + 1; if (ex.length < 400) ex.push([f, p.id, m.slice(0, 80), String(e).slice(0, 90)]) } }
      }
    }
  }
}
console.log('문항', n, '수식', spans, '깨진 수식이 든 문항', bad)
console.log(Object.entries(byFile).sort((a, b) => b[1] - a[1]).slice(0, 12))
for (const x of ex.slice(0, 12)) console.log(x)
writeFileSync(process.env.HOME + '/dev/summiton-g-점검/수식전수_결과.json', JSON.stringify({ n, bad, byFile, ex }))
