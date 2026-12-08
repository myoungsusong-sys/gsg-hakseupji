import { conceptCardsFor } from './mastery'
import { mathEqual } from './mathAnswer'

/**
 * 📝 백지 시험 — 개념·공식 줄에서 **숫자와 식만** 가리고 학생이 직접 적게 한다
 * (2026-11-23 유튜브 조사 반영 · 근거 영상 2편: 1등급 학생들의 «가리고 쓰기 → 빈칸 확인»).
 *
 *  · 개념카드는 0층 개념 빈칸과 같은 것(conceptCardsFor)을 쓴다 — 유형마다 늘 같은 카드.
 *  · `$…$` 수식 — 깊이 0 등호가 있으면 **우변만** 가린다(좌변은 단서로 남김, 0층 공식 빈칸과 같은 규칙).
 *    등호가 없으면 숫자나 연산이 든 수식만 통째로 가린다(`$a, b$` 같은 글자 이름은 안 가림).
 *  · 수식 밖 숫자 — 「약수가 2개」의 2 처럼 문장 속 수도 가린다.
 *  · 한 줄 3칸, 한 장 15칸까지. 칸이 없는 줄은 그대로 보여 준다(앞뒤 맥락).
 *  · 채점은 문제 채점과 같은 mathEqual(표기·순서·LaTeX 차이 허용). 승강제 기록(masteries)은 건드리지 않는다.
 */

export type BlankPart = { t: 'text'; s: string } | { t: 'blank'; i: number; math: boolean }
export interface BlankLine { title: string; full: string; parts: BlankPart[] }
export interface BlankItem { i: number; answer: string; math: boolean; line: number }
export interface BlankSheet { lines: BlankLine[]; items: BlankItem[] }

const PER_LINE = 3
const PER_SHEET = 15
const MAX_LINES = 10

function topLevelEq(s: string): number {
  let depth = 0
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (ch === '\\') { i++; continue }
    if (ch === '(' || ch === '{' || ch === '[') depth++
    else if (ch === ')' || ch === '}' || ch === ']') depth--
    else if (ch === '=' && depth === 0 && s[i + 1] !== '=') return i
  }
  return -1
}
function balanced(s: string): boolean {
  let d = 0
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (ch === '\\') { i++; continue }
    if (ch === '(' || ch === '{' || ch === '[') d++
    else if (ch === ')' || ch === '}' || ch === ']') { d--; if (d < 0) return false }
  }
  return d === 0
}
/** 숫자나 연산·지수·분수가 들어야 «식» — 글자 이름 하나(`a`)·`a, b` 는 가리지 않는다 */
const IS_FORMULA = (s: string) => {
  const bare = s.replace(/\\[a-zA-Z]+/g, ' ')
  if (!/[0-9A-Za-z가-힣]/.test(bare)) return false          // `$\times$` 처럼 기호뿐인 것
  return /\d/.test(s) || /[+\-^]|\\(?:times|div|frac|sqrt|cdot|pi)/.test(s)
}
/** 식 칸 보조 비교 — `a^{m}` 의 m 을 단위(미터)로 벗기는 채점기 처리에 걸리지 않게, 표기만 접어 글자 그대로 비교 */
const plain = (s: string) => s.replace(/\$/g, '').replace(/\\(?:times|cdot)|[×✕*·]/g, '*')
  .replace(/\\(?:left|right)|\\[;,!: ]/g, '').replace(/[{}\s\\]/g, '').toLowerCase()

export function buildBlankSheet(typeId: string): BlankSheet {
  const cards = conceptCardsFor(typeId)
  const lines: BlankLine[] = []
  const items: BlankItem[] = []
  type Cand = { t: 'text'; s: string } | { t: 'cand'; pre: string; answer: string; math: boolean; raw: string }
  for (const c of cards) {
    for (const full of c.lines) {
      if (lines.length >= MAX_LINES || items.length >= PER_SHEET) break
      // 1) 조각과 «가릴 수 있는 후보»를 모은다
      const cands: Cand[] = []
      for (const seg of full.split(/(\$[^$]+\$)/g)) {
        if (!seg) continue
        if (seg.startsWith('$') && seg.endsWith('$') && seg.length > 2) {
          const inner = seg.slice(1, -1)
          const eq = topLevelEq(inner)
          const rhs = eq > 0 ? inner.slice(eq + 1).trim() : ''
          if (eq > 0 && rhs && balanced(rhs) && IS_FORMULA(rhs)) cands.push({ t: 'cand', pre: `$${inner.slice(0, eq + 1)}$`, answer: rhs, math: true, raw: seg })
          else if (eq < 0 && IS_FORMULA(inner) && balanced(inner) && inner.length <= 40) cands.push({ t: 'cand', pre: '', answer: inner.trim(), math: true, raw: seg })
          else cands.push({ t: 'text', s: seg })
          continue
        }
        let last = 0
        for (const m of seg.matchAll(/\d+(?:\.\d+)?/g)) {
          if (m.index! > last) cands.push({ t: 'text', s: seg.slice(last, m.index) })
          cands.push({ t: 'cand', pre: '', answer: m[0], math: false, raw: m[0] })
          last = m.index! + m[0].length
        }
        if (last < seg.length) cands.push({ t: 'text', s: seg.slice(last) })
      }
      // 2) 한 줄 3칸 — 식을 먼저, 남은 자리에 문장 속 숫자(앞에서부터)
      const room = Math.min(PER_LINE, PER_SHEET - items.length)
      const idx = cands.map((x, k) => (x.t === 'cand' ? k : -1)).filter((k) => k >= 0)
      const isMath = (k: number) => (cands[k] as { math: boolean }).math
      const pick = new Set([...idx.filter(isMath), ...idx.filter((k) => !isMath(k))].slice(0, room))
      const parts: BlankPart[] = []
      cands.forEach((x, k) => {
        if (x.t === 'text') { parts.push(x); return }
        if (!pick.has(k)) { parts.push({ t: 'text', s: x.raw }); return }
        if (x.pre) parts.push({ t: 'text', s: x.pre })
        const i = items.length
        items.push({ i, answer: x.answer, math: x.math, line: lines.length })
        parts.push({ t: 'blank', i, math: x.math })
      })
      lines.push({ title: c.title, full, parts })
    }
  }
  // 칸이 하나도 없는 장은 백지 시험으로 낼 게 없다
  return items.length ? { lines, items } : { lines: [], items: [] }
}

/** 칸 하나 채점 — 문제 채점과 같은 판정(표기 차이 허용). 숫자 칸은 공백만 지우고 비교도 함께 */
export function gradeBlank(item: BlankItem, typed: string): boolean {
  const v = (typed ?? '').trim()
  if (!v) return false
  if (!item.math && v.replace(/\s+/g, '') === item.answer) return true
  if (item.math && plain(v) === plain(item.answer)) return true
  return mathEqual(item.math ? `$${item.answer}$` : item.answer, v)
}

/** 결과지 맺음 — 학원 현장 말, «바랍니다»로 맺는다 */
export function blankClosing(right: number, total: number): string {
  if (total && right === total) return '이 개념은 백지로도 모두 적었습니다. 이어서 기본 문제를 풀어 보시기 바랍니다.'
  if (right * 2 >= total) return '틀린 칸은 모범답안을 보고 세 번 따라 쓴 뒤, 한 번 더 백지로 외워 보시기 바랍니다.'
  return '아직 비어 있는 칸이 많습니다. 개념 정리를 소리 내어 한 번 읽고 따라 쓰기 양식으로 연습한 뒤 다시 도전하시기 바랍니다.'
}
