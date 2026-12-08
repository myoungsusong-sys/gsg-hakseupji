// 시험용 — 확장자 없는 import('./mastery')를 .ts·.tsx 로 찾아 준다. node --experimental-strip-types --import ./scripts/test-1201/ts-resolve.mjs <시험.ts>
import { registerHooks } from 'node:module'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
registerHooks({
  resolve(spec, ctx, next) {
    if (/^\.{1,2}\//.test(spec) && !/\.(ts|tsx|js|mjs|json)$/.test(spec) && ctx.parentURL) {
      for (const ext of ['.ts', '.tsx', '/index.ts']) {
        const u = new URL(spec + ext, ctx.parentURL)
        if (existsSync(fileURLToPath(u))) return next(u.href, ctx)
      }
    }
    if (spec.endsWith('.json')) return next(spec, { ...ctx, importAttributes: { type: 'json' } })
    return next(spec, ctx)
  },
})
