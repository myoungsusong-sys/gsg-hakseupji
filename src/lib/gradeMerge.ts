import type { GradeResult } from '../types'

/** 같은 날·같은 쪽 채점 기록에 새 채점을 합친다(정밀점검 S6).
 *  · 앞 기록에만 있는 문항은 그대로 남긴다(예전엔 통째 바꿔 지워졌다).
 *  · 이번에 다시 채점한 문항은 새 결과로 바꾼다(다시 풀기 표시 attempts·retryAnswer·careless 도 새로 시작).
 *  · 순서는 앞 기록 순서를 지키고, 새 문항은 뒤에 붙인다. 같은 문항이 새 결과에 두 번 오면 뒤의 것. */
export function mergeGradeResults(prev: GradeResult[] | undefined, next: GradeResult[]): GradeResult[] {
  // 문항 번호(itemId)가 없는 옛 결과는 짝을 지을 수 없으니 그대로 둔다
  const nextById = new Map<string, GradeResult>()
  const loose: GradeResult[] = []
  for (const r of next) { if (r.itemId) nextById.set(r.itemId, r); else loose.push(r) }
  if (!prev || prev.length === 0) return [...nextById.values(), ...loose]
  const out: GradeResult[] = []
  const used = new Set<string>()
  for (const r of prev) {
    if (!r.itemId) { out.push(r); continue }
    if (used.has(r.itemId)) continue
    used.add(r.itemId)
    out.push(nextById.get(r.itemId) ?? r)
  }
  for (const [id, r] of nextById) if (!used.has(id)) out.push(r)
  return [...out, ...loose]
}
