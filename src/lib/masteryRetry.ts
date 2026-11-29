import type { MasteryState } from './mastery'
import { normalizeMastery } from './mastery'
import { dateKey } from './dates'

/**
 * 🔁 지난 시간 틀린 문제 다시 풀기 (2026-11-29 명수쌤 지시)
 *
 *   «승강제로 학생들이 유형정복을 했어도 틀린문제들 있잖아 그거 다음날(다음수업시간) 시작할때
 *    다시 풀어서 한번더 이해도를 확인하고싶은데 방법만들어줘»
 *
 * ## 무엇을 다시 푸나
 * 승강제(유형 마스터) 사다리에서 **문제 단계(1~4층)** 에서 틀린 문항. 0층 개념 빈칸은 문제가 아니라 기록되지 않는다.
 * 그 유형을 끝내 정복했든 못 했든 상관없이 «틀렸던 문제» 자체를 한 번 더 확인한다.
 *
 * ## «다음 수업 시작»을 어떻게 아나
 * 학생 시간표의 수업 요일(classDays)은 비어 있는 학생이 많다. 그래서 **승강제를 푼 날 다음으로 앱에 들어온 날**을
 * 다음 수업으로 본다 — 지난 승강제 날(오늘보다 앞선 가장 최근 날)의 틀린 문제가 오늘의 «다시 풀기» 거리다.
 * 학습 홈 맨 위에 카드가 뜨고, 승강제 메뉴로 들어가면 이것부터 풀어야 오늘 사다리가 열린다.
 *
 * ## 또 틀리면
 * 다음 수업에 한 번 더 나온다(맞힐 때까지). 다만 다시 풀기에서 **3번** 틀린 문제는 학생 혼자 뚫기 어렵다고 보고
 * 더는 학생 앞을 막지 않는다 — 선생님 화면에 «선생님 설명 필요»로 올린다.
 *
 * ## 기록
 * 설정 칸 `masteryRetries` — 키 `학생id|다시 푼 날(YYYY-MM-DD)` → RetrySession. 승강제(masteries)처럼 학생별 칸 병합 저장.
 * 🔴 채점 기록(gradings)에 넣지 않는다 — 넣으면 포인트(학습지 100점·80점, 월말 현금 저금통)가 저절로 붙고
 *    오답 유형 큐·보고서 숫자까지 같이 움직인다. 다시 풀기는 «이해 확인»이지 새 학습지가 아니다.
 */

/** 다시 풀기에서 이만큼 틀리면 학생 앞을 막지 않고 선생님 설명으로 넘긴다 */
export const RETRY_MISS_LIMIT = 3
/** 지난 승강제 날이 이보다 오래됐으면(장기 결석·방학 뒤) 다시 풀기를 걸지 않는다 */
export const RETRY_LOOKBACK_DAYS = 14
/** 또 틀린 문제를 이월하는 최대 기간 — 너무 묵은 것은 승강제에서 다시 만나면 된다 */
export const RETRY_CARRY_DAYS = 30
/** 오래된 다시 풀기 기록은 저장할 때 지운다(설정 행이 끝없이 커지지 않게) */
export const RETRY_KEEP_DAYS = 60

export interface RetryItem {
  problemId: string
  typeId: string
  /** 승강제에서 틀렸던 층(1 기본 · 2 표준 · 3 심화 · 4 최상) */
  floor: number
  /** 다시 풀기 직전에 마지막으로 틀린 시각(ISO) — 승강제 또는 지난 다시 풀기 */
  wrongAt: string
  correct: boolean
  /** «모르겠어요»로 넘긴 것 — 틀림으로 센다 */
  unknown?: boolean
  answer?: string
  /** 다시 푼 시각(ISO) */
  at: string
}

export interface RetrySession {
  studentId: string
  /** 다시 푼 날(로컬 YYYY-MM-DD) */
  day: string
  /** 어느 수업의 틀린 문제였나 — 지난 승강제 날(로컬 YYYY-MM-DD) */
  fromDay: string
  items: RetryItem[]
}

export type Retries = Record<string, RetrySession | undefined>

/** 오늘 다시 풀 문제 한 줄 */
export interface RetryDueItem {
  problemId: string
  typeId: string
  floor: number
  wrongAt: string
  /** 지금까지 다시 풀기에서 틀린 횟수(0 = 승강제에서 처음 틀린 것) */
  misses: number
}

export interface RetryPlan {
  /** 오늘 다시 풀 문제(아직 안 푼 것) — 틀린 순서대로 */
  due: RetryDueItem[]
  /** 지난 승강제 날 — 카드에 «11월 27일 수업» 처럼 보인다. 없으면 '' */
  fromDay: string
  /** 오늘 이미 다시 푼 결과 */
  today?: RetrySession
  /** 다시 풀기에서 RETRY_MISS_LIMIT 번 틀려 선생님 설명으로 넘어간 문제 */
  needTeacher: RetryDueItem[]
}

export const retryKey = (studentId: string, day: string) => `${studentId}|${day}`

const shiftDay = (day: string, delta: number) => {
  const d = new Date(day + 'T00:00:00')
  d.setDate(d.getDate() + delta)
  return dateKey(d)
}

/** 그 학생의 다시 풀기 기록 — 날짜 오름차순 */
export function sessionsOf(retries: Retries | undefined, studentId: string): RetrySession[] {
  const out: RetrySession[] = []
  const pre = studentId + '|'
  for (const [k, s] of Object.entries(retries ?? {})) {
    if (!k.startsWith(pre) || !s || !Array.isArray(s.items)) continue
    out.push(s)
  }
  return out.sort((a, b) => a.day.localeCompare(b.day))
}

type Ev = { at: string; ok: boolean; typeId: string; floor: number; retry: boolean }

/**
 * 오늘의 다시 풀기 계획을 낸다. 저장하지 않는다(승강제 기록 + 다시 풀기 기록에서 매번 다시 계산하는 파생 값).
 *
 * 규칙
 *  · 거리 = 지난 승강제 날(오늘보다 앞선 가장 최근 날, 14일 안)에 1~4층에서 틀린 문항
 *          + 지난 다시 풀기에서 또 틀린 문항(30일 안, 3번 미만)
 *  · 문항마다 «오늘 전까지의 가장 최근 기록»이 틀림일 때만 낸다 — 그 뒤 승강제에서 다시 맞혔으면 이미 확인된 것
 *  · 오늘 이미 다시 푼 문항은 빼고 오늘 결과(today)로 돌린다
 */
export function retryPlan(
  masteries: Record<string, MasteryState | undefined> | undefined,
  retries: Retries | undefined,
  studentId: string,
  today: string = dateKey(new Date()),
): RetryPlan {
  const evs = new Map<string, Ev[]>()
  const push = (pid: string, e: Ev) => { const a = evs.get(pid); if (a) a.push(e); else evs.set(pid, [e]) }
  let lastDay = ''

  const pre = studentId + '|'
  for (const [k, raw] of Object.entries(masteries ?? {})) {
    if (!k.startsWith(pre)) continue
    const typeId = k.slice(pre.length)
    const st = normalizeMastery(raw, studentId, typeId)
    if (!st) continue
    for (const l of st.log) {
      if (!l?.at || !l.problemId) continue
      const d = dateKey(l.at)
      if (d < today && d > lastDay) lastDay = d
      if ((l.floor ?? 0) < 1) continue                      // 0층(개념)은 문제가 아니다
      push(l.problemId, { at: l.at, ok: !!l.correct, typeId, floor: l.floor, retry: false })
    }
  }

  const sessions = sessionsOf(retries, studentId)
  const todaySession = sessions.find((s) => s.day === today)
  for (const s of sessions) for (const it of s.items) {
    if (!it?.problemId || !it.at) continue
    push(it.problemId, { at: it.at, ok: !!it.correct, typeId: it.typeId, floor: it.floor, retry: true })
  }

  if (lastDay && lastDay < shiftDay(today, -RETRY_LOOKBACK_DAYS)) lastDay = ''
  const carrySince = shiftDay(today, -RETRY_CARRY_DAYS)
  const doneToday = new Set((todaySession?.items ?? []).map((x) => x.problemId))

  const due: RetryDueItem[] = []
  const needTeacher: RetryDueItem[] = []
  let fromLast = false        // 지난 승강제 날의 틀린 문제가 하나라도 있나(없으면 이월분만 — 카드 날짜를 지난 다시 풀기 날로)
  let carryDay = ''
  for (const [pid, list] of evs) {
    if (doneToday.has(pid)) continue
    const before = list.filter((e) => dateKey(e.at) < today).sort((a, b) => a.at.localeCompare(b.at))
    const latest = before[before.length - 1]
    if (!latest || latest.ok) continue
    const misses = before.filter((e) => e.retry && !e.ok).length
    const ladderWrongOnLast = !!lastDay && before.some((e) => !e.retry && !e.ok && dateKey(e.at) === lastDay)
    const carried = latest.retry && dateKey(latest.at) >= carrySince
    if (!ladderWrongOnLast && !carried) continue
    // 층은 승강제에서 틀린 층을 쓴다(다시 풀기 기록에도 그대로 실려 있다)
    const ladder = [...before].reverse().find((e) => !e.retry && !e.ok)
    const row: RetryDueItem = { problemId: pid, typeId: latest.typeId || ladder?.typeId || '', floor: ladder?.floor ?? latest.floor ?? 1, wrongAt: latest.at, misses }
    if (misses >= RETRY_MISS_LIMIT) { needTeacher.push(row); continue }
    due.push(row)
    if (!latest.retry) fromLast = true                                    // 가장 최근 틀림이 승강제 → 지난 승강제 날
    else if (dateKey(latest.at) > carryDay) carryDay = dateKey(latest.at)   // 가장 최근 틀림이 다시 풀기 → 그 다시 풀기 날
  }
  due.sort((a, b) => a.wrongAt.localeCompare(b.wrongAt))
  needTeacher.sort((a, b) => b.wrongAt.localeCompare(a.wrongAt))
  return { due, fromDay: fromLast ? lastDay : carryDay || lastDay, today: todaySession, needTeacher }
}

/** 결과 한 개를 오늘 기록에 더한 새 기록 — 같은 문항을 오늘 또 풀면 마지막 결과로 바꾼다 */
export function addRetryResult(prev: RetrySession | undefined, studentId: string, day: string, fromDay: string, item: RetryItem): RetrySession {
  const items = (prev?.items ?? []).filter((x) => x.problemId !== item.problemId)
  return { studentId, day, fromDay: prev?.fromDay || fromDay, items: [...items, item] }
}

/** 저장할 때 같이 지울 그 학생의 묵은 기록 키 */
export function staleRetryKeys(retries: Retries | undefined, studentId: string, today: string = dateKey(new Date())): string[] {
  const cut = shiftDay(today, -RETRY_KEEP_DAYS)
  return sessionsOf(retries, studentId).filter((s) => s.day < cut).map((s) => retryKey(studentId, s.day))
}

/** «11월 27일 (금)» */
export function dayLabelKo(day: string): string {
  if (!day) return ''
  const d = new Date(day + 'T00:00:00')
  return `${d.getMonth() + 1}월 ${d.getDate()}일 (${'일월화수목금토'[d.getDay()]})`
}
