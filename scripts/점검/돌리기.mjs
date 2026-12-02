// 써밋온 배포 전 점검 — 앱 코드 그대로 전 문항 채점 시험. 쓰기: node scripts/점검/돌리기.mjs
import { createServer } from 'vite'
import { readFileSync, existsSync } from 'node:fs'
globalThis.fetch = async (u) => { const f = 'public/' + String(u).replace(/^\/+/, '').split('?')[0]; return existsSync(f) ? { ok: true, status: 200, json: async () => JSON.parse(readFileSync(f, 'utf8')) } : { ok: false, status: 404, json: async () => { throw new Error('404') } } }
const w = console.warn; console.warn = (...a) => { if (!String(a[0]).startsWith('pool')) w(...a) }
const s = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })
let fail = 1
try { fail = await (await s.ssrLoadModule('/scripts/점검/채점전수.ts')).run() } finally { await s.close() }
console.log(fail ? `✗ 고쳐야 할 문항 ${fail}개` : '✓ 전 문항 채점 시험 통과')
process.exit(fail ? 1 : 0)
