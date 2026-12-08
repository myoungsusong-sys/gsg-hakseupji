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

/*
 * ## 2026-11-30 유튜브 조사 반영 (근거 영상 8편 — 작업현황/유튜브조사_반영.md «써밋온 빈칸 채우기·교재»)
 *  ① 맞힌 문제도 «하루·사흘·일주일 뒤» 한 번씩 다시 낸다(간격 복습). 대상은 한 번이라도 틀렸던 문제뿐 —
 *     틀린 뒤 처음 맞힌 날(기준일)로부터 1·3·7일째 되는 날 이후 첫 수업에 나온다. 세 번 다 맞히면 졸업.
 *     하루 SPACED_DAILY_CAP 문제까지만(틀린 문제가 먼저). 복습에서 또 틀리면 보통 «틀린 문제»로 돌아간다.
 *  ② 틀린 문제는 단서를 «차례(단원) → 첫 글자 → 낱말 하나» 순서로 한 단계씩 보여 준다(retryHints).
 *  ③ 풀기 전에 RECALL_SECONDS 초 «먼저 떠올려 보세요» — 그동안은 답 칸이 잠긴다(화면 RetryRunner).
 *  ④ «헷갈렸어요(두 답 사이에서 망설였어요)» 표시 + 한 줄 메모(MEMO_MAX 자 — 틀린 단서·다음에 할 행동).
 *     표시한 문제는 맞혔어도 다음 회독에 다시 낸다. 회독마다 남은 오답·헷갈린 문제(+간격 복습)만 배정한다.
 *  ⑤ 첫 회독 정답률(지난 다시 풀기에서 처음 다시 푼 문제 기준, PACE_MIN_ITEMS 문제 이상일 때만)
 *     · PACE_HIGH(80%) 이상 → «줄임»: 간격 복습을 사흘·일주일 두 번으로, 하루 몫도 절반
 *     · PACE_LOW(40%) 미만 → «쉬운 단계로»: 단서 1단계를 처음부터 펼치고, 학생·선생님 화면에
 *       «다음 승강제는 기본 단계부터» 안내. 🔴 승강제 층 기록(masteries)은 건드리지 않는다 — 실제로 층을 내리는 건 선생님 손.
 */

/** 다시 풀기에서 이만큼 틀리면 학생 앞을 막지 않고 선생님 설명으로 넘긴다 */
export const RETRY_MISS_LIMIT = 3
/** 지난 승강제 날이 이보다 오래됐으면(장기 결석·방학 뒤) 다시 풀기를 걸지 않는다 */
export const RETRY_LOOKBACK_DAYS = 14
/** 또 틀린 문제를 이월하는 최대 기간 — 너무 묵은 것은 승강제에서 다시 만나면 된다 */
export const RETRY_CARRY_DAYS = 30
/** 오래된 다시 풀기 기록은 저장할 때 지운다(설정 행이 끝없이 커지지 않게) */
export const RETRY_KEEP_DAYS = 60
/** 맞힌 문제를 다시 내는 간격(틀린 뒤 처음 맞힌 날로부터 며칠째) — 하루·사흘·일주일 */
export const SPACED_DAYS = [1, 3, 7] as const
/** 첫 회독 정답률이 높을 때(«줄임») 쓰는 간격 — 하루 뒤는 건너뛴다 */
export const SPACED_DAYS_REDUCED = [3, 7] as const
/** 간격 복습은 하루 이만큼까지만(틀린·헷갈린 문제는 상한 없음) */
export const SPACED_DAILY_CAP = 10
/** 틀린 지 이만큼 지난 문제는 간격 복습 대상에서 뺀다 */
export const SPACED_WINDOW_DAYS = 45
/** 풀기 전에 먼저 떠올려 보는 시간(초) */
export const RECALL_SECONDS = 5
/** 한 줄 메모 글자 수 상한(20자 안팎) */
export const MEMO_MAX = 20
/** 첫 회독 정답률 기준 */
export const PACE_HIGH = 0.8
export const PACE_LOW = 0.4
export const PACE_MIN_ITEMS = 3

/** 다시 풀 까닭 — 틀린 문제 · 헷갈렸다고 표시한 문제 · 맞혔지만 간격 복습 */
export type RetryKind = 'wrong' | 'confused' | 'spaced'
/** 첫 회독 정답률에 따른 다음 회독 속도 */
export type RetryPace = 'reduce' | 'normal' | 'easier'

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
  /** 왜 냈나(없으면 옛 기록 = 'wrong') */
  kind?: RetryKind
  /** 몇 번째 다시 풀기였나(1 = 첫 회독) */
  round?: number
  /** «헷갈렸어요» — 두 답 사이에서 망설임. 맞혔어도 다음 회독에 다시 낸다 */
  confused?: boolean
  /** 한 줄 메모(틀린 단서·다음에 할 행동, MEMO_MAX 자) */
  memo?: string
  /** 풀이 시간(초) — 답 칸이 풀린 때부터 채점까지(«오래 걸린 문제» 칸, lib/slowItems) */
  sec?: number
  /** 본 단서 단계 수(0~3) */
  hints?: number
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
  /** 왜 내나 — 없으면 'wrong' */
  kind?: RetryKind
  /** 간격 복습이면 기준일로부터 며칠째 몫인가(1·3·7) */
  spacedDay?: number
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
  /** 까닭별 개수(due 기준) */
  counts: Record<RetryKind, number>
  /** 하루 몫을 넘어 내일로 미룬 간격 복습 수 */
  spacedLater: number
  /** 지난 다시 풀기의 첫 회독 정답률로 정한 속도 */
  pace: RetryPace
  /** 그 정답률(0~1) — 기준 문제 수가 모자라면 undefined */
  paceRate?: number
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

type Ev = { at: string; ok: boolean; typeId: string; floor: number; retry: boolean; confused?: boolean }

/**
 * 첫 회독 정답률 → 다음 회독 속도. items = 한 번의 다시 풀기 기록.
 * «첫 회독» = 그 문제를 처음 다시 푼 것(round 1, 간격 복습 제외). 옛 기록(round 없음)은 첫 회독으로 본다.
 */
export function paceOf(items: RetryItem[] | undefined): { pace: RetryPace; rate?: number; n: number } {
  // 헷갈림 재풀이·간격 복습은 «첫 회독»이 아니다 — 틀린 문제를 처음 다시 푼 것만 센다
  const first = (items ?? []).filter((x) => x && (x.kind ?? 'wrong') === 'wrong' && (x.round ?? 1) === 1)
  if (first.length < PACE_MIN_ITEMS) return { pace: 'normal', n: first.length }
  const rate = first.filter((x) => x.correct).length / first.length
  return { pace: rate >= PACE_HIGH ? 'reduce' : rate < PACE_LOW ? 'easier' : 'normal', rate, n: first.length }
}

/**
 * 오늘의 다시 풀기 계획을 낸다. 저장하지 않는다(승강제 기록 + 다시 풀기 기록에서 매번 다시 계산하는 파생 값).
 *
 * 규칙
 *  · 틀린 문제 = 지난 승강제 날(오늘보다 앞선 가장 최근 날, 14일 안)에 1~4층에서 틀린 문항
 *               + 지난 다시 풀기에서 또 틀린 문항(30일 안, 3번 미만)
 *  · 문항마다 «오늘 전까지의 가장 최근 기록»이 틀림일 때만 «틀린 문제» — 그 뒤 다시 맞혔으면 아래 둘 중 하나
 *  · 헷갈린 문제 = 가장 최근 다시 풀기에서 맞혔지만 «헷갈렸어요»로 표시(30일 안)
 *  · 간격 복습 = 한 번이라도 틀렸다가(45일 안) 맞힌 문항 — 처음 맞힌 날로부터 1·3·7일째(«줄임»이면 3·7일째)
 *               지난 뒤 첫 수업. 그 사이 다시 풀기에서 헷갈림 없이 맞힌 «다른 날» 수만큼 단계가 올라간다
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
    push(it.problemId, { at: it.at, ok: !!it.correct, typeId: it.typeId, floor: it.floor, retry: true, confused: !!it.confused })
  }

  // 속도 = 오늘 전 가장 최근 다시 풀기의 첫 회독 정답률
  const prevSession = [...sessions].reverse().find((s) => s.day < today)
  const pv = paceOf(prevSession?.items)
  const steps: readonly number[] = pv.pace === 'reduce' ? SPACED_DAYS_REDUCED : SPACED_DAYS
  const spacedCap = pv.pace === 'reduce' ? Math.ceil(SPACED_DAILY_CAP / 2) : SPACED_DAILY_CAP

  if (lastDay && lastDay < shiftDay(today, -RETRY_LOOKBACK_DAYS)) lastDay = ''
  const carrySince = shiftDay(today, -RETRY_CARRY_DAYS)
  const spacedSince = shiftDay(today, -SPACED_WINDOW_DAYS)
  const doneToday = new Set((todaySession?.items ?? []).map((x) => x.problemId))

  const wrong: RetryDueItem[] = []
  const confused: RetryDueItem[] = []
  const spaced: (RetryDueItem & { target: string })[] = []
  const needTeacher: RetryDueItem[] = []
  let fromLast = false        // 지난 승강제 날의 틀린 문제가 하나라도 있나(없으면 이월분만 — 카드 날짜를 지난 다시 풀기 날로)
  let carryDay = ''
  for (const [pid, list] of evs) {
    if (doneToday.has(pid)) continue
    const before = list.filter((e) => dateKey(e.at) < today).sort((a, b) => a.at.localeCompare(b.at))
    const latest = before[before.length - 1]
    if (!latest) continue
    const misses = before.filter((e) => e.retry && !e.ok).length
    // 층은 승강제에서 틀린 층을 쓴다(다시 풀기 기록에도 그대로 실려 있다)
    const ladder = [...before].reverse().find((e) => !e.retry && !e.ok)
    const base = { problemId: pid, typeId: latest.typeId || ladder?.typeId || '', floor: ladder?.floor ?? latest.floor ?? 1, wrongAt: latest.at, misses }

    if (!latest.ok) {
      const ladderWrongOnLast = !!lastDay && before.some((e) => !e.retry && !e.ok && dateKey(e.at) === lastDay)
      const carried = latest.retry && dateKey(latest.at) >= carrySince
      if (!ladderWrongOnLast && !carried) continue
      const row: RetryDueItem = { ...base, kind: 'wrong' }
      if (misses >= RETRY_MISS_LIMIT) { needTeacher.push(row); continue }
      wrong.push(row)
      if (!latest.retry) fromLast = true                                    // 가장 최근 틀림이 승강제 → 지난 승강제 날
      else if (dateKey(latest.at) > carryDay) carryDay = dateKey(latest.at)   // 가장 최근 틀림이 다시 풀기 → 그 다시 풀기 날
      continue
    }

    // 맞힘 — 헷갈렸다고 표시했으면 다음 회독에 다시
    if (latest.retry && latest.confused) {
      if (dateKey(latest.at) >= carrySince) confused.push({ ...base, kind: 'confused' })
      continue
    }

    // 맞힘 — 한 번이라도 틀렸던 문제면 간격 복습
    let lw = -1
    for (let i = before.length - 1; i >= 0; i--) if (!before[i].ok) { lw = i; break }
    if (lw < 0 || dateKey(before[lw].at) < spacedSince) continue
    // 기준일 = 틀린 뒤 «헷갈림 없이» 처음 맞힌 날(헷갈렸다고 한 날은 아직 안 굳은 것으로 본다)
    let ai = lw + 1
    while (ai < before.length && before[ai].confused) ai++
    if (ai >= before.length) continue
    const anchorDay = dateKey(before[ai].at)
    const reviewDays = new Set(before.slice(ai + 1).filter((e) => e.retry && e.ok && !e.confused && dateKey(e.at) > anchorDay).map((e) => dateKey(e.at)))
    const k = reviewDays.size
    if (k >= steps.length) continue                                         // 졸업
    const target = shiftDay(anchorDay, steps[k])
    if (today < target) continue
    spaced.push({ ...base, wrongAt: before[lw].at, kind: 'spaced', spacedDay: steps[k], target })
  }
  wrong.sort((a, b) => a.wrongAt.localeCompare(b.wrongAt))
  confused.sort((a, b) => a.wrongAt.localeCompare(b.wrongAt))
  spaced.sort((a, b) => a.target.localeCompare(b.target) || a.wrongAt.localeCompare(b.wrongAt))
  const spacedToday = spaced.slice(0, spacedCap).map(({ target: _t, ...r }) => r)
  needTeacher.sort((a, b) => b.wrongAt.localeCompare(a.wrongAt))
  const due = [...wrong, ...confused, ...spacedToday]
  return {
    due,
    fromDay: fromLast ? lastDay : carryDay || lastDay,
    today: todaySession,
    needTeacher,
    counts: { wrong: wrong.length, confused: confused.length, spaced: spacedToday.length },
    spacedLater: spaced.length - spacedToday.length,
    pace: pv.pace,
    paceRate: pv.rate,
  }
}

const STOP_WORDS = new Set(['이므로', '따라서', '그러므로', '그러나', '그리고', '하지만', '이다', '있다', '같다', '구하면', '정답', '풀이', '해설', '이때', '즉', '때문에', '그래서', '다음', '같이', '경우', '문제', '보기', '이다.', '한다', '된다'])

/** 수식 기호를 걷어 낸 답 글 */
function plainText(s: string): string {
  return s.replace(/\\\(|\\\)|\\\[|\\\]|\$/g, '').replace(/\\(frac|dfrac|sqrt|left|right|times|div|cdot)/g, ' ').replace(/[{}]/g, '').replace(/\s+/g, ' ').trim()
}

export interface RetryHint { step: 1 | 2 | 3; label: string; text: string }

/**
 * 틀린 문제의 단서 세 단계 — «차례(단원) → 첫 글자 → 낱말 하나».
 *  1 차례: 유형이 속한 단원(대단원 · 중단원). 없으면 유형 이름
 *  2 첫 글자: 정답의 첫 글자(객관식은 정답 보기 글의 첫 글자, 보기 글이 없으면 «①번대» 대신 «보기 번호는 직접»)
 *  3 낱말 하나: 정답이 두 낱말 이상이면 첫 낱말, 아니면 해설에서 열쇠 낱말 하나, 그것도 없으면 정답 글자 수
 */
export function retryHints(p: { answer?: unknown; choices?: string[] | null; solution?: string | null }, unitName: string, typeLabel = ''): RetryHint[] {
  const raw = String(p.answer ?? '').trim()
  let ans = raw
  const ci = '①②③④⑤'.indexOf(raw)
  if (raw.length === 1 && ci >= 0) ans = String(p.choices?.[ci] ?? '').trim()
  // 그림 답(또는 그림 보기)이면 글자 단서를 내지 않는다 — 주소 첫 글자가 새지 않게
  const isImg = /^(https?:|data:)|\.(png|jpe?g|webp|svg|gif)(\?.*)?$/i.test(ans) || /<img|!\[/.test(ans)
  const plain = isImg ? '' : plainText(ans)
  const unit = unitName || typeLabel
  const h1: RetryHint = { step: 1, label: '차례(단원)', text: unit ? `이 문제는 «${unit}» 단원이에요. 그 단원에서 배운 것을 떠올려 보세요.` : '지난 시간에 배운 단원을 떠올려 보세요.' }
  const first = [...plain][0]
  const h2: RetryHint = { step: 2, label: '첫 글자', text: first ? `정답은 «${first}»(으)로 시작해요.` : '이 문제는 첫 글자 단서가 없어요 — 해설 그림을 떠올려 보세요.' }
  const words = plain.split(/[\s,·]+/).filter(Boolean)
  let h3text = ''
  if (words.length >= 2) h3text = `정답의 첫 낱말은 «${words[0]}»예요.`
  else {
    const sol = String(p.solution ?? '')
    if (sol && !/^https?:/.test(sol)) {
      const cand = (plainText(sol).match(/[가-힣]{2,}/g) ?? []).filter((w) => !STOP_WORDS.has(w) && !(plain && (w.includes(plain) || plain.includes(w))))
      if (cand.length) h3text = `열쇠 낱말: «${cand[0]}»`
    }
    if (!h3text && plain) h3text = `정답은 ${[...plain.replace(/\s/g, '')].length}글자예요.`
    if (!h3text) h3text = '마지막 단서가 없어요 — 풀이를 처음부터 차근차근 써 보세요.'
  }
  return [h1, h2, { step: 3, label: '낱말 하나', text: h3text }]
}

/** 메모를 MEMO_MAX 자로 자른다(줄바꿈 없앰) */
export function clipMemo(s: string): string {
  return [...s.replace(/\s+/g, ' ').trimStart()].slice(0, MEMO_MAX).join('')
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
