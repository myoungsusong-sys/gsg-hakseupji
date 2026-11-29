// 🔴 2026-11-30 정밀점검 S9·T16 — 공용 «목록» 설정(시험 일정·풀이 피드백·«화면이 이상해요» 신고·상담·진도표·포인트 …)을
//    통째로 쓰지 않고 «바뀐 항목만» 보낸다. 보낼 때 서버 최신을 읽어 id 로 그 항목만 넣고/고치고/빼서 CAS 로 쓴다(outbox imerge).
//    예전엔 기기마다 자기 화면의 배열을 setSetting 으로 통째 upsert 해서(마지막 쓰기가 이김),
//    두 학생이 비슷한 때 신고하면 먼저 낸 신고가, 두 선생님이 비슷한 때 상담을 적으면 앞사람 상담이 사라졌다.
//    배정(assignmentCmds)·학생별 칸(kmerge)과 같은 길이다. 몇 번을 다시 적용해도 결과가 같다(멱등).

/** outbox 에 저장되므로 함수 대신 이름으로 고른다 */
export type ItemSort = 'examDate' | 'weekDesc'
export interface ItemOpts {
  /** 새 항목을 앞에 넣는다(최신이 맨 앞인 목록) — 기본은 뒤에 붙임 */
  front?: boolean
  /** 최신 N개만 남긴다(front 면 앞에서, 아니면 뒤에서 N개) */
  cap?: number
  sort?: ItemSort
}

type Item = { id: string }
const idOf = (x: unknown): string | undefined =>
  (x && typeof x === 'object' && typeof (x as Item).id === 'string') ? (x as Item).id : undefined

const SORTS: Record<ItemSort, (a: any, b: any) => number> = {
  examDate: (a, b) => String(a?.days?.[0]?.date ?? '').localeCompare(String(b?.days?.[0]?.date ?? '')),
  weekDesc: (a, b) => String(b?.week ?? '').localeCompare(String(a?.week ?? '')),
}

/** 서버(또는 화면) 목록 위에 항목 변경을 얹는다. id 없는 옛 항목은 건드리지 않고 남긴다. */
export function mergeItems(cur: unknown, set: Item[], del: string[], o: ItemOpts = {}): unknown[] {
  const dels = new Set(del)
  let out: unknown[] = (Array.isArray(cur) ? cur : []).filter(x => { const id = idOf(x); return !(id && dels.has(id)) })
  const pos = new Map<string, number>()
  out.forEach((x, i) => { const id = idOf(x); if (id) pos.set(id, i) })
  const fresh: Item[] = []
  for (const it of set) {
    const i = pos.get(it.id)
    if (i != null) out[i] = it
    else { const j = fresh.findIndex(f => f.id === it.id); if (j >= 0) fresh[j] = it; else fresh.push(it) }
  }
  out = o.front ? [...[...fresh].reverse(), ...out] : [...out, ...fresh]
  if (o.sort) out = [...out].sort(SORTS[o.sort])
  if (o.cap != null && out.length > o.cap) out = o.front ? out.slice(0, o.cap) : out.slice(-o.cap)
  return out
}

/** 앞뒤 화면 목록을 비교해 바뀐 항목(참조가 달라진 것)과 빠진 id 를 뽑는다 */
export function diffItems<T extends Item>(prev: readonly T[], next: readonly T[]): { set: T[]; del: string[] } {
  const before = new Map(prev.map(x => [x.id, x]))
  const after = new Set(next.map(x => x.id))
  return {
    set: next.filter(x => before.get(x.id) !== x),
    del: prev.filter(x => !after.has(x.id)).map(x => x.id),
  }
}
