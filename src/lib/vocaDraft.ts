// 🔤 영단어 시험 입력 임시저장 — 정밀점검 S12 (2026-11-30)
//   시험 도중 새로고침·탭 닫힘이면 쓴 답이 다 날아갔다. 이 기기 localStorage 에 «오늘·같은 시험·같은 문항 순서»일 때만 되살린다.
//   채점이 끝나(done) 저장되면 지운다. 날이 바뀌었거나 문항이 달라졌으면 버린다(엉뚱한 칸에 답이 들어가지 않게).

export type VocaDraftRow = { no: number; typed: string; ok?: boolean; retry?: string; ok2?: boolean }
export type VocaDraft = { date: string; phase: 'write' | 'result' | 'judge'; nos: number[]; rows: VocaDraftRow[] }

type KV = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
const ls = (): KV | null => { try { return typeof localStorage === 'undefined' ? null : localStorage } catch { return null } }

export const vocaDraftKey = (studentId: string, rowsKey: string) => `voca-draft:${studentId}:${rowsKey}`

export function writeVocaDraft(key: string, d: VocaDraft, kv: KV | null = ls()) {
  if (!kv) return
  // 아무것도 안 썼으면 남기지 않는다(빈 초안이 쌓이지 않게)
  if (d.phase === 'write' && !d.rows.some(r => r.typed.trim())) { kv.removeItem(key); return }
  try { kv.setItem(key, JSON.stringify(d)) } catch { /* 쿼터 초과 — 임시저장만 포기 */ }
}

export function readVocaDraft(key: string, today: string, nos: number[], kv: KV | null = ls()): VocaDraft | null {
  if (!kv) return null
  try {
    const raw = kv.getItem(key)
    if (!raw) return null
    const d = JSON.parse(raw) as VocaDraft
    const same = d && d.date === today && Array.isArray(d.nos) && Array.isArray(d.rows)
      && d.nos.length === nos.length && d.nos.every((n, i) => n === nos[i])
      && d.rows.length === nos.length && d.rows.every((r, i) => r && r.no === nos[i] && typeof r.typed === 'string')
      && ['write', 'result', 'judge'].includes(d.phase)
    if (!same) { kv.removeItem(key); return null }
    return d
  } catch { kv.removeItem(key); return null }
}

export function clearVocaDraft(key: string, kv: KV | null = ls()) { try { kv?.removeItem(key) } catch { /* 무시 */ } }
