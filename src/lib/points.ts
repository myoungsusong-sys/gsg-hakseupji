import type { Grading, PointEntry, StudentTimetable } from '../types'
import { dateKey } from './dates'
import { TT_DAYS } from './timetable'

// ── 포인트 리워드 엔진 (1포인트 = 1원) ─────────────────────────────
// 자동 적립·차감은 저장하지 않고 학습 기록에서 매번 파생 계산한다 → 중복 적립·기록 불일치가 원천적으로 없다.
// 차감은 "그날 번 만큼만" 깎아 하루 합계가 마이너스로 내려가지 않게 한다(빚지면 포기해버리는 것 방지).
// 학원 지급분은 월 상한(기본 3만원)을 적용하고, 학부모 용돈은 상한 없이 별도 합산한다.

export const POINT_RULES = {
  block: 200,            // 시간표 블록 1개 완료
  perfectDay: 500,       // 그날 블록 전부 완료 (보너스)
  sheet100: 1000,        // 학습지 100점
  sheet80: 500,          // 학습지 80점 이상
  blockMissed: -100,     // 블록 미완료 (지난 날짜만)
} as const

export const MONTHLY_CAP = 30000   // 학원 지급분 월 상한 (원). 학부모 용돈은 제외.

export interface DayPoint {
  date: string
  items: { label: string; amount: number }[]
  earned: number      // 적립 합계
  deducted: number    // 차감 합계 (음수)
  net: number         // 그날 순액 (0 미만으로 내려가지 않음)
}

export interface MonthPoint {
  month: string           // YYYY-MM
  days: DayPoint[]        // 최신순
  academyRaw: number      // 상한 적용 전 학원 지급분 (자동 + 수동)
  academyAmount: number   // 상한 적용 후
  capped: boolean         // 상한에 걸렸는지
  parentAmount: number    // 학부모 용돈 (상한 없음)
  total: number           // 최종 지급 예정액
  manual: PointEntry[]
  parent: PointEntry[]
}

const ymOf = (d: string) => d.slice(0, 7)
function daysInMonth(month: string): string[] {
  const [y, m] = month.split('-').map(Number)
  const last = new Date(y, m, 0).getDate()
  return Array.from({ length: last }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)
}
function dayLabelOf(date: string): string {
  const d = new Date(date + 'T00:00:00')
  return TT_DAYS[(d.getDay() + 6) % 7]
}

// ── 정밀점검 T15 (12/01) ── 시간표를 고치면 지난 날 포인트도 새 시간표로 다시 계산되던 것 막기.
// 시간표를 저장할 때 바뀌기 전 요일별 칸 수를 blockHistory 에 남기고, 지난 날은 그 칸 수로 센다.
// 시간표가 처음 생기는 날도 «그 전엔 0칸»으로 남겨, 만든 날 이전 날짜에 «못 한 시간» 차감이 생기지 않게 한다.
function blockCounts(tt: StudentTimetable | undefined): Record<string, number> {
  const out: Record<string, number> = {}
  for (const d of TT_DAYS) out[d] = tt?.blocks?.[d]?.length ?? 0
  return out
}
export function withBlockHistory(
  prev: StudentTimetable | undefined, next: StudentTimetable, todayKeyStr: string,
): StudentTimetable {
  const hist = (prev?.blockHistory ?? next.blockHistory ?? []).slice()
  const before = blockCounts(prev), after = blockCounts(next)
  const changed = TT_DAYS.some(d => before[d] !== after[d])
  // 같은 날 여러 번 고치면 그날 첫 고침 전 칸 수만 남긴다(지난 날 기준은 하루에 하나).
  if (changed && !hist.some(h => h.until === todayKeyStr)) hist.push({ until: todayKeyStr, counts: before })
  const kept = hist.slice(-120)                     // 넉 달치 이상 고침이면 오래된 것부터 버림
  return kept.length ? { ...next, blockHistory: kept } : next
}
export function blocksOnDate(tt: StudentTimetable | undefined, date: string): number {
  const label = dayLabelOf(date)
  for (const h of (tt?.blockHistory ?? []).slice().sort((a, b) => a.until.localeCompare(b.until))) {
    if (date < h.until) return h.counts[label] ?? 0
  }
  return tt?.blocks?.[label]?.length ?? 0
}

// 그날 채점을 «한 장»으로 묶는 열쇠 — 교재는 같은 교재(쪽 범위를 나눠 채점해도 하루 한 번),
// 학습지는 같은 학습지(같은 날 여러 번 채점해도 한 번). 옛 이관 기록·열쇠 없는 기록은 건별.
function sheetKeyOf(g: Grading): string {
  if (g.imported) return `g:${g.id}`
  if (g.source === '학습지') return g.worksheetId ? `ws:${g.worksheetId}` : `g:${g.id}`
  return g.workbookId ? `wb:${g.workbookId}|${g.round ?? 1}` : `g:${g.id}`
}

// 하루치 자동 계산 — 시간표 완료/미완 + 그날 학습지 점수
function autoDay(
  date: string, todayKeyStr: string, timetable: StudentTimetable | undefined,
  studentId: string, ttChecks: Record<string, true>, gradings: Grading[],
): { label: string; amount: number }[] {
  const items: { label: string; amount: number }[] = []
  const nBlocks = blocksOnDate(timetable, date)
  if (nBlocks > 0) {
    let done = 0
    for (let i = 0; i < nBlocks; i++) if (ttChecks[`${studentId}|${date}|${i}`]) done++
    if (done > 0) items.push({ label: `공부 시간 ${done}칸 완료`, amount: POINT_RULES.block * done })
    if (done === nBlocks) items.push({ label: '오늘 계획 전부 완료 보너스', amount: POINT_RULES.perfectDay })
    // 미완 차감은 지난 날짜만 (오늘·미래는 아직 할 시간이 남았다)
    const missed = nBlocks - done
    if (missed > 0 && date < todayKeyStr) {
      items.push({ label: `못 한 시간 ${missed}칸`, amount: POINT_RULES.blockMissed * missed })
    }
  }
  // 학습지 점수 — 그날 «한 장»(같은 교재·같은 학습지)마다 한 번 (T15: 쪽 범위를 잘게 나눠 채점해도 +1,000원 한 번)
  const groups = new Map<string, Grading[]>()
  for (const g of gradings) {
    if (g.studentId !== studentId || dateKey(g.date) !== date) continue
    const k = sheetKeyOf(g)
    const arr = groups.get(k); if (arr) arr.push(g); else groups.set(k, [g])
  }
  for (const [k, gs] of groups) {
    // 🔴 선생님 승인 대기(AI 1차 채점)가 남아 있으면 아직 점수가 확정된 게 아니다.
    //    미리 포인트를 줬다가 승인 뒤에 뺏는 일이 없도록 확정될 때까지 건너뛴다 (2026-08-13).
    if (gs.some(g => g.results.some(r => r.pending))) continue
    // 같은 문항을 그날 여러 번 매겼으면 마지막 판정 하나만 센다.
    const byItem = new Map<string, boolean>(); let loose = 0, looseOk = 0
    for (const g of gs.slice().sort((a, b) => a.date.localeCompare(b.date))) {
      for (const r of g.results) {
        if (r.itemId) byItem.set(r.itemId, !!r.correct)
        else { loose++; if (r.correct) looseOk++ }
      }
    }
    const total = byItem.size + loose
    if (total === 0) continue
    const correct = [...byItem.values()].filter(Boolean).length + looseOk
    const score = Math.round((correct / total) * 100)
    const what = k.startsWith('wb:') ? '교재' : '학습지'
    if (score === 100) items.push({ label: `${what} 100점 (${total}문항)`, amount: POINT_RULES.sheet100 })
    else if (score >= 80) items.push({ label: `${what} ${score}점 (${total}문항)`, amount: POINT_RULES.sheet80 })
  }
  return items
}

export function computeMonth(
  studentId: string, month: string, todayKeyStr: string,
  timetable: StudentTimetable | undefined,
  ttChecks: Record<string, true>, gradings: Grading[], entries: PointEntry[],
): MonthPoint {
  const mine = entries.filter(e => e.studentId === studentId && ymOf(e.date) === month)
  const manual = mine.filter(e => e.kind === 'manual')
  const parent = mine.filter(e => e.kind === 'parent')

  const days: DayPoint[] = []
  for (const date of daysInMonth(month)) {
    if (date > todayKeyStr) continue                    // 미래는 계산하지 않음
    const items = autoDay(date, todayKeyStr, timetable, studentId, ttChecks, gradings)
    for (const e of manual) if (e.date === date) items.push({ label: e.reason || '선생님 조정', amount: e.amount })
    if (items.length === 0) continue
    const earned = items.filter(i => i.amount > 0).reduce((a, i) => a + i.amount, 0)
    const deducted = items.filter(i => i.amount < 0).reduce((a, i) => a + i.amount, 0)
    days.push({ date, items, earned, deducted, net: Math.max(0, earned + deducted) })
  }
  days.sort((a, b) => b.date.localeCompare(a.date))

  const academyRaw = days.reduce((a, d) => a + d.net, 0)
  const academyAmount = Math.min(academyRaw, MONTHLY_CAP)
  const parentAmount = parent.reduce((a, e) => a + e.amount, 0)
  return {
    month, days, academyRaw, academyAmount, capped: academyRaw > MONTHLY_CAP,
    parentAmount, total: academyAmount + parentAmount, manual, parent,
  }
}

export const won = (n: number) => `${n.toLocaleString('ko-KR')}원`
export function monthKeyOf(dateStr: string): string { return dateStr.slice(0, 7) }
