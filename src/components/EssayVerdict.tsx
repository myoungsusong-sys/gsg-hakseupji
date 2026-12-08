import { useState } from 'react'
import type { Problem } from '../types'
import { useStore } from '../lib/store'
import { gradeWithRubric } from '../lib/aiGrade'
import { ESSAY_DRAFT_TAG, ESSAY_MISSING_TITLE, basisLine, essayClosing, missingWords, similarEssay } from '../lib/essayCheck'
import ProblemContent from './ProblemContent'

/**
 * ✍️ 서술형 채점 결과 — 순서를 고정한다 (2026-11-24 유튜브 조사 반영 4편)
 *   ① 🤖 AI 초벌 채점 (점수 옆 «채점 보조(선생님 확인 전)» — 확정 뒤엔 «✔ 선생님 확정»)
 *   ② 점수 근거 한 줄
 *   ③ «이 말이 빠졌어요» — 빠진 핵심 낱말
 *   ④ 선생님 확정 (전/후)
 *   + 빠진 낱말이 있으면 «비슷한 문제 다시 쓰기» → 같은 유형 서술형 1문제
 *   맺음은 «바랍니다».
 * 학생 풀기 화면·학생 결과 화면·선생님 승인판이 이 한 덩어리를 같이 쓴다(teacher=true 면 다시 쓰기 단추 없음).
 */
/** 확정 날짜 — 기기 시간대(한국) 기준 «11/24». 날짜가 아닌 값이면 «앞서» */
function fmtDay(iso?: string): string {
  const d = iso ? new Date(iso) : null
  return d && !Number.isNaN(d.getTime()) ? `${d.getMonth() + 1}/${d.getDate()}` : '앞서'
}

export interface EssayVerdictData {
  verdict: boolean | null
  score?: number; maxScore?: number
  criteria?: { text: string; weight: number; got: number }[]
  feedback?: string
  feedbackBy?: 'ai' | 'teacher' | 'claude'
  basis?: string
  missing?: string[]
}

export default function EssayVerdict({ p, studentAnswer, v, confirmedAt, teacher = false, retry = true }: {
  p?: Problem
  studentAnswer: string
  v: EssayVerdictData
  /** 선생님 확정 시각 — 없으면 «선생님 확인 전» */
  confirmedAt?: string
  teacher?: boolean
  /** 비슷한 문제 다시 쓰기 단추를 낼까(다시 쓰기 안의 결과에서는 끈다) */
  retry?: boolean
}) {
  const confirmed = !!confirmedAt
  const full = v.verdict === true && (v.score == null || v.maxScore == null || v.score >= v.maxScore)
  const missing = p ? missingWords(p, studentAnswer, { server: v.missing, full }) : (v.missing ?? [])
  const [retryOpen, setRetryOpen] = useState(false)
  const tone = v.verdict === true ? 'text-pine-dark' : v.verdict === false ? 'text-clay' : 'text-amber'
  return (
    <div data-testid="essay-verdict" className="grid gap-1.5 rounded-xl border border-line bg-white px-3 py-2.5 text-left">
      {/* ① AI 초벌 채점 */}
      <div data-testid="essay-step1" className="flex flex-wrap items-center gap-2">
        <span className="rounded bg-paper2 px-1.5 py-0.5 text-[10px] font-bold text-ink2">① AI 초벌 채점</span>
        <b className={`text-sm ${tone}`}>
          {v.verdict === true ? '○ 맞았어요' : v.verdict === false ? '✕ 아직 덜 됐어요' : '? AI가 판정하지 못했어요'}
        </b>
        {v.score != null && v.maxScore != null && (
          <span className="rounded-lg bg-paper2 px-2 py-0.5 text-sm font-black text-ink">
            {v.score} <span className="text-xs font-bold text-ink2">/ {v.maxScore}점</span>
          </span>
        )}
        {confirmed
          ? <span data-testid="essay-tag" className="rounded bg-pine-soft px-1.5 py-0.5 text-[11px] font-bold text-pine-dark">✔ 선생님 확정</span>
          : <span data-testid="essay-tag" className="rounded bg-violet-100 px-1.5 py-0.5 text-[11px] font-bold text-violet-700">{ESSAY_DRAFT_TAG}</span>}
      </div>
      {/* ② 점수 근거 한 줄 */}
      <p data-testid="essay-basis" className="text-[12px] leading-relaxed text-ink">
        <span className="mr-1 rounded bg-paper2 px-1.5 py-0.5 text-[10px] font-bold text-ink2">② 점수 근거</span>{basisLine(v)}
      </p>
      {/* ③ 빠진 핵심 낱말 */}
      <div data-testid="essay-missing" className="flex flex-wrap items-center gap-1.5 text-[12px]">
        <span className="rounded bg-paper2 px-1.5 py-0.5 text-[10px] font-bold text-ink2">③ 빠진 낱말</span>
        {missing.length ? (
          <>
            <b className="text-clay">{ESSAY_MISSING_TITLE}</b>
            {missing.map((w) => <span key={w} className="rounded-full border border-clay/40 bg-red-50 px-2 py-0.5 font-bold text-clay">{w}</span>)}
          </>
        ) : <span className="text-ink2">빠진 핵심 낱말이 없어요</span>}
      </div>
      {/* ④ 선생님 확정 */}
      <p data-testid="essay-step4" className="text-[12px] text-ink2">
        <span className="mr-1 rounded bg-paper2 px-1.5 py-0.5 text-[10px] font-bold text-ink2">④ 선생님 확정</span>
        {confirmed
          ? `선생님이 ${fmtDay(confirmedAt)}에 확정했어요${v.feedbackBy === 'teacher' ? ' (선생님 첨삭 있음)' : ''}.`
          : teacher ? '아래 단추로 확정하면 학생 화면의 «채점 보조» 표시가 «선생님 확정»으로 바뀝니다.' : '아직 선생님 확인 전이라 점수가 바뀔 수 있어요.'}
      </p>
      {/* 기준표·첨삭(있으면) — 근거를 더 보고 싶을 때 */}
      {!!v.criteria?.length && (
        <details className="text-[11px] text-ink2">
          <summary className="cursor-pointer">기준별 점수 보기</summary>
          <div className="mt-1 grid gap-0.5">
            {v.criteria.map((c, i) => (
              <div key={i} className="flex items-start gap-1.5 leading-relaxed">
                <span className={c.got >= c.weight ? 'text-pine' : c.got > 0 ? 'text-amber' : 'text-clay'}>{c.got >= c.weight ? '○' : c.got > 0 ? '△' : '✕'}</span>
                <span className="grow">{c.text}</span><span className="shrink-0 font-bold">{c.got}/{c.weight}</span>
              </div>
            ))}
          </div>
        </details>
      )}
      {!!v.feedback && (
        <p className="border-t border-line/50 pt-1.5 text-[12px] leading-relaxed text-ink">
          <span className="mr-1 text-[11px] font-bold text-ink2">{v.feedbackBy === 'teacher' ? '✍️ 선생님 첨삭' : confirmed ? '🤖 AI 첨삭' : '🤖 AI 첨삭 (선생님 확인 전)'}</span>
          {v.feedback}
        </p>
      )}
      <p data-testid="essay-closing" className="text-[12px] font-semibold text-pine-dark">{essayClosing(missing, confirmed)}</p>
      {!teacher && retry && p && missing.length > 0 && (
        !retryOpen
          ? <button type="button" data-testid="essay-retry" onClick={() => setRetryOpen(true)}
              className="w-fit rounded-lg bg-pine px-3 py-1.5 text-xs font-bold text-paper hover:brightness-110">✍️ 비슷한 문제 다시 쓰기</button>
          : <EssayRetry from={p} missing={missing} />
      )}
    </div>
  )
}

/** 같은 유형 서술형 1문제를 다시 써 본다 — 연습이라 채점 기록(hj_gradings)에는 넣지 않는다 */
function EssayRetry({ from, missing }: { from: Problem; missing: string[] }) {
  const { problems } = useStore()
  const [q] = useState(() => similarEssay(from, problems))
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [res, setRes] = useState<EssayVerdictData | null>(null)
  if (!q) return <p data-testid="essay-retry-none" className="text-[12px] text-ink2">이 유형에 다시 쓸 서술형이 아직 없어요. 빠진 말을 넣어 같은 문제를 공책에 한 번 더 써 보시기 바랍니다.</p>
  async function grade() {
    if (!text.trim() || busy || !q) return
    setBusy(true); setErr('')
    try {
      const { v } = await gradeWithRubric(q, text.trim())
      setRes({ verdict: v.verdict, score: v.score, maxScore: v.maxScore, criteria: v.criteria, feedback: v.feedback, feedbackBy: v.feedback ? 'ai' : undefined, basis: v.basis, missing: v.missing })
    } catch { setErr('AI 채점이 안 됐어요. 잠시 뒤 다시 눌러 주세요.') }
    finally { setBusy(false) }
  }
  return (
    <div data-testid="essay-retry-box" className="mt-1 grid gap-2 rounded-xl border border-pine/40 bg-pine-soft/30 p-2.5">
      <p className="text-[11px] font-bold text-pine-dark">✍️ 비슷한 문제 다시 쓰기 — 이번엔 «{missing.slice(0, 3).join('·')}»을(를) 꼭 넣어 써 보세요</p>
      <div className="rounded-lg bg-white p-2 text-sm"><ProblemContent p={q} /></div>
      {!res ? (
        <>
          <textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} disabled={busy}
            placeholder="답을 문장으로 써 보세요" className="w-full resize-none rounded-lg border border-line bg-white px-2.5 py-2 text-sm outline-none focus:border-pine" />
          <button type="button" data-testid="essay-retry-grade" onClick={grade} disabled={busy || !text.trim()}
            className="w-fit rounded-lg bg-pine px-4 py-1.5 text-xs font-bold text-paper disabled:opacity-50">{busy ? '🤖 채점 중…' : '🤖 AI 채점받기'}</button>
          {!!err && <span className="text-[11px] font-semibold text-clay">{err}</span>}
        </>
      ) : <EssayVerdict p={q} studentAnswer={text} v={res} retry={false} />}
    </div>
  )
}
