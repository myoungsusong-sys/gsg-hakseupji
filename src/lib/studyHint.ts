// 💡 틀린 문항 «힌트 보기» 단계 질문 · ✏️ «다음에 볼 점 한 줄» (2026-12-06 유튜브 조사 반영)
// 🔒 별도 칸 두 개만 쓴다 — studyHintTaps(누른 횟수)·studyNotes(한 줄). 키 = `학생id|문항id`.
//    승강제 채점(mastery.ts)·1·3·7일 재확인(masteryRetry.ts)·회독 칸(hoedok.ts)·채점 기록(gradings)·3줄 요약 원인 태그(studyAid.ts)는 읽지도 쓰지도 않는다.
import type { Problem } from '../types'

const CIRCLED = '①②③④⑤⑥⑦⑧⑨⑩'
const normMath = (x: string) => x.replace(/\$/g, '').replace(/\\[a-zA-Z]+/g, '').replace(/[{}\s]/g, '')
/** 정답 값(번호면 보기 글까지) — MasteryRunner 의 정답 흘림 거르기와 같은 규칙 */
function answerValues(p: Pick<Problem, 'answer' | 'choices'>): string[] {
  const ans = String(p.answer ?? '').trim()
  if (!ans) return []
  const out = [ans]
  const picks = [...ans].map((ch) => CIRCLED.indexOf(ch)).filter((i) => i >= 0)
  if (picks.length && p.choices?.length) for (const i of picks) if (p.choices[i]) out.push(String(p.choices[i]))
  return out.map(normMath).filter((v) => v.length > 0)
}
export function leaksAnswer(sentence: string, p: Pick<Problem, 'answer' | 'choices'>): boolean {
  const s = normMath(sentence)
  return answerValues(p).some((v) => {
    if (/^-?\d+(\.\d+)?$/.test(v)) return new RegExp(`(^|[^0-9.+\\-×÷*/^(])${v.replace('.', '\\.')}(?![0-9+\\-×÷*/^□a-zA-Z(]|\\.\\d)`).test(s)
    if ([...v].length === 1 && CIRCLED.includes(v)) return s.includes(v)   // ③ 같은 번호
    return v.length >= 2 && s.includes(v)
  })
}

const sciMath = (subject?: string) => subject === '수학' || subject === '과학'
/** 단계 문장에서 결과 자리(= 뒤·«이다/이므로» 앞 값)를 가린다 — 가려도 정답이 보이면 그 단계는 버린다 */
function maskStep(step: string, p: Pick<Problem, 'answer' | 'choices'>): string | null {
  let t = step.trim().replace(/[.。]\s*$/, '')
  if (!t) return null
  if (leaksAnswer(t, p)) {
    const eq = t.indexOf('=')
    if (eq > 0) t = `${t.slice(0, eq).trim()} = ?`
    else return null
  }
  if (leaksAnswer(t, p)) return null
  return t.length > 90 ? `${t.slice(0, 88)}…` : t
}

/**
 * 틀린 문항 힌트 질문 — 누를 때마다 한 줄씩. 정답은 절대 안 넣는다.
 *  · 수학·과학: 계산 과정(steps) 칸 단계마다 «(단계)» — 이 단계에서 먼저 구할 값이 뭘까요?
 *  · 영어: 근거 낱말(keyTerm) 칸 → «지문에서 … 이 든 문장을 찾아볼까요?» → «그 문장이 말하는 내용과 가장 가까운 보기는?»
 *  · 칸이 비었거나(또는 다 정답을 흘려 버려지면) [] → 화면에서 단추를 숨긴다.
 */
export function hintQuestions(p: Problem, subject?: string): string[] {
  if (sciMath(subject)) {
    const st = (Array.isArray(p.steps) ? p.steps : []).map((x) => String(x ?? '').trim()).filter(Boolean)
    const out: string[] = []
    for (const s of st) {
      const m = maskStep(s, p)
      if (m) out.push(`«${m}» — 이 단계에서 먼저 구할 값이 뭘까요?`)   // 단계 번호는 화면 «힌트 N»이 붙인다(«3단계»가 정답 3처럼 보이지 않게)
    }
    return out
  }
  if (subject === '영어') {
    const k = String(p.keyTerm ?? '').trim()
    if (!k || leaksAnswer(k, p)) return []
    const kk = k.length > 80 ? `${k.slice(0, 78)}…` : k
    return [
      `지문에서 «${kk}»이(가) 든 곳을 찾아볼까요? 그 부분이 무엇을 말하고 있을까요?`,
      '그 부분이 말하는 내용과 가장 가까운 보기는 어느 것일까요? 내 답과 비교해 보세요.',
    ]
  }
  return []
}

// ── 별도 칸 ───────────────────────────────────────────
export const studyKey = (studentId: string, problemId: string) => `${studentId}|${problemId}`

/** 힌트 단추 누른 횟수 */
export interface HintTap { n: number; lastAt: string }
export type HintTapMap = Record<string, HintTap | undefined>
export function addHintTap(prev: HintTap | undefined, at: string): HintTap {
  const n = Number(prev?.n)
  return { n: (Number.isFinite(n) && n > 0 ? n : 0) + 1, lastAt: at }
}

/** «다음에 볼 점 한 줄» */
export const NOTE_MAX = 60
export interface StudyNote { problemId: string; note: string; at: string }
export type StudyNoteMap = Record<string, StudyNote | undefined>
/** 앞뒤 공백·줄바꿈 정리, 글자 수 자름. 비면 null(= 지운다) */
export function cleanNote(raw: string): string | null {
  const t = [...String(raw ?? '').replace(/\s+/g, ' ').trim()].slice(0, NOTE_MAX).join('')
  return t ? t : null
}
export function noteOf(map: StudyNoteMap | undefined, studentId: string, problemId: string): string {
  const v = map?.[studyKey(studentId, problemId)]
  return v && typeof v.note === 'string' ? v.note : ''
}
