// 🤖 AI 채점 결과 화면 글 — 학생 결과지와 선생님 «AI 채점 승인» 창이 같이 쓴다.
// (유튜브 조사 반영 2026-12-02 «써밋온 빈칸 채우기·교재»: «AI가 먼저 채점했어요. 선생님이 확인합니다» 표시 ·
//  «왜 이렇게 채점했는지» 한 줄 · 승인 전 «확인 중» / 승인 뒤 «선생님 확인 완료»)
//
// 🔴 r.ai.reason 은 선생님용 문장이다(api/ai-grade.ts SYSTEM: «선생님이 3초 안에 읽을 근거»).
//    학생 결과지에는 그대로 내보내지 않는다 — 학생용 한 줄은 학생 첨삭(feedback) 첫 문장 →
//    못 받은 채점 기준 → 정답/오답 일반 문장 순서로 만든다.
import type { GradeResult } from '../types'

export const AI_FIRST_MSG = 'AI가 먼저 채점했어요. 선생님이 확인합니다'
export type AiCheckState = 'none' | 'checking' | 'done'
export const AI_STATE_LABEL: Record<Exclude<AiCheckState, 'none'>, string> = {
  checking: '확인 중',
  done: '선생님 확인 완료',
}

/** AI 가 손댄 문항인가(판정·대기·첨삭·클로드 검수) — 아니면 'none'(예전 화면 그대로) */
export function aiCheckState(r?: GradeResult | null): AiCheckState {
  if (!r) return 'none'
  const touched = !!r.ai || !!r.pending || r.feedbackBy === 'ai' || !!r.claudeReview
  if (!touched) return 'none'
  if (r.pending) return 'checking'
  return 'done'
}

/** 문장 하나만(마침표·물음표·느낌표·«요.»에서 끊음), 길면 max 자에서 자르고 «…» */
export function firstSentence(s: string | undefined | null, max = 90): string {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim()
  if (!t) return ''
  const m = t.match(/^.+?[.?!。](?=\s|$)/)
  const one = (m ? m[0] : t).trim()
  return one.length > max ? one.slice(0, max - 1) + '…' : one
}

/** 학생 결과지 «왜 이렇게 채점했는지» 한 줄 */
export function studentReasonLine(r: GradeResult): string {
  const fb = firstSentence(r.feedback)
  if (fb) return fb
  const miss = (r.criteria ?? []).find((c) => c.got < c.weight)
  if (miss) return `«${miss.text}» 부분에서 점수를 다 받지 못했어요.`
  const v = r.pending ? r.ai?.verdict : r.correct
  if (r.pending && (v === null || v === undefined)) return 'AI가 답을 판정하지 못해 선생님이 직접 채점합니다.'
  if (r.unknown) return '«모름»으로 낸 문제라 틀린 것으로 셉니다.'
  return v ? '정답과 같은 답으로 보았어요.' : '정답과 다른 답으로 보았어요.'
}

/** 선생님 승인 창 «왜 이렇게 채점했는지» 한 줄 */
export function teacherReasonLine(r: GradeResult): string {
  return firstSentence(r.ai?.reason, 120)
    || (r.pending === 'ai' ? 'AI가 아직 판정 중이에요.' : 'AI 판정 근거가 없어요 — 학생 답을 직접 보고 채점 바랍니다.')
}

/** 학생 결과지 맺음 — 학원 현장 말, «바랍니다»로 끝 */
export function aiClosing(state: AiCheckState): string {
  if (state === 'checking') return '선생님 확인이 끝나면 점수가 확정됩니다. 그때 한 번 더 확인해 보시기 바랍니다.'
  if (state === 'done') return '선생님이 확인한 결과입니다. 틀린 부분은 다시 풀어 보시기 바랍니다.'
  return ''
}
