import type { MasteryState } from './mastery'
import { normalizeMastery } from './mastery'
import type { Retries } from './masteryRetry'
import { sessionsOf } from './masteryRetry'

/**
 * 📒 회독 칸 — 문항별 «맞힌 횟수 / 푼 횟수» (2026-12-01 유튜브 조사 반영)
 *
 * 학생이 같은 문제를 몇 번 풀어 몇 번 맞혔는지를 문항번호로 묶어 보여 준다(예 3/5).
 * 틀린 문항만 «🔁 틀린 것만 다시 풀기»로 모아 풀고, 같은 문항을 5번 맞히면 «이 문제는 넘어가도 됩니다»를 띄운다.
 *
 * ## 어디서 세나 (전부 읽기만 한다)
 *  ① 승강제 사다리 기록(masteries 의 log, 1~4층) — 0층 개념 빈칸은 문제가 아니라 안 센다
 *  ② 지난 시간 틀린 문제 다시 풀기 기록(masteryRetries)
 *  ③ «틀린 것만 다시 풀기»로 푼 기록 — 아래 HoedokMap(설정 칸 `masteryHoedok`, 키 `학생id|문항id`)
 *
 * 🔴 ③만 이 기능이 새로 쓰는 칸이다. 승강제 층·연속 정답·log, 다음 수업 다시 풀기(masteryRetries),
 *    채점 기록(gradings)은 건드리지 않는다 — «다시 풀기»로 맞혀도 사다리는 그대로다.
 */

/** 같은 문항을 이만큼 맞히면 «이 문제는 넘어가도 됩니다» */
export const HOEDOK_PASS = 5

/** «틀린 것만 다시 풀기»로 푼 횟수 — 문항 하나당 한 칸 */
export interface HoedokExtra {
  typeId: string
  floor: number
  /** 다시 풀기로 푼 횟수 */
  n: number
  /** 그중 맞힌 횟수 */
  ok: number
  lastOk: boolean
  /** 마지막으로 푼 시각(ISO) */
  lastAt: string
}
export type HoedokMap = Record<string, HoedokExtra | undefined>

export const hoedokKey = (studentId: string, problemId: string) => `${studentId}|${problemId}`

/** 문항 한 줄 — 화면 «문항별 풀이 기록» */
export interface HoedokRow {
  problemId: string
  typeId: string
  floor: number
  /** 푼 횟수 */
  n: number
  /** 맞힌 횟수 */
  ok: number
  /** 가장 최근 풀이가 맞았나 */
  lastOk: boolean
  lastAt: string
}

/** 저장된 칸을 그대로 믿지 않는다 — 빈 칸·옛 꼴이면 버린다 */
function cleanExtra(raw: unknown): HoedokExtra | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const r = raw as Partial<HoedokExtra>
  const n = Number(r.n), ok = Number(r.ok)
  if (!Number.isFinite(n) || n <= 0 || typeof r.lastAt !== 'string' || !r.lastAt) return undefined
  return {
    typeId: typeof r.typeId === 'string' ? r.typeId : '',
    floor: Number.isFinite(Number(r.floor)) ? Number(r.floor) : 1,
    n: Math.floor(n), ok: Math.max(0, Math.min(Math.floor(n), Number.isFinite(ok) ? Math.floor(ok) : 0)),
    lastOk: !!r.lastOk, lastAt: r.lastAt,
  }
}

/**
 * 그 학생의 문항별 회독 — 저장하지 않는 파생 값(세 기록에서 매번 다시 센다).
 * typeId 를 주면 그 유형 문항만. 최근에 푼 문항이 위로.
 */
export function hoedokRows(
  masteries: Record<string, MasteryState | undefined> | undefined,
  retries: Retries | undefined,
  extra: HoedokMap | undefined,
  studentId: string,
  typeId?: string,
): HoedokRow[] {
  const rows = new Map<string, HoedokRow>()
  const add = (pid: string, tId: string, floor: number, n: number, ok: number, lastOk: boolean, at: string) => {
    const r = rows.get(pid)
    if (!r) { rows.set(pid, { problemId: pid, typeId: tId, floor, n, ok, lastOk, lastAt: at }); return }
    r.n += n; r.ok += ok
    if (!r.typeId && tId) r.typeId = tId
    if (at > r.lastAt) { r.lastAt = at; r.lastOk = lastOk }
  }
  const pre = studentId + '|'
  for (const [k, raw] of Object.entries(masteries ?? {})) {
    if (!k.startsWith(pre)) continue
    const tId = k.slice(pre.length)
    const st = normalizeMastery(raw, studentId, tId)
    if (!st) continue
    for (const l of st.log) {
      if (!l?.at || !l.problemId || (l.floor ?? 0) < 1) continue
      add(l.problemId, tId, l.floor, 1, l.correct ? 1 : 0, !!l.correct, l.at)
    }
  }
  for (const s of sessionsOf(retries, studentId)) for (const it of s.items) {
    if (!it?.problemId || !it.at) continue
    add(it.problemId, it.typeId, it.floor, 1, it.correct ? 1 : 0, !!it.correct, it.at)
  }
  for (const [k, raw] of Object.entries(extra ?? {})) {
    if (!k.startsWith(pre)) continue
    const e = cleanExtra(raw)
    if (!e) continue
    add(k.slice(pre.length), e.typeId, e.floor, e.n, e.ok, e.lastOk, e.lastAt)
  }
  let out = [...rows.values()]
  if (typeId) out = out.filter((r) => r.typeId === typeId)
  return out.sort((a, b) => b.lastAt.localeCompare(a.lastAt))
}

/** 5번 맞혔나 — «이 문제는 넘어가도 됩니다» */
export const canSkip = (r: { ok: number } | undefined) => !!r && r.ok >= HOEDOK_PASS

/** «틀린 것만 다시 풀기» 거리 — 가장 최근 풀이가 틀림이고 아직 5번을 못 채운 문항. 먼저 틀린 것부터 */
export function wrongOnly(rows: HoedokRow[]): HoedokRow[] {
  return rows.filter((r) => !r.lastOk && !canSkip(r)).sort((a, b) => a.lastAt.localeCompare(b.lastAt))
}

/** 다시 풀기 결과 하나를 더한 새 칸 */
export function addHoedok(prev: HoedokExtra | undefined, typeId: string, floor: number, correct: boolean, at: string): HoedokExtra {
  const p = cleanExtra(prev)
  return { typeId: typeId || p?.typeId || '', floor, n: (p?.n ?? 0) + 1, ok: (p?.ok ?? 0) + (correct ? 1 : 0), lastOk: correct, lastAt: at }
}

/** 화면에 보이는 문항번호 — 문항 고유 id 그대로(기록·재풀이를 이 번호로 잇는다) */
export const problemNo = (problemId: string) => `#${problemId}`
