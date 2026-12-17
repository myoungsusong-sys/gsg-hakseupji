import type { Diff, DiffMatrix, Kind, Problem } from '../types'
import { DIFFS } from '../types'
import { autoPickable } from './pickable'

// 같은 유형·같은 난이도 후보는 무작위로 섞어 고른다(피셔-예이츠).
// 🔴 2026-11-20: 파일 순서대로 앞에서부터 고르면 문제은행 끝에 새로 더한 문항(매쓰플랫 11/18 수집분 등)이
//    자동 출제에 거의 안 나왔다 — 초3-1 «시간의 뺄셈» 100문항을 만들면 새 문항 146개 중 0개.
function shuffleInPlace<T>(a: T[]): T[] {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

// 매쓰플랫 방식: 선택 난이도 → 비율 매트릭스로 난이도별 목표 문항 수 산출 후,
// 난이도 구간마다 유형(교육과정 순) 라운드로빈으로 선발. 부족분은 인접 난이도에서 보충.
export function pickProblems(
  pool: Problem[],
  count: number,
  focus: Diff,
  kind: 'all' | Kind,
  typeOrder: string[],
  matrix: DiffMatrix,
): Problem[] {
  pool = pool.filter(autoPickable)
  const filtered = pool.filter(p => kind === 'all' || p.kind === kind)
  if (filtered.length === 0) return []

  // 1) 난이도별 목표 수 (비율 → 반올림, 합 보정)
  const ratio = matrix[focus]
  const target: Record<Diff, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }
  let assigned = 0
  DIFFS.forEach((d, i) => {
    target[d] = Math.floor((count * ratio[i]) / 100)
    assigned += target[d]
  })
  // 잔여분은 비율 큰 순서로 배분
  const order = [...DIFFS].sort((a, b) => ratio[DIFFS.indexOf(b)] - ratio[DIFFS.indexOf(a)])
  let rest = count - assigned
  for (const d of order) { if (rest <= 0) break; target[d]++; rest-- }

  // 2) 난이도 구간별 유형 라운드로빈 선발
  const used = new Set<string>()
  const picked: Problem[] = []

  function pickFromDiff(d: Diff, need: number): number {
    if (need <= 0) return 0
    const byType = new Map<string, Problem[]>()
    for (const t of typeOrder) byType.set(t, [])
    for (const p of filtered) {
      if (p.diff === d && !used.has(p.id)) byType.get(p.typeId)?.push(p)
    }
    for (const list of byType.values()) shuffleInPlace(list)
    let got = 0, round = 0
    while (got < need) {
      let any = false
      for (const t of typeOrder) {
        const list = byType.get(t)!
        if (round < list.length) {
          any = true
          used.add(list[round].id)
          picked.push(list[round])
          got++
          if (got >= need) break
        }
      }
      if (!any) break
      round++
    }
    return got
  }

  let shortage = 0
  for (const d of DIFFS) shortage += target[d] - pickFromDiff(d, target[d])

  // 3) 부족분: 목표 난이도에서 가까운 순으로 아무 난이도에서나 보충
  if (shortage > 0) {
    const near = [...DIFFS].sort((a, b) => Math.abs(a - focus) - Math.abs(b - focus))
    for (const d of near) {
      if (shortage <= 0) break
      shortage -= pickFromDiff(d, shortage)
    }
  }

  // 4) 출제 순서: 교육과정(유형) 순 → 난이도 순
  picked.sort((a, b) => {
    const ta = typeOrder.indexOf(a.typeId), tb = typeOrder.indexOf(b.typeId)
    return ta !== tb ? ta - tb : a.diff - b.diff
  })
  return picked
}

// 유형별 균등 배분 + 난이도 비율 지키기 (2026-12-16)
// 🔴 예전엔 pickProblems 결과(유형 순 → 쉬운 난이도 순으로 정렬됨)를 앞에서부터 유형 상한으로 잘라서
//    유형마다 쉬운 문제만 남고 어려운 문제가 버려졌다. 모자란 몫도 같은 순서로 채워 또 쉬운 쪽으로 쏠렸다.
//    → «중»을 골라도 하·중하가 늘었다(선생님 «난이도가 안 맞는다»). 이제 난이도별 목표 수를 먼저 채운다.
export function pickEvenTypes(
  pool: Problem[],
  count: number,
  focus: Diff,
  kind: 'all' | Kind,
  typeOrder: string[],
  matrix: DiffMatrix,
): Problem[] {
  if (typeOrder.length === 0) return pickProblems(pool, count, focus, kind, typeOrder, matrix)
  const ratio = matrix[focus]
  const target: Record<Diff, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }
  let assigned = 0
  DIFFS.forEach((d, i) => { target[d] = Math.floor((count * ratio[i]) / 100); assigned += target[d] })
  const order = [...DIFFS].sort((a, b) => ratio[DIFFS.indexOf(b)] - ratio[DIFFS.indexOf(a)])
  let rest = count - assigned
  for (const d of order) { if (rest <= 0) break; target[d]++; rest-- }

  const cand = shuffleInPlace(pickProblems(pool, Math.max(count * 6, count + 60), focus, kind, typeOrder, matrix))
  const per = new Map<string, number>()
  const got: Record<Diff, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }
  const have = new Set<string>()
  const out: Problem[] = []
  const cap0 = Math.ceil(count / typeOrder.length)
  const take = (c: number, strict: boolean) => {
    for (const p of cand) {
      if (out.length >= count) break
      if (have.has(p.id) || (per.get(p.typeId) ?? 0) >= c) continue
      if (strict && got[p.diff] >= target[p.diff]) continue
      have.add(p.id); per.set(p.typeId, (per.get(p.typeId) ?? 0) + 1); got[p.diff]++; out.push(p)
    }
  }
  // 먼저 난이도 목표 안에서만 채운다 — 어려운 문제가 없는 유형이 있으면 다른 유형이 한 문제씩 더 맡는다(상한 +1)
  take(cap0, true); take(cap0 + 1, true)
  for (let c = cap0; out.length < count && c <= count; c++) take(c, false)
  out.sort((a, b) => {
    const ta = typeOrder.indexOf(a.typeId), tb = typeOrder.indexOf(b.typeId)
    return ta !== tb ? ta - tb : a.diff - b.diff
  })
  return out
}

// 쌍둥이: 같은 템플릿(twinGroup) / 유사: 같은 유형
export function twinProblems(pool: Problem[], current: Problem, usedIds: Set<string>): Problem[] {
  if (!current.twinGroup) return []
  return pool.filter(p =>
    p.twinGroup === current.twinGroup && p.id !== current.id && !usedIds.has(p.id))
}

export function similarProblems(pool: Problem[], current: Problem, usedIds: Set<string>): Problem[] {
  return pool.filter(p =>
    p.typeId === current.typeId && p.id !== current.id && !usedIds.has(p.id) &&
    (!current.twinGroup || p.twinGroup !== current.twinGroup))
}
