// ── 🧠 영어 서술형 대비 문장 외우기 ─────────────────────────────────────────
//
// 명수쌤 2026-11-29: «써밋온 앱에 영어 서술형대비 문장들 암기를 쉽게 할 수 있는 프로그램 추가하자»
//                    «게임처럼 해도 좋고 영어 문장암기를 쉽게 할 수 있게 만들어줘!»
//
// 한 문장을 네 단계로 깬다 (쉬운 것 → 어려운 것, 인출 연습 + 간격 반복):
//   A 👀 보고 듣기   — 문장·해석·문법 자리(형광)·본문 예문을 보고 🔊 듣는다 (기록 없음)
//   B 🧩 빈칸 채우기 — 문법 자리 낱말이 빈칸 → 낱말 조각을 눌러 채운다 (함정 조각 섞임) · 자판 없이 휴대폰으로 쉽게
//   C 🔀 문장 배열   — 우리말을 보고 뒤섞인 덩어리를 순서대로 누른다 (서술형 «배열 영작» 그대로)
//   D ✍️ 통째로 쓰기 — 우리말을 보고 문장 전체를 쓴다 (보스 단계, 대소문자·문장부호는 봐준다)
// 별 ★ = B·C 실수 없이 / D 처음에 힌트 없이 맞힘. 틀린 D 문장은 다음 날 «복습»으로 다시 나온다
// (맞히면 간격이 1·2·4·7일로 늘어난다 — 라이트너 상자).
//
// 🔴 단어시험(lib/voca.ts)과 같은 규약 — 새 저장소를 만들지 않는다.
//    결과는 평범한 Grading(교재 = 학생별 «영어문장 · <묶음>»)으로 남긴다. 하루 한 기록에 합친다.
//    itemId: sb-<문장id>(빈칸) · so-<문장id>(배열) · sw-<문장id>(쓰기)
//    배정만 Student.sentSets 에 저장한다(묶음의 forNames 에 이름이 있으면 저절로 배정).
import { dateKey } from './dates'
import { SENT_SETS } from '../data/engSentences'
import type { Grading, GradeResult, Student, Workbook } from '../types'

export interface SentPoint { id: string; lesson: string; short: string; name: string; textEx: string[] }
export interface SentItem {
  id: string; src: string; en: string; ko: string
  points: string[]; keys: string[]; traps?: string[]; note: string
}
export interface SentSet {
  id: string; title: string; short: string; desc: string; grade: string; book?: string
  forNames?: string[]; sources: string[]; points: SentPoint[]; items: SentItem[]
}

export { SENT_SETS }

// ── 배정 ─────────────────────────────────────────────────────────────────────
export const SENT_WB_PREFIX = '영어문장 · '
export const sentWorkbookName = (set: SentSet) => `${SENT_WB_PREFIX}${set.short}`
export const isSentWorkbookName = (name?: string) => !!name && name.startsWith(SENT_WB_PREFIX)
export function sentWorkbookOf(workbooks: Workbook[], studentId: string, set: SentSet): Workbook | undefined {
  return workbooks.find(w => w.studentId === studentId && w.name === sentWorkbookName(set))
}
export function isAutoAssigned(st: Pick<Student, 'name'>, set: SentSet): boolean {
  const n = (st.name ?? '').trim()
  return !!n && !!set.forNames?.some(x => x.trim() === n)
}
/** 이 학생에게 내준 묶음 — 선생님이 고른 것 + 이름으로 저절로 배정된 것 */
export function sentSetsFor(st: Pick<Student, 'name' | 'sentSets'>): SentSet[] {
  return SENT_SETS.filter(s => st.sentSets?.includes(s.id) || isAutoAssigned(st, s))
}

// ── 낱말 쪼개기 ──────────────────────────────────────────────────────────────
export interface Tok { t: string; sp: boolean }
/** 원문을 낱말로 — 띄어쓰기와 줄표(—)에서 끊는다. sp = 뒤에 띄어쓰기가 있었나(다시 붙여 보여 줄 때) */
export function tokenize(s: string): Tok[] {
  const out: Tok[] = []
  const re = /[^\s—]+—?|—/g
  let m: RegExpExecArray | null
  while ((m = re.exec(s))) out.push({ t: m[0], sp: /\s/.test(s[m.index + m[0].length] ?? '') })
  return out
}
export const joinToks = (ts: Tok[]) => ts.map((x, i) => x.t + (x.sp && i < ts.length - 1 ? ' ' : '')).join('')
/** 비교용 — 소문자, 둥근 따옴표·아포스트로피 통일, 앞뒤 문장부호 떼기 */
export function normTok(t: string): string {
  return t.toLowerCase().replace(/[’‘`´]/g, "'").replace(/[“”]/g, '"')
    .replace(/^[^a-z0-9]+/, '').replace(/[^a-z0-9]+$/, '')
}
/** 조각에 보일 글 — 앞뒤 문장부호만 떼고 대소문자는 그대로 */
export function coreTok(t: string): string {
  let s = t.replace(/^[“"‘(\[]+/, '').replace(/[.,;:!?”")\]—]+$/, '')
  if (/^‘/.test(t) && s.endsWith('’')) s = s.slice(0, -1)      // ‘Yes’ → Yes (소유격 customers’ 는 그대로)
  return s
}
const wordsOf = (s: string) => tokenize(s).map(x => normTok(x.t)).filter(Boolean)

/** 핵심 구문(keys)이 차지하는 낱말 번호 */
export function keyIndexes(item: SentItem): Set<number> {
  const toks = tokenize(item.en).map(x => normTok(x.t))
  const out = new Set<number>()
  for (const k of item.keys) {
    const kw = tokenize(k).map(x => normTok(x.t))
    for (let i = 0; i + kw.length <= toks.length; i++) {
      if (kw.every((w, j) => toks[i + j] === w)) { kw.forEach((_, j) => out.add(i + j)); break }
    }
  }
  if (!out.size) {
    // 핵심 자리를 원문에서 못 찾으면(자동 조립 문장) 가운데 낱말 넷을 빈칸으로 — 빈칸 단계가 멈추지 않게
    const idx = toks.map((w, i) => (w ? i : -1)).filter(i => i >= 0)
    const mid = Math.max(0, Math.floor(idx.length / 2) - 2)
    idx.slice(mid, mid + 4).forEach(i => out.add(i))
  }
  return out
}

/** 배열 단계 덩어리 — 4~9덩어리, 쉼표·줄표 뒤에서 먼저 끊는다 */
export function chunksOf(en: string): string[] {
  const ts = tokenize(en)
  const n = ts.length
  const c = Math.min(9, Math.max(4, Math.round(n / 3.2)))
  const size = Math.max(1, Math.ceil(n / c))
  const out: string[] = []
  let cur: Tok[] = []
  ts.forEach((x, i) => {
    cur.push(x)
    const punct = /[,;:—]["”’]?$/.test(x.t)
    const left = n - i - 1
    if (left > 0 && (cur.length >= size || (punct && cur.length >= Math.max(2, size - 1)))) {
      out.push(joinToks(cur)); cur = []
    }
  })
  if (cur.length) {
    // 마지막 덩어리가 한 낱말뿐이면 앞에 붙인다
    if (cur.length === 1 && out.length) out[out.length - 1] = `${out[out.length - 1]} ${joinToks(cur)}`
    else out.push(joinToks(cur))
  }
  return out
}

export function shuffle<T>(xs: T[], seed = Date.now()): T[] {
  const a = [...xs]
  let s = seed % 2147483647 || 1
  for (let i = a.length - 1; i > 0; i--) {
    s = (s * 16807) % 2147483647
    const j = s % (i + 1);
    [a[i], a[j]] = [a[j], a[i]]
  }
  return a
}
/** 섞었는데 원래 순서와 같으면 한 번 더 — 배열 문제가 그대로 나오면 안 된다 */
export function shuffleApart<T>(xs: T[], key: (x: T) => string): T[] {
  for (let k = 0; k < 6; k++) {
    const s = shuffle(xs, Date.now() + k * 7919)
    if (xs.length < 2 || s.some((x, i) => key(x) !== key(xs[i]))) return s
  }
  return [...xs].reverse()
}

// ── 통째로 쓰기 채점 ─────────────────────────────────────────────────────────
export interface WriteCheck { ok: boolean; marks: boolean[]; extra: string[]; typedWords: number; expectWords: number }
/**
 * 낱말 순서까지 같아야 정답 — 대소문자·문장부호·둥근 따옴표·띄어쓰기 개수는 봐준다.
 * marks = 원문 낱말마다 «맞게 썼나»(최장 공통 부분열로 맞춤) → 틀린 자리를 빨갛게 보여 준다.
 * extra = 원문에 없는데 더 쓴 낱말 — «make those … to question» 의 to 처럼 문법 실수가 여기서 드러난다.
 */
export function checkWrite(expect: string, typed: string): WriteCheck {
  const e = wordsOf(expect), t = wordsOf(typed)
  const dp = Array.from({ length: e.length + 1 }, () => new Array<number>(t.length + 1).fill(0))
  for (let i = e.length - 1; i >= 0; i--) for (let j = t.length - 1; j >= 0; j--) {
    dp[i][j] = e[i] === t[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
  }
  const marks = new Array<boolean>(e.length).fill(false)
  const usedT = new Array<boolean>(t.length).fill(false)
  let i = 0, j = 0
  while (i < e.length && j < t.length) {
    if (e[i] === t[j]) { marks[i] = true; usedT[j] = true; i++; j++ } else if (dp[i + 1][j] >= dp[i][j + 1]) i++; else j++
  }
  const extra = t.filter((_, k) => !usedT[k])
  return { ok: e.length === t.length && e.every((w, k) => w === t[k]), marks, extra, typedWords: t.length, expectWords: e.length }
}
/** 첫 글자 힌트 — «W______ h__ p_____» */
export function firstLetterHint(en: string): string {
  return tokenize(en).map(x => x.t.replace(/([A-Za-z])([A-Za-z’']*)/g, (_, a: string, b: string) => a + b.replace(/[A-Za-z]/g, '_'))).join(' ')
}

// ── 기록 읽기 ────────────────────────────────────────────────────────────────
export type SentStage = 'b' | 'o' | 'w' | 'f'   // f = 최종 암기 확인
export const sentItemId = (stage: SentStage, id: string) => `s${stage}-${id}`
export function parseSentItemId(itemId: string | undefined): { stage: SentStage; id: string } | null {
  const m = /^s([bowf])-(.+)$/.exec(itemId ?? '')
  return m ? { stage: m[1] as SentStage, id: m[2] } : null
}
export function isSentGrading(g: Pick<Grading, 'results'>): boolean {
  return g.results.length > 0 && g.results.every(r => !!parseSentItemId(r.itemId))
}

export type WriteMark = 'o' | 'tri' | 'x'
export interface SentProgress {
  stars: [boolean, boolean, boolean]   // 빈칸 · 배열 · 쓰기 — 한 번이라도 깨끗하게 깼나
  played: boolean
  lastWrite?: { mark: WriteMark; day: string; typed?: string }
  cleared: boolean                     // 쓰기를 한 번이라도 맞혔다(○·△) — 스테이지 통과 기준
  box: number                          // 라이트너 상자 0~4 (쓰기 기록으로)
  dueDay?: string                      // 다음 복습 날 (쓰기 기록이 있을 때만)
  xp: number
}
const INTERVAL = [1, 1, 2, 4, 7]       // 상자별 다음 복습까지 날 수
export const addDays = (day: string, n: number) => { const d = new Date(`${day}T12:00:00`); d.setDate(d.getDate() + n); return dateKey(d) }
const markOf = (r: GradeResult): WriteMark => (r.correct ? (r.careless ? 'tri' : 'o') : 'x')
const xpOf = (stage: SentStage, r: GradeResult) =>
  stage === 'f' ? (r.correct ? 40 : 0) : stage === 'w' ? (r.correct ? (r.careless ? 15 : 30) : 0) : (r.correct ? 10 : 5)

/** 한 묶음의 문장별 진행 — 그 학생의 «영어문장» 교재 기록만 본다 */
export function sentProgress(set: SentSet, gradings: Grading[], workbookId: string | undefined): Record<string, SentProgress> {
  const out: Record<string, SentProgress> = {}
  for (const it of set.items) out[it.id] = { stars: [false, false, false], played: false, cleared: false, box: 0, xp: 0 }
  if (!workbookId) return out
  const mine = gradings.filter(g => g.workbookId === workbookId).sort((a, b) => a.date.localeCompare(b.date))
  for (const g of mine) {
    const day = dateKey(g.date)
    for (const r of g.results) {
      const ref = parseSentItemId(r.itemId)
      const p = ref && out[ref.id]
      if (!p || !ref) continue
      p.played = true
      p.xp += xpOf(ref.stage, r)
      if (ref.stage === 'b' && r.correct) p.stars[0] = true
      if (ref.stage === 'o' && r.correct) p.stars[1] = true
      if (ref.stage === 'w' || ref.stage === 'f') {
        const mark = markOf(r)
        if (mark !== 'x') p.cleared = true
        if (mark === 'o') { p.stars[2] = true; p.box = Math.min(4, p.box + 1) } else p.box = 0
        p.lastWrite = { mark, day, typed: r.studentAnswer }
        p.dueDay = addDays(day, INTERVAL[p.box])
      }
    }
  }
  return out
}
/** 오늘 복습할 문장 — 쓰기 기록이 있고, 복습 날이 됐고, 오늘은 아직 안 쓴 것 (틀린 것부터) */
export function sentReviewQueue(set: SentSet, prog: Record<string, SentProgress>, today: string): SentItem[] {
  return set.items
    .filter(it => { const p = prog[it.id]; return !!p?.lastWrite && !!p.dueDay && p.dueDay <= today && p.lastWrite.day < today })
    .sort((a, b) => prog[a.id].box - prog[b.id].box || (prog[a.id].dueDay ?? '').localeCompare(prog[b.id].dueDay ?? ''))
}
export interface SentSummary { total: number; mastered: number; played: number; review: number; xp: number; level: number; todayCount: number; lastDay: string | null }
export function sentSummary(set: SentSet, prog: Record<string, SentProgress>, gradings: Grading[], workbookId: string | undefined, today: string): SentSummary {
  const ps = set.items.map(it => prog[it.id])
  const xp = ps.reduce((a, p) => a + p.xp, 0)
  const mine = workbookId ? gradings.filter(g => g.workbookId === workbookId) : []
  return {
    total: set.items.length,
    mastered: ps.filter(p => p.stars.every(Boolean)).length,
    played: ps.filter(p => p.played).length,
    review: sentReviewQueue(set, prog, today).length,
    xp, level: Math.floor(xp / 150) + 1,
    todayCount: mine.filter(g => dateKey(g.date) === today).reduce((a, g) => a + g.results.length, 0),
    lastDay: mine.map(g => dateKey(g.date)).sort().pop() ?? null,
  }
}
/** 오늘 기록에 결과를 합친다 — 같은 문장·같은 단계는 마지막 결과로 바꾼다 */
export function mergeSentResults(prev: GradeResult[], next: GradeResult[]): GradeResult[] {
  const ids = new Set(next.map(r => r.itemId))
  return [...prev.filter(r => !ids.has(r.itemId)), ...next]
}

// ═══════════════════════════════════════════════════════════════════════════════
// 🪜 스테이지 · 🏁 최종 암기 확인 · 🎆 정복  (명수쌤 11/29 «단계별로 해주고 최종 암기 확인까지 해서 정복 폭죽터트려줘»)
//   · 문장을 5개씩 스테이지로 묶는다(끝에 2개 이하가 남으면 앞 스테이지에 붙인다).
//   · 스테이지 통과 = 그 스테이지 모든 문장의 «쓰기»를 한 번이라도 맞힘(○·△). 앞 스테이지를 통과해야 다음이 열린다.
//   · 모든 스테이지를 통과하면 «최종 암기 확인»이 열린다 — 우리말만 보고 전 문장을 힌트 없이 한 번에 쓴다(sf-<문장id>).
//   · 같은 날 최종 확인 결과가 전 문장을 덮고 90% 이상 맞으면 «정복» 🎆. 최종에서 틀린 문장은 다음 날 복습으로 간다.
// ═══════════════════════════════════════════════════════════════════════════════
export const STAGE_SIZE = 5
export const CONQUER_RATE = 0.9
export function stagesOf<T>(items: T[]): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += STAGE_SIZE) out.push(items.slice(i, i + STAGE_SIZE))
  if (out.length > 1 && out[out.length - 1].length <= 2) { const last = out.pop()!; out[out.length - 1].push(...last) }
  return out
}
export interface StageInfo { no: number; items: SentItem[]; cleared: boolean; unlocked: boolean; stars: number; maxStars: number }
export function stageInfos(set: SentSet, prog: Record<string, SentProgress>): StageInfo[] {
  let prevCleared = true
  return stagesOf(set.items).map((items, i) => {
    const cleared = items.every(it => prog[it.id]?.cleared)
    const info = { no: i + 1, items, cleared, unlocked: prevCleared, stars: items.reduce((a, it) => a + (prog[it.id]?.stars.filter(Boolean).length ?? 0), 0), maxStars: items.length * 3 }
    prevCleared = prevCleared && cleared
    return info
  })
}
export interface FinalStatus { unlocked: boolean; conquered: boolean; best?: { day: string; right: number; total: number }; last?: { day: string; right: number; total: number } }
export function finalStatus(set: SentSet, stages: StageInfo[], gradings: Grading[], workbookId: string | undefined): FinalStatus {
  const unlocked = stages.length > 0 && stages.every(s => s.cleared)
  if (!workbookId) return { unlocked, conquered: false }
  const ids = new Set(set.items.map(it => it.id))
  let best: FinalStatus['best'], last: FinalStatus['last']
  for (const g of gradings.filter(x => x.workbookId === workbookId).sort((a, b) => a.date.localeCompare(b.date))) {
    const fs = g.results.filter(r => { const p = parseSentItemId(r.itemId); return p?.stage === 'f' && ids.has(p.id) })
    if (!fs.length) continue
    const rec = { day: dateKey(g.date), right: fs.filter(r => r.correct).length, total: fs.length }
    last = rec
    if (fs.length >= ids.size && (!best || rec.right / ids.size > best.right / ids.size)) best = rec
  }
  return { unlocked, conquered: !!best && best.right / ids.size >= CONQUER_RATE, best, last }
}
/** 학생 홈 카드용 — 묶음 문장 목록 없이 «영어문장» 교재 기록만으로 오늘 복습할 문장 수를 센다 */
export function sentDueCount(gradings: Grading[], workbookIds: string[], today: string): number {
  const wb = new Set(workbookIds)
  const state = new Map<string, { box: number; day: string }>()
  for (const g of gradings.filter(x => x.workbookId && wb.has(x.workbookId)).sort((a, b) => a.date.localeCompare(b.date))) {
    const day = dateKey(g.date)
    for (const r of g.results) {
      const p = parseSentItemId(r.itemId)
      if (!p || (p.stage !== 'w' && p.stage !== 'f')) continue
      const k = `${g.workbookId}|${p.id}`
      const cur = state.get(k) ?? { box: 0, day }
      cur.box = markOf(r) === 'o' ? Math.min(4, cur.box + 1) : 0
      cur.day = day
      state.set(k, cur)
    }
  }
  let n = 0
  for (const v of state.values()) if (v.day < today && addDays(v.day, INTERVAL[v.box]) <= today) n++
  return n
}
