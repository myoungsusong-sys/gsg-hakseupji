// 📋 채점 직후 3줄 요약·원인 태그 / 🧾 해설 칸 순서 통일 (2026-12-02 유튜브 조사 반영 2건)
// 🔒 화면 표시만 더한다 — 승강제 채점(mastery.ts)·1·3·7일 재확인(masteryRetry.ts)·회독 칸(hoedok.ts) 기록은 읽지도 쓰지도 않는다.
// 영어 3유형 점검 줄·«왜 이 답» 줄은 lib/engType3.ts(12/01 반영)를 그대로 쓴다.
import type { Problem } from '../types'

// ── 해설 칸(순서 통일) ─────────────────────────────────────
export interface ExplainPart { key: '정답' | '오답사유' | '근거' | '계산'; title: string; lines: string[] }
const CIRCLE = '①②③④⑤⑥⑦⑧⑨⑩'
const isSciMath = (subject?: string) => subject === '수학' || subject === '과학'
/**
 * 순서: 정답 번호 → 보기별 오답 사유 한 줄씩 → 근거 낱말·공식 → 계산 과정(수학·과학만, 펼침).
 * 데이터 칸이 비면 «사유 준비 중» 같은 문구 없이 그 칸을 통째로 뺀다.
 * hideAnswer(선생님이 정답 비공개로 둔 학습지)면 정답 줄과 보기별 사유(정답이 드러남)를 뺀다.
 */
export function explainParts(p: Problem, subject?: string, hideAnswer = false): ExplainPart[] {
  const out: ExplainPart[] = []
  const ans = String(p.answer ?? '').trim()
  if (!hideAnswer && ans && !/^https?:/.test(ans) && !/^[.\-]$/.test(ans)) out.push({ key: '정답', title: '정답', lines: [ans] })
  const rs = (Array.isArray(p.choiceReasons) ? p.choiceReasons : []).map((t, i) => ({ t: String(t ?? '').trim(), i })).filter((x) => x.t)
  if (!hideAnswer && rs.length) out.push({ key: '오답사유', title: '보기별 사유', lines: rs.map((x) => `${CIRCLE[x.i] ?? x.i + 1} ${x.t}`) })
  if (p.keyTerm?.trim()) out.push({ key: '근거', title: '근거 낱말·공식', lines: [p.keyTerm.trim()] })
  const st = (Array.isArray(p.steps) ? p.steps : []).map((t) => String(t ?? '').trim()).filter(Boolean)
  if (isSciMath(subject) && st.length) out.push({ key: '계산', title: '계산 과정', lines: st })
  return out
}

// ── 채점 직후 3줄 요약 · 원인 태그 ───────────────────────────
export type Cause = '개념 혼동' | '계산 실수' | '지문 오독'
export const CAUSES: Cause[] = ['개념 혼동', '계산 실수', '지문 오독']
const num = (s: string) => /^[-+]?\d+(\.\d+)?(\/\d+)?$/.test(s.replace(/[\s,$]/g, ''))
/** 틀린 문항 원인 태그 — 규칙으로 하나만 붙인다(AI 안 씀). 수학·과학 숫자 답끼리 다르면 계산 실수, 긴 지문 과목은 지문 오독, 나머지는 개념 혼동 */
export function causeOf(p: Pick<Problem, 'answer' | 'choices' | 'body'> | undefined, subject: string | undefined, studentAnswer?: string): Cause {
  if (!p) return '개념 혼동'
  const val = (x: string) => { if (!x.trim()) return ''; const i = [...CIRCLE].indexOf(x.trim()); return (i >= 0 && p.choices?.[i] != null ? String(p.choices[i]) : x).split('$').join('').trim() }
  const a = val(String(p.answer ?? '')), s = val(String(studentAnswer ?? ''))
  if (isSciMath(subject) && a && s && num(a) && num(s) && a !== s) return '계산 실수'
  if ((subject === '영어' || subject === '국어' || subject === '사회' || subject === '역사') && String(p.body ?? '').length >= 220) return '지문 오독'
  return '개념 혼동'
}

export interface ResultRow { no: number; typeId?: string; typeLabel: string; correct: boolean }
export interface Summary3 { good: string; weak: string; first: string; weakTypeIds: string[] }
/** «잘한 유형 / 더 봐야 할 유형 / 먼저 다시 볼 문항 번호» 한 줄씩 */
export function summary3(rows: ResultRow[]): Summary3 {
  const by = new Map<string, { label: string; ok: number; n: number }>()
  for (const r of rows) {
    const k = r.typeId || r.typeLabel
    const e = by.get(k) ?? { label: r.typeLabel, ok: 0, n: 0 }
    e.n++; if (r.correct) e.ok++
    by.set(k, e)
  }
  const list = [...by.entries()].map(([k, e]) => ({ k, ...e }))
  const good = list.filter((e) => e.ok === e.n).map((e) => e.label)
  const weakL = list.filter((e) => e.ok < e.n).sort((a, b) => (a.ok / a.n) - (b.ok / b.n))
  const wrongNos = rows.filter((r) => !r.correct).map((r) => r.no)
  const cut = (xs: string[]) => xs.length > 3 ? `${xs.slice(0, 3).join(', ')} 외 ${xs.length - 3}개` : xs.join(', ')
  return {
    good: good.length ? cut(good) : '아직 없어요',
    weak: weakL.length ? cut(weakL.map((e) => e.label)) : '없어요',
    first: wrongNos.length ? wrongNos.map((n) => `${n}번`).join(', ') : '없어요',
    weakTypeIds: weakL.map((e) => e.k),
  }
}
export const RESULT_CLOSING = '틀린 문항은 해설을 읽고 «이어서 풀 문제»까지 풀어 보기 바랍니다'
