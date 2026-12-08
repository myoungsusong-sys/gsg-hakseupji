// 🧮 지난 채점 고치기 — 어제(또는 다른 범위) 채점을 오늘 한 칸 고쳐도 기록이 불어나지 않게 (정밀점검 T10, 2026-12-01)
//
// 예전: 채점판은 이 학생·이 교재의 「모든」 채점을 불러와 표시하고, 한 칸이라도 누르면
//       화면에 보이는 표시 전부를 「오늘 기록」으로 새로 저장했다 →
//       어제 30문항 채점 + 오늘 한 칸 고침 = 오늘 기록 30문항이 또 생김 →
//       보고서 문항 수·오답 수·포인트(현금)가 두 번 셈. «전체 취소»도 오늘 기록만 비우고
//       어제 기록은 그대로라, 다시 열면 표시가 되살아났다.
// 지금: 문항마다 「그 표시를 가진 기록」(가장 최근 기록)을 주인으로 본다.
//   · 주인이 오늘 이 범위 기록이거나 주인이 없으면(새로 매김) → 오늘 기록에 넣는다(예전과 같음)
//   · 주인이 다른 기록(어제·다른 범위)이고 표시가 그대로면 → 아무 데도 다시 안 넣는다
//   · 주인이 다른 기록이고 표시가 바뀌었으면 → 그 기록 안에서 그 문항만 고친다(날짜 그대로)
//   · 표시를 지웠으면(미채점·전체 취소) → 그 문항을 가진 지난 기록들에서 빼낸다
// 「다시 풀기」는 회차(round)로 따로 기록되므로 같은 회차의 같은 문항은 「고치기」로 본다.
import type { GradeResult, Grading } from '../types'

export type Mark = '정답' | '오답' | '모름'

export function markOfResult(r: GradeResult): Mark {
  return r.unknown ? '모름' : r.correct ? '정답' : '오답'
}
export function hasStudentWork(r: GradeResult): boolean { return !!(r.studentAnswer || r.workImg) }
function resultOf(itemId: string, m: Mark, prev?: GradeResult): GradeResult {
  // 지난 기록의 다른 칸(학생 답·풀이 시간 등)은 버리지 않는다
  return { ...prev, itemId, correct: m === '정답', unknown: m === '모름' || undefined }
}

export interface PlanArgs {
  gradings: Grading[]          // 지금 알고 있는 이 학생·이 교재·이 회차 채점들(대기분 얹은 것)
  todayId: string              // 오늘 이 범위 기록 id(있던 것 또는 새로 만들 것)
  todayExists: boolean         // 오늘 이 범위 기록이 이미 있거나 만들기로 했는가
  inRangeIds: string[]         // 지금 범위의 문항 id
  next: Record<string, Mark | undefined>
}
export interface Plan {
  todayResults: GradeResult[]  // 오늘 이 범위 기록에 들어갈 결과(없으면 빈 배열)
  writeToday: boolean          // 오늘 기록을 저장해야 하는가
  patched: Grading[]           // 고친 지난 기록들(날짜 그대로)
}

export function planGradeSave(a: PlanArgs): Plan {
  const sorted = a.gradings.slice().sort((x, y) => x.date.localeCompare(y.date))
  // 문항 → 그 표시를 가진 가장 최근 기록 (화면 표시와 같은 규칙: 오래된→최신, 최신이 이김)
  const owner = new Map<string, Grading>()
  for (const g of sorted) for (const r of g.results) if (r.itemId) owner.set(r.itemId, g)
  const today = a.gradings.find(g => g.id === a.todayId)
  const todayPrev = new Map<string, GradeResult>()
  for (const r of today?.results ?? []) if (r.itemId) todayPrev.set(r.itemId, r)

  const edits = new Map<string, Map<string, GradeResult | null>>()   // 기록 id → 문항 id → 새 결과(null=빼기)
  const edit = (gid: string, itemId: string, r: GradeResult | null) => {
    let m = edits.get(gid); if (!m) { m = new Map(); edits.set(gid, m) }
    m.set(itemId, r)
  }
  const todayResults: GradeResult[] = []
  for (const id of a.inRangeIds) {
    const m = a.next[id]
    const own = owner.get(id)
    if (!m) {
      // 지웠다(미채점·전체 취소) → 오늘 기록에서 빠지고(아래에서 안 넣음), 이 문항을 가진 지난 기록
      // 모두에서도 빼낸다 — 안 그러면 다시 열 때 더 옛 기록의 표시가 되살아난다
      //   단, 학생이 낸 답·풀이 사진이 붙은 결과는 선생님 «취소»로 지우지 않는다(되돌릴 수 없는 손실 — T11 과 같은 이유)
      for (const g of sorted) {
        if (g.id === a.todayId) continue
        const r = g.results.find(x => x.itemId === id)
        if (r && !hasStudentWork(r)) edit(g.id, id, null)
      }
      const tp = todayPrev.get(id)
      if (tp && hasStudentWork(tp)) todayResults.push(tp)
      continue
    }
    if (!own || own.id === a.todayId) { todayResults.push(resultOf(id, m, todayPrev.get(id))); continue }
    const ownRes = own.results.find(r => r.itemId === id)!
    if (markOfResult(ownRes) !== m) edit(own.id, id, resultOf(id, m, ownRes))   // 그 기록 안에서 고침(날짜 그대로)
    // 표시 그대로면 아무 데도 다시 안 넣는다(두 번 세지 않게)
  }
  const patched: Grading[] = []
  for (const g of sorted) {
    const m = edits.get(g.id)
    if (!m) continue
    const results: GradeResult[] = []
    for (const r of g.results) {
      if (!r.itemId || !m.has(r.itemId)) { results.push(r); continue }
      const nr = m.get(r.itemId)
      if (nr) results.push(nr)
    }
    patched.push({ ...g, results })
  }
  return { todayResults, writeToday: todayResults.length > 0 || a.todayExists, patched }
}

// ── 학습지 채점(WorksheetPanel) ─────────────────────────────
// 학습지는 한 학생·한 학습지에 기록이 보통 하나다. 화면은 가장 최근 기록을 띄우므로
// 고치기도 그 기록 「안에서」 한다 — 오늘이 아니면 날짜를 그대로 둔다(오늘 기록이 새로 생기지 않게).
// 지운 문항: 학생 답·풀이 사진이 붙어 있으면 버리지 않고 «선생님 확인 대기»로 되돌리고,
//           붙은 게 없으면(선생님이 매기기만 한 것) 기록에서 뺀다.
export function sheetClearedResult(prev: GradeResult): GradeResult | null {
  if (hasStudentWork(prev)) {
    const { approvedAt: _a, ...rest } = prev
    return { ...rest, pending: 'teacher' }
  }
  return null
}

// ── 그룹 채점(GroupGrade) — 한 학생 줄을 고칠 때 결과 다시 만들기 (정밀점검 T11, 2026-12-01) ──
// 예전: 화면 문제 목록(list)에 있고 표시가 있는 문항만으로 결과를 새로 만들었다 →
//   · ○/✕를 바꾼 문항은 { itemId, typeId, correct } 만 남아 학생 답·풀이 사진·풀이 시간·AI 판정이 지워짐
//   · 문제은행이 덜 불러와져 list 에 없는 문항, itemId 없는 옛 결과는 통째로 빠짐
//   · 학생이 제출한 문항을 «취소»하면 학생 답·사진까지 사라짐
// 지금: 바꾼 칸만 고치고 나머지 칸은 그대로 둔다. list 에 없는 결과는 손대지 않는다.
//       지운 문항은 학생 답·사진이 있으면 «선생님 확인 대기»로 되돌린다(sheetClearedResult).
export function groupSaveResults(
  baseResults: GradeResult[],            // 화면이 읽은 최신 기록의 결과
  wsProblemIds: string[],                // 옛 기록(itemId 없음) 순서 해석용
  list: { id: string; typeId?: string }[],  // 지금 화면에 보이는 문제
  before: Map<string, 'o' | 'x'>,        // 바꾸기 전 표시
  after: Map<string, 'o' | 'x'>,         // 바꾼 뒤 표시
  nowIso: string,
): GradeResult[] {
  const shown = new Set(list.map(p => p.id))
  const typeOf = new Map(list.map(p => [p.id, p.typeId]))
  const out: GradeResult[] = []
  const done = new Set<string>()
  baseResults.forEach((r, i) => {
    const id = r.itemId ?? wsProblemIds[i]
    if (!id || !shown.has(id) || done.has(id)) { if (!id || !shown.has(id)) out.push(r); return }   // 화면 밖 결과는 그대로
    done.add(id)
    const b = before.get(id), v = after.get(id)
    if (b === v) { out.push(r); return }                         // 안 건드린 칸 — 원본 그대로
    if (!v) { const kept = sheetClearedResult({ ...r, itemId: id }); if (kept) out.push(kept); return }
    // 바꾼 칸 — 다른 칸(학생 답·사진·시간·AI 판정)은 두고 판정만 바꾼다. 선생님이 정했으니 승인 대기는 풀린다.
    const { pending: _p, unknown: _u, ...rest } = r
    out.push({ ...rest, itemId: id, typeId: r.typeId ?? typeOf.get(id), correct: v === 'o', at: nowIso,
      ...(r.pending ? { approvedAt: nowIso } : {}) })
  })
  for (const p of list) {                                       // 새로 매긴 칸
    if (done.has(p.id)) continue
    const v = after.get(p.id)
    if (v) out.push({ itemId: p.id, typeId: p.typeId, correct: v === 'o', at: nowIso })
  }
  return out
}
