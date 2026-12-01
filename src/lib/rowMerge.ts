/**
 * 🔴 정밀점검 T9 (2026-12-01): 행 자체가 자료인 표(예: 학부모 일일 보고서 hj_daily_notes)에
 * «바꾼 칸만» 얹는 변경. 보고서 화면을 열어 둔 채 한 글자만 고쳐도 행 전체를 통째로 써서
 * 그 사이 다른 과목 선생님이 저장한 한마디·등하원이 지워졌다. 이제 보낼 때 서버 최신을 읽고
 * 이 변경만 얹어 CAS 로 쓴다(outbox rmerge). 몇 번 다시 적용해도 결과가 같다(멱등).
 *   set : 최상위 칸 덮기          예) { checkIn: '15:02' }
 *   del : 최상위 칸 지우기        예) ['checkOut']
 *   sub : 한 단계 아래 칸 덮기    예) { bySubject: { 과학: { comment, nextPlan } } } — 다른 과목 칸은 그대로
 */
export type RowPatch = {
  set: Record<string, unknown>
  del: string[]
  sub: Record<string, Record<string, unknown>>
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

export function applyRowPatch(cur: unknown, p: RowPatch): Record<string, unknown> {
  const out: Record<string, unknown> = { ...(isObj(cur) ? cur : {}) }
  for (const k of p.del) delete out[k]
  Object.assign(out, p.set)
  for (const [k, inner] of Object.entries(p.sub)) out[k] = { ...(isObj(out[k]) ? out[k] as Record<string, unknown> : {}), ...inner }
  return out
}

/** 앞(a)에 아직 못 보낸 변경이 있을 때 뒤(b)를 이어 붙인다 — 결과는 a 다음 b 를 적용한 것과 같다 */
export function joinRowPatch(a: RowPatch, b: RowPatch): RowPatch {
  const set = { ...a.set }
  for (const k of b.del) delete set[k]
  Object.assign(set, b.set)
  const del = [...new Set([...a.del, ...b.del])].filter(k => !(k in b.set))
  const sub: Record<string, Record<string, unknown>> = {}
  for (const [k, v] of Object.entries(a.sub)) if (!(k in b.set) && !b.del.includes(k)) sub[k] = { ...v }
  for (const [k, v] of Object.entries(b.sub)) sub[k] = { ...(sub[k] ?? {}), ...v }
  return { set, del, sub }
}
