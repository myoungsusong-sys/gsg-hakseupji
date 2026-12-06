import { useEffect, useMemo, useState } from 'react'
import EssayVerdict from '../../components/EssayVerdict'
import { isMachineGradable } from '../../lib/aiGrade'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import type { GradeResult, Problem } from '../../types'
import { DIFF_LABEL } from '../../types'
import { useStore } from '../../lib/store'
import { coursesForWorksheet, typeName, subjectOfType } from '../../data/curriculum'
import { ExplainBlock, PidTag, NoteLine } from '../../components/student/StudyAid'
import { hintQuestions } from '../../lib/studyHint'
import SolutionText from '../../components/SolutionText'
import { engSolution } from '../../lib/engType3'
import { explainParts, summary3, causeOf, RESULT_CLOSING, type ResultRow } from '../../lib/studyAid'
import { problemCoursesOf } from '../../data/problemCourses'
import ProblemContent from '../../components/ProblemContent'
import VideoModal from '../../components/VideoModal'
import AskProblemButton from '../../components/student/AskProblemButton'
import MathText from '../../components/MathText'
import { useStudentSelf } from './StudentShell'
import { readReal, leaveLine } from '../../lib/realExam'
import { latestGradingFor, statusOf, summaryOf, AnswerText, isImgAnswer, usePreview, examOf } from './common'
import { useSupplement, supplementKindOf, SUPPLEMENT_RULE_MSG, WRONG_DONE_MSG, ONE_CLICK_OFF_MSG } from './supplement'

// 자동 오답학습지 이중 발화 방어 — 같은 채점(g.id)으로는 한 세션에 한 번만 시도.
// StrictMode(dev) 마운트 2회·재마운트 때 stateRef/마커가 아직 낡아 있는 창을 막는다.
const autoDrillFired = new Set<string>()

// ── 학습지 결과 화면 (매쓰플랫 학생앱 학습완료 상세 구조) ────────
// 요약 카드 + 문항 카드 그리드(정답 연파랑/오답 연분홍) + [한문제씩] 모드(1문항 페이지 넘김
// + 문제 풀이 현황 패널 + 문항 메타: 유형명·정답률·난이도·[쌍둥이]·출처)
// 정답·해설·풀이영상 노출은 선생님 공개 설정(studentAppConfig) 따름 — 비공개면 문의 안내
export default function StudentResult() {
  const me = useStudentSelf()
  const { wsId } = useParams()
  const { worksheets, gradings, problems, ensureCourse, studentAppConfig: gcfg, assignments, saveHintTap } = useStore()
  // 학습지별 공개 설정(출제할 때 고른 것)이 있으면 그게 우선이다 — 「문제만 내보내기」
  const asgReveal = assignments.find(a => a.worksheetId === wsId && a.studentId === me.id)?.reveal
  const cfg = {
    ...gcfg,
    showAnswer: asgReveal?.answer === false ? false : gcfg.showAnswer,
    showSolution: asgReveal?.solution === false ? false : gcfg.showSolution,
    showAnswerBefore: asgReveal?.answer === false ? false : gcfg.showAnswerBefore,
    showSolutionBefore: asgReveal?.solution === false ? false : gcfg.showSolutionBefore,
  }
  const nav = useNavigate()
  const preview = usePreview()   // 선생님 미리보기에선 라우팅을 막는다
  const supplement = useSupplement(me)

  const [onlyWrong, setOnlyWrong] = useState(false)
  const [withBody, setWithBody] = useState(false)          // 문제 같이 보기 (기본 OFF — 매쓰플랫 동일)
  const [openSolution, setOpenSolution] = useState<Set<string>>(new Set())
  const [video, setVideo] = useState<{ src: string; subtitle?: string; title: string } | null>(null)
  const [single, setSingle] = useState(false)              // [한문제씩] 모드
  const [idx, setIdx] = useState(0)
  const [showStatus, setShowStatus] = useState(false)      // 문제 풀이 현황 패널
  // 💡 틀린 문항 «힌트 보기» — 몇 번째 질문까지 열었나 / «정답 보기»를 눌렀나 (2026-12-06 유튜브 조사 반영)
  //    ItemBody 는 그릴 때마다 새로 붙으므로 상태는 여기(부모)에 둔다
  const [hintStep, setHintStep] = useState<Record<string, number>>({})
  const [revealed, setRevealed] = useState<Set<string>>(new Set())
  const [aiOn, setAiOn] = useState(false)                  // 🤖 «왜 틀렸는지 AI에게 물어보기» — 누른 뒤에만 AI 분석 단추를 연다(자동으로 안 돌림)

  const ws = worksheets.find(w => w.id === wsId && !w.deletedAt)
  const g = ws ? latestGradingFor(gradings, me.id, ws.id) : undefined

  useEffect(() => {
    if (ws) for (const c of [...coursesForWorksheet(ws.grade, ws.subject), ...problemCoursesOf(ws.problemIds)]) ensureCourse(c)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ws?.grade, ws?.id])

  // 📘 제출 즉시 자동 오답학습지 — 학생이 방금 제출한 채점에 확정 오답이 있으면
  // 조용히 만들어 숙제로 배정한다. 발화 조건(적대 리뷰 반영, 전부 필수):
  //  · by==='student' — 학생 제출 기록만. 선생님 채점(연속 자동저장)은 절대 발화하지 않는다
  //    (선생님이 셀 단위로 채점하는 도중 학생이 결과를 열면 반쪽 데이터로 만들어지는 사고 차단).
  //  · 10분 컷오프 — "제출 직후"에만. 배포 전 옛 채점을 복습 열람만 해도 숙제가 걸리는
  //    소급 발화를 막고, build 실패 기록이 영구 재시도 무장 상태로 남는 것도 막는다.
  //  · 구성도 확정 오답만 — 가채점(pending) 오답 유형이 승인 전에 학습지로 박제되지 않게
  //    results 를 확정분으로 거른 사본을 build 에 넘긴다(트리거·구성 기준 일치).
  // 멱등 방어: g.autoDrill 마커 · 모듈 fired 가드(StrictMode/재마운트) · build 내부 pendingOf.
  useEffect(() => {
    if (!ws || !g) return
    if ((gcfg.autoDrill ?? true) === false) return   // 관리 스위치 OFF
    if (g.by !== 'student') return                   // 학생 제출 기록에만
    if (g.autoDrill) return                          // 이미 이 채점으로 생성함
    if (Date.now() - new Date(g.date).getTime() > 10 * 60_000) return   // 제출 직후에만
    if (autoDrillFired.has(g.id)) return             // 같은 세션 이중 실행(StrictMode 등) 방어
    const confirmed = { ...g, results: g.results.filter(r => !r.pending) }
    if (!confirmed.results.some(r => !r.correct)) return
    autoDrillFired.add(g.id)
    // 🪜 2026-10-02 명수쌤 «학생이 모든 오답은 승강제에서 진행하도록» — 오답학습지를 새로 만들지 않고
    //    이 채점의 틀린 유형 승강제로 바로 보낸다(개념→기본→표준→심화→최상, 틀리면 내려가 다시).
    //    한 기기에서 한 번만(뒤로 가기로 결과를 다시 봐도 또 끌려가지 않게). 시험 학습지·미리보기는 보내지 않는다.
    if (preview.on || examOf(assignments, me.id, ws.id)) return
    const key = `ladder-auto-${g.id}`
    try { if (localStorage.getItem(key)) return; localStorage.setItem(key, new Date().toISOString()) } catch { /* 저장 못 해도 진행 */ }
    nav(`/student/mastery?grading=${encodeURIComponent(g.id)}`)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ws?.id, g?.id])

  const items = useMemo(() => {
    if (!ws || !g) return []
    const m = new Map(problems.map(p => [p.id, p]))
    const resultOf = new Map<string, GradeResult>()
    g.results.forEach((r, i) => {
      const pid = r.itemId ?? ws.problemIds[i]   // 구버전 기록은 순서 기준
      if (pid) resultOf.set(pid, r)
    })
    return ws.problemIds.map((pid, i) => ({
      no: i + 1, p: m.get(pid), r: resultOf.get(pid),
    }))
  }, [ws, g, problems])

  // 🔎 이어서 풀 문제 — 틀린 문항과 같은 유형의 다른 문항(이 학습지에 없는 것) 하나씩 (2026-12-02 유튜브 조사 반영)
  const nextOf = useMemo(() => {
    const m = new Map<string, Problem>()
    const need = new Set(items.filter(x => x.r && !x.r.correct && !x.r.pending && x.p).map(x => x.p!.typeId))
    if (!need.size) return m
    const inWs = new Set(ws?.problemIds ?? [])
    for (const q of problems) {
      if (need.has(q.typeId) && !m.has(q.typeId) && !inWs.has(q.id)) m.set(q.typeId, q)
      if (m.size === need.size) break
    }
    return m
  }, [items, problems, ws])

  if (!ws) return <Navigate to="/student/worksheets" replace />
  if (!g) return <Navigate to={`/student/solve/${ws.id}`} replace />

  const sum = summaryOf(ws, g)
  const anyOpen = cfg.showAnswer || cfg.showSolution || cfg.showVideo
  const shown = onlyWrong ? items.filter(x => !x.r?.correct) : items
  const wrongCount = g.results.filter(r => !r.correct).length
  const blankN = g.results.filter(r => r.blank).length
  // 승강제로 갈 유형 수 — 확정 오답의 유형(같은 유형 여러 문제는 하나로)
  const wrongTypeCount = new Set(items.filter(x => x.r && !x.r.correct && !x.r.pending)
    .map(x => x.r!.typeId ?? x.p?.typeId).filter(Boolean)).size
  const suppKind = supplementKindOf(ws)

  // 보충학습 생성 가드 — 진행 중(미완료) 같은 종류가 있으면 생성 불가
  const pendingDeep = supplement.pendingOf('심화학습')
  const deepBlocked = pendingDeep && pendingDeep.id !== ws.id

  function toggleSolution(pid: string) {
    setOpenSolution(prev => { const n = new Set(prev); if (n.has(pid)) n.delete(pid); else n.add(pid); return n })
  }

  // 문항 카드 공통 본문 (내 답 · 답 · 해설 · 풀이영상 · 비공개 안내)
  function ItemBody({ no, p, r }: { no: number; p?: Problem; r?: GradeResult }) {
    const correct = !!r?.correct
    const subj = p ? subjectOfType(p.typeId) : undefined
    const wrongDone = !!r && !correct && !r.pending
    const nx = p && wrongDone ? nextOf.get(p.typeId) : undefined
    // 💡 힌트 질문 — 칸(계산 과정·근거 낱말)이 비면 [] → 단추 숨김, 정답·해설도 평소대로
    const hq = p && wrongDone ? hintQuestions(p, subj) : []
    const gated = hq.length > 0 && !revealed.has(p!.id)   // 정답 보기 누르기 전엔 답·해설·영상 숨김
    const hs = p ? (hintStep[p.id] ?? 0) : 0
    return (
      <div className="grid gap-2.5 text-sm">
        {p && (
          <div className="flex flex-wrap items-center gap-1.5">
            <PidTag id={p.id} />
            {wrongDone && <span data-cause="1" className="rounded bg-red-50 px-1.5 py-0.5 text-[10px] font-black text-clay">원인 · {causeOf(p, subj, r?.studentAnswer)}</span>}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-ink2">내 답 :</span>
          {r?.studentAnswer
            ? <b className={correct ? 'text-pine-dark' : 'text-clay'}>
                {r.studentAnswer.includes('$') ? <MathText text={r.studentAnswer} /> : r.studentAnswer}
              </b>
            : <span className="text-ink2/60">미입력</span>}
        </div>
        {/* ✍️ 서술형 부분점수 + 첨삭 — 점수가 있는 기록에만 뜬다.
            옛 기록은 score 가 undefined 라 이 블록이 통째로 안 그려진다(예전 화면 그대로).
            🔴 r.ai.reason 은 선생님용 문장이라 여기 절대 노출하지 않는다 — feedback 만 보여준다. */}
        {r && p && !r.self && !isMachineGradable(p) && (r.ai || r.score != null) ? (
          /* ✍️ 서술형 — «AI 초벌 → 근거 한 줄 → 빠진 낱말 → 선생님 확정» 순서(2026-11-24 유튜브 조사 반영).
             선생님 확정 전(pending)에는 «채점 보조(선생님 확인 전)», 확정 뒤엔 «✔ 선생님 확정» */
          <EssayVerdict p={p} studentAnswer={r.studentAnswer ?? ''}
            v={{ verdict: r.pending ? (r.ai?.verdict ?? null) : r.correct, score: r.score, maxScore: r.maxScore, criteria: r.criteria,
                 feedback: r.feedback, feedbackBy: r.feedbackBy, basis: r.basis, missing: r.missing }}
            confirmedAt={r.pending ? undefined : (r.approvedAt ?? r.claudeReview?.at ?? g?.date ?? r.ai?.at ?? 'confirmed')} />
        ) : r?.score != null && r?.maxScore != null && (
          <div className="grid gap-1.5 rounded-xl bg-paper2/70 px-3 py-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`rounded-lg px-2 py-0.5 text-sm font-black ${
                r.pending ? 'bg-violet-100 text-violet-700' : 'bg-white text-ink'}`}>
                {r.score} <span className="text-xs font-bold text-ink2">/ {r.maxScore}점</span>
              </span>
              {r.pending && <span className="text-[11px] font-bold text-violet-700">가채점 — 선생님 확인 중</span>}
            </div>
            {!!r.criteria?.length && (
              <div className="grid gap-0.5">
                {r.criteria.map((c, i) => (
                  <div key={i} className="flex items-start gap-1.5 text-[11px] leading-relaxed">
                    <span className={c.got >= c.weight ? 'text-pine' : c.got > 0 ? 'text-amber' : 'text-clay'}>
                      {c.got >= c.weight ? '○' : c.got > 0 ? '△' : '✕'}
                    </span>
                    <span className="grow text-ink2">{c.text}</span>
                    <span className="shrink-0 font-bold text-ink2">{c.got}/{c.weight}</span>
                  </div>
                ))}
              </div>
            )}
            {!!r.feedback && (
              <div className="border-t border-line/50 pt-1.5">
                <div className="mb-0.5 text-[11px] font-bold text-ink2">
                  {r.feedbackBy === 'teacher' ? '✍️ 선생님 첨삭' : r.pending ? '🤖 AI 첨삭 (선생님 확인 전)' : '🤖 AI 첨삭'}
                </div>
                <p className="text-[12px] leading-relaxed text-ink">{r.feedback}</p>
              </div>
            )}
          </div>
        )}
        {hq.length > 0 && p && (
          <div className="grid gap-1.5 rounded-xl border border-pine/30 bg-pine-soft/30 px-3 py-2" data-hint-box={p.id}>
            {hq.slice(0, hs).map((q, i) => (
              <p key={i} className="text-xs leading-relaxed text-ink" data-hint-q={i + 1}><b className="mr-1 text-pine-dark">💡 힌트 {i + 1}</b><MathText text={q} /></p>
            ))}
            <div className="flex flex-wrap items-center gap-2">
              {hs < hq.length && (
                <button type="button" data-hint-btn
                  onClick={() => { setHintStep(prev => ({ ...prev, [p.id]: hs + 1 })); if (!preview.on) saveHintTap(me.id, p.id) }}
                  className="min-h-[44px] min-w-[44px] rounded-lg border border-pine px-2.5 py-1 text-xs font-bold text-pine hover:bg-pine-soft">
                  💡 {hs === 0 ? '힌트 보기' : '다음 힌트'} ({hs}/{hq.length})
                </button>
              )}
              {gated && anyOpen && (
                <button type="button" data-reveal-btn onClick={() => setRevealed(prev => new Set(prev).add(p.id))}
                  className="min-h-[44px] min-w-[44px] rounded-lg border border-line px-2.5 py-1 text-xs font-bold text-ink2 hover:bg-paper2">정답 보기</button>
              )}
              {gated && <span className="text-[11px] text-ink2">정답은 «정답 보기»를 눌러야 보여요. 힌트로 먼저 생각해 보세요.</span>}
            </div>
          </div>
        )}
        {cfg.showAnswer && p && !gated && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-ink2">답 :</span>
            <AnswerText p={p} />
          </div>
        )}
        {p && !gated && (cfg.showSolution || (cfg.showVideo && p.videoUrl)) && (
          <div className="flex flex-wrap items-center gap-2 border-t border-line/50 pt-2.5">
            {cfg.showSolution && (p.solution || explainParts(p, subj, !cfg.showAnswer).length > 0) && (
              <button onClick={() => toggleSolution(p.id)}
                className="rounded-lg border border-line px-2.5 py-1 text-xs font-bold text-ink2 hover:bg-paper2">
                {openSolution.has(p.id) ? '해설 접기' : '해설'}
              </button>
            )}
            {cfg.showVideo && p.videoUrl && (
              <button onClick={() => setVideo({ src: p.videoUrl!, subtitle: p.subtitleUrl, title: `${no}번 풀이영상` })}
                className="min-h-[44px] min-w-[44px] rounded-lg border border-pine px-2.5 py-1 text-xs font-bold text-pine hover:bg-pine-soft">
                ▶ 풀이영상
              </button>
            )}
          </div>
        )}
        {p && !gated && cfg.showSolution && openSolution.has(p.id) && (
          <div className="grid gap-2 rounded-xl bg-paper2/50 p-3" data-solution-box="1">
            {/* 🧾 해설 칸 순서(2026-12-02): (영어 빈칸이면 점검 줄) → 정답 번호 → 보기별 사유 → 근거 낱말·공식 → 계산 과정 펼침(수학·과학) → 해설 글 → 왜 이 답 */}
            {(() => { const c = engSolution(p.typeId, p.solution).check; return c ? (
              <p className="rounded-lg bg-amber-soft px-2.5 py-1.5 text-xs font-bold text-amber" data-eng3-check>✔ 먼저 점검 — {c}</p>) : null })()}
            <ExplainBlock p={p} hideAnswer={!cfg.showAnswer} />
            {p.solution && (isImgAnswer(p.solution) || /^https?:/.test(p.solution)
              ? <img src={p.solution} alt="해설" className="w-full max-w-[465px]" />
              : <SolutionText typeId={p.typeId} solution={p.solution} hideCheck className="whitespace-pre-wrap text-[13px] leading-relaxed" />)}
          </div>
        )}
        {/* ✏️ 다음에 볼 점 한 줄 — 틀린 문항 해설 아래(2026-12-06) */}
        {p && wrongDone && <NoteLine studentId={me.id} problemId={p.id} disabled={preview.on} />}
        {nx && !preview.on && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line px-3 py-2 text-xs" data-next-problem="1">
            <b className="text-ink2">이어서 풀 문제</b><PidTag id={nx.id} />
            <span className="text-ink2">{typeName(nx.typeId)}</span>
            <button type="button" onClick={() => nav(`/student/mastery?type=${encodeURIComponent(nx.typeId)}&base=${encodeURIComponent(nx.id)}`)}
              className="ml-auto rounded-lg border border-pine px-2.5 py-1 font-bold text-pine hover:bg-pine-soft">풀기 →</button>
          </div>
        )}
        {!anyOpen && (
          <div className="rounded-xl bg-paper2/60 p-3 text-xs text-ink2">
            🔒 정답 · 해설 · 풀이 영상이 비공개 상태예요. 선생님에게 문의해주세요.
          </div>
        )}
      </div>
    )
  }

  const cur = items[Math.min(idx, items.length - 1)]

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <button onClick={() => nav('/student/worksheets')}
          className="rounded-lg border border-line px-3 py-2 text-sm font-semibold hover:bg-paper2">← 학습지</button>
        <h1 className="text-lg font-black">{ws.title}</h1>
        <div className="grow" />
        <button onClick={() => setSingle(s => !s)}
          className={`rounded-lg border px-3 py-2 text-sm font-bold ${
            single ? 'border-pine bg-pine-soft text-pine-dark' : 'border-line text-ink2 hover:bg-paper2'}`}>
          {single ? '☰ 모아 보기' : '📄 한문제씩'}
        </button>
      </div>

      {/* 📘 자동 오답학습지 안내 띠 — 제출 즉시 만들어진 복습 숙제로 바로 진입.
          드릴을 이미 다 풀었으면(학습완료) 띠를 거둔다 — 완료된 드릴로 재진입해
          재제출하면 같은 회차가 또 생기는 동선을 막는다 (2026-08-16 리뷰). */}
      {g.autoDrill && (() => {
        const dw = worksheets.find(w => w.id === g.autoDrill!.wsId && !w.deletedAt)
        if (!dw || statusOf(dw.id, latestGradingFor(gradings, me.id, dw.id)) === '학습완료') return null
        return (
          <div className="mb-5 flex flex-wrap items-center gap-3 rounded-xl border border-pine/40 bg-pine-soft px-4 py-3">
            <span className="text-sm font-bold text-pine-dark">
              📘 틀린 유형으로 <b>오답학습지</b>가 숙제로 만들어졌어요!
            </span>
            <div className="grow" />
            <button onClick={() => nav(`/student/solve/${dw.id}`)}
              className="rounded-lg bg-pine px-4 py-2 text-sm font-bold text-paper hover:brightness-110">
              바로 풀기 →
            </button>
          </div>
        )
      })()}

      {!single && (
        <>
          {/* 요약 카드 */}
          <div className="mb-5 rounded-2xl border border-line bg-white p-6">
            <div className="text-sm font-semibold text-ink2">학습지 풀이결과</div>
            <div className="mt-1 text-xl font-black">
              총 {sum.total}문제 중 <span className="text-pine-dark">{sum.correct}문제</span> 맞혔어요! {sum.correct > 0 ? '🎉' : '💪'}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-4 text-sm">
              <span className="rounded-xl bg-pine-soft px-4 py-2 font-black text-pine-dark">총점 {sum.score}점</span>
              <span className="font-semibold text-clay">틀린 문제 {sum.wrong}{blankN > 0 && <span className="ml-1 text-xs font-medium">(미입력 {blankN} 포함)</span>}</span>
              <span className="text-ink2">|</span>
              <span className="font-semibold text-pine-dark">맞은 문제 {sum.correct}</span>
              {sum.skipped > 0 && <span className="text-xs text-ink2">미입력 {sum.skipped}문제는 채점에서 뺐어요</span>}
              {(() => {
                // ⏱ 실전 모드로도 풀었으면 결과지에 «이탈 n회» 한 줄(실전 기록은 이 채점과 따로 — 읽기만)
                const real = readReal(me.id, ws.id)
                const r0 = real?.rounds[0]
                if (!real || !r0?.endedAt) return null
                const right = r0.ids.filter(id => r0.results?.[id] === true).length
                return (
                  <span className="rounded-lg bg-red-50 px-3 py-1.5 text-xs font-bold text-clay" data-testid="result-real-line">
                    ⏱ 실전 모드 {r0.ids.length}문제 중 {right}문제 · {leaveLine(real)}
                  </span>
                )
              })()}
              {(() => {
                // ⏱ 문항별 풀이 시간 합계 — 기록이 있는 문항이 하나라도 있을 때만
                const tot = g.results.reduce((a, r) => a + (r.sec ?? 0), 0)
                const n = g.results.filter(r => r.sec).length
                if (!tot) return null
                const mm = String(Math.floor(tot / 60)).padStart(2, '0'), ss = String(tot % 60).padStart(2, '0')
                const avg = Math.round(tot / n)
                return (
                  <span className="rounded-lg bg-paper2 px-3 py-1.5 text-xs font-bold text-ink2"
                    title={`문항별 풀이 시간의 합 (기록된 ${n}문항)`}>
                    ⏱ 총 풀이 {mm}:{ss} · 문제당 평균 {String(Math.floor(avg / 60)).padStart(2, '0')}:{String(avg % 60).padStart(2, '0')}
                  </span>
                )
              })()}
              {g.results.some(r => r.pending) && (
                <span className="rounded-lg bg-violet-50 px-3 py-1.5 text-xs font-bold text-violet-700"
                  title="서술형 등 자동채점이 어려운 문항은 AI가 1차 채점하고 선생님이 확인 후 확정돼요">
                  🤖 AI 가채점 {g.results.filter(r => r.pending).length}문항 — 선생님 확인 중 (점수 잠정)
                </span>
              )}
            </div>
            {/* 📋 채점 직후 3줄 요약 (2026-12-02 유튜브 조사 반영) — 화면 표시만 더한다. 채점·승강제·1·3·7일 재확인·회독 칸 기록은 그대로 */}
            {(() => {
              const rows: ResultRow[] = items.filter(x => x.r && !x.r.pending).map(x => {
                const tid = x.r!.typeId ?? x.p?.typeId
                return { no: x.no, typeId: tid, typeLabel: (tid && typeName(tid)) || '유형 미상', correct: !!x.r!.correct }
              })
              if (!rows.length) return null
              const s3 = summary3(rows)
              const wrongItems = items.filter(x => x.r && !x.r.correct && !x.r.pending && x.p)
              return (
                <div className="mt-4 rounded-xl border border-line bg-paper2/40 p-4" data-summary3="1">
                  <div className="grid gap-1 text-sm">
                    <div><b className="mr-2 text-pine-dark">👍 잘한 유형</b>{s3.good}</div>
                    <div><b className="mr-2 text-clay">🔍 더 봐야 할 유형</b>{s3.weak}</div>
                    <div><b className="mr-2 text-amber">📌 먼저 다시 볼 문항 번호</b>{s3.first}</div>
                  </div>
                  {wrongItems.length > 0 && <p className="mt-2 text-xs text-ink2">{RESULT_CLOSING}.</p>}
                  {wrongItems.length > 0 && !preview.on && (
                    <button type="button" onClick={() => setAiOn(v => !v)} data-ai-btn="1"
                      className="mt-3 rounded-lg border border-pine/40 bg-white px-3 py-1.5 text-xs font-bold text-pine-dark hover:bg-pine-soft/50">
                      🤖 왜 틀렸는지 AI에게 물어보기 {aiOn ? '접기' : ''}
                    </button>
                  )}
                  {aiOn && !preview.on && (
                    <div className="mt-2 grid gap-1.5 rounded-lg bg-white p-3" data-ai-panel="1">
                      <p className="text-xs text-ink2">물어볼 문항을 고르세요. 문항 단추를 눌러야 AI가 분석해요.</p>
                      {wrongItems.slice(0, 5).map(x => (
                        <div key={x.no} className="flex flex-wrap items-center gap-2 text-xs"><b>{x.no}번</b><PidTag id={x.p!.id} />
                          <AskProblemButton p={x.p!} studentAnswer={x.r?.studentAnswer} correct={false} where="채점 결과" label={`${ws.title} · ${x.no}번`} /></div>
                      ))}
                    </div>
                  )}
                </div>
              )
            })()}
            {/* 🪜 모든 오답은 승강제에서 (2026-10-02 명수쌤) — 틀린 유형만 줄 세워 개념→최상까지 */}
            {wrongTypeCount > 0 && (
              <button type="button" disabled={preview.on}
                onClick={() => { if (!preview.on) nav(`/student/mastery?grading=${encodeURIComponent(g.id)}`) }}
                className="mt-4 flex w-full items-center gap-3 rounded-xl bg-pine px-4 py-3 text-left text-paper hover:brightness-110 disabled:opacity-50">
                <span className="text-2xl">🪜</span>
                <span className="grow">
                  <b className="block text-base">틀린 {wrongTypeCount}유형 승강제로 정복하기</b>
                  <span className="text-xs opacity-90">틀린 문제의 유형을 개념 → 기본 → 표준 → 심화 → 최상까지 올려요</span>
                </span>
                <span className="rounded-lg bg-white/20 px-3 py-1.5 text-sm font-black">시작 →</span>
              </button>
            )}
          </div>

          {/* 토글 */}
          <div className="mb-3 flex flex-wrap items-center gap-4 text-sm">
            <label className="flex items-center gap-2 font-semibold">
              <input type="checkbox" checked={onlyWrong} onChange={e => setOnlyWrong(e.target.checked)}
                className="h-4 w-4 accent-pine" />
              오답만 보기
            </label>
            <label className="flex items-center gap-2 font-semibold">
              <input type="checkbox" checked={withBody} onChange={e => setWithBody(e.target.checked)}
                className="h-4 w-4 accent-pine" />
              문제 같이 보기
            </label>
            <div className="grow" />
            {!anyOpen && (
              <span className="text-xs text-ink2">🔒 채점 후 답과 해설이 비공개되어 있습니다. 선생님에게 문의해주세요.</span>
            )}
          </div>

          {/* 문항 카드 그리드 */}
          <div className="grid gap-3 sm:grid-cols-2">
            {shown.map(({ no, p, r }) => {
              const correct = !!r?.correct
              return (
                <div key={no} className="overflow-hidden rounded-2xl border border-line bg-white">
                  {/* 번호 밴드 — 정답 연파랑 / 오답 연분홍 */}
                  <div className={`flex items-center gap-2 px-4 py-2 ${r?.pending ? 'bg-violet-50' : correct ? 'bg-pine-soft' : 'bg-red-50'}`}>
                    <span className={`text-lg font-black ${r?.pending ? 'text-violet-700' : correct ? 'text-pine-dark' : 'text-clay'}`}>
                      {r?.pending ? '🤖' : correct ? '○' : '✕'}
                    </span>
                    <b className={r?.pending ? 'text-violet-700' : correct ? 'text-pine-dark' : 'text-clay'}>{no}번</b>
                    {r?.pending && <span className="rounded bg-white/70 px-1.5 py-0.5 text-[10px] font-bold text-violet-700">
                      {r.pending === 'ai' ? 'AI 채점 중' : `가채점 ${r.correct ? '○' : '✕'} · 확인 중`}
                    </span>}
                    {r?.self && <span className="rounded bg-white/70 px-1.5 py-0.5 text-[10px] font-bold text-ink2"
                      title="모범답안을 보고 스스로 표시한 문항이에요">✍️ 자기채점</span>}
                    {p && <span className="ml-1 truncate text-[11px] text-ink2">{typeName(p.typeId)}</span>}
                    {!!r?.sec && (
                      <span title="이 문제를 푸는 데 걸린 시간"
                        className="ml-auto shrink-0 rounded-full bg-white/70 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-ink2">
                        ⏱ {String(Math.floor(r.sec / 60)).padStart(2, '0')}:{String(r.sec % 60).padStart(2, '0')}
                      </span>
                    )}
                  </div>
                  <div className="grid gap-2.5 p-4">
                    {withBody && p && (
                      <div className="rounded-xl bg-paper2/50 p-3"><ProblemContent p={p} /></div>
                    )}
                    <ItemBody no={no} p={p} r={r} />
                    {/* 🪜 틀린 문항은 그 자리에서 사다리로 — 개념 빈칸까지 내려갔다가 다시 올라온다
                        (2026-09-05 명수쌤: "틀리면 기본개념…맞으면 단계를 높여서 최종 유형정복까지") */}
                    {!correct && !r?.pending && p && !preview.on && (
                      <button type="button"
                        onClick={() => nav(`/student/mastery?type=${p.typeId}&base=${encodeURIComponent(p.id)}`)}
                        className="w-full rounded-xl bg-pine py-2.5 text-sm font-bold text-white hover:bg-pine-dark">
                        🪜 이 유형 마스터하기
                      </button>
                    )}
                    {/* ❓ 틀린 문제는 크게, 맞힌 문제는 작게 — 사진 없이 바로 질문 (2026-09-29) */}
                    {!r?.pending && p && (
                      <div className={correct ? 'text-right' : ''}>
                        <AskProblemButton p={p} where="채점 결과" variant={correct ? 'link' : 'block'} label={`${ws.title} · ${no}번`}
                          studentAnswer={r?.studentAnswer} correct={r ? !!r.correct : undefined} />
                      </div>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
          {shown.length === 0 && (
            <div className="rounded-2xl border border-dashed border-line bg-white/60 p-12 text-center text-sm text-ink2">
              오답이 없어요! 완벽해요 🎉
            </div>
          )}
        </>
      )}

      {single && cur && (
        <>
          {/* 페이지 네비 + 문제 풀이 현황 토글 */}
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <button onClick={() => setIdx(i => Math.max(0, i - 1))} disabled={idx <= 0}
              className="h-9 w-9 rounded-lg border border-line font-bold text-ink2 hover:bg-paper2 disabled:opacity-30">←</button>
            <span className="text-sm font-black">{cur.no}번 문제 <span className="font-semibold text-ink2">/ 총 {items.length} 문제</span></span>
            <button onClick={() => setIdx(i => Math.min(items.length - 1, i + 1))} disabled={idx >= items.length - 1}
              className="h-9 w-9 rounded-lg border border-line font-bold text-ink2 hover:bg-paper2 disabled:opacity-30">→</button>
            <div className="grow" />
            <label className="flex items-center gap-2 text-sm font-semibold">
              <input type="checkbox" checked={showStatus} onChange={e => setShowStatus(e.target.checked)}
                className="h-4 w-4 accent-pine" />
              문제 풀이 현황
            </label>
          </div>

          <div className="flex items-start gap-4">
            {/* 문제풀이 현황 패널 — 번호 점프 그리드 */}
            {showStatus && (
              <aside className="w-52 shrink-0 rounded-2xl border border-line bg-white p-4">
                <div className="mb-2 text-sm font-black">문제풀이 현황</div>
                <div className="mb-3 grid gap-1 text-[11px] text-ink2">
                  <span><span className="mr-1 inline-block h-3 w-3 rounded-full border border-line bg-white align-[-1px]" />안 푼 문제</span>
                  <span><span className="mr-1 inline-block h-3 w-3 rounded-full bg-pine align-[-1px]" />푼 문제</span>
                  <span><span className="mr-1 inline-block h-3 w-3 rounded-full bg-amber-soft align-[-1px]" />모르는 문제</span>
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {items.map((it, i) => {
                    const answered = !!it.r?.studentAnswer
                    const unknown = !!it.r?.unknown
                    return (
                      <button key={it.no} onClick={() => setIdx(i)}
                        className={`h-8 w-8 rounded-full border text-xs font-bold transition ${
                          i === idx ? 'ring-2 ring-pine/60' : ''} ${
                          unknown ? 'border-amber bg-amber-soft text-amber'
                          : answered ? 'border-pine bg-pine text-paper'
                          : 'border-line bg-white text-ink2'}`}>
                        {it.no}
                      </button>
                    )
                  })}
                </div>
              </aside>
            )}

            {/* 1문항 카드 */}
            <div className="min-w-0 grow overflow-hidden rounded-2xl border border-line bg-white">
              {/* 문항 헤더: N번 ㅣ 유형명 ㅣ 정답률 ㅣ 난이도 ㅣ [쌍둥이] 출처 */}
              <div className={`flex flex-wrap items-center gap-x-2 gap-y-1 px-4 py-2.5 text-sm ${
                cur.r?.correct ? 'bg-pine-soft' : 'bg-red-50'}`}>
                <span className={`text-lg font-black ${cur.r?.correct ? 'text-pine-dark' : 'text-clay'}`}>
                  {cur.r?.correct ? '○' : '✕'}
                </span>
                <b className={cur.r?.correct ? 'text-pine-dark' : 'text-clay'}>{cur.no}번</b>
                {cur.p && (
                  <>
                    <span className="text-ink2/40">ㅣ</span>
                    <span className="text-xs font-semibold text-ink2">{typeName(cur.p.typeId)}</span>
                    {cur.p.correctRate != null && (
                      <>
                        <span className="text-ink2/40">ㅣ</span>
                        <span className="text-xs text-ink2">정답률 {cur.p.correctRate}%</span>
                      </>
                    )}
                    <span className="text-ink2/40">ㅣ</span>
                    <span className="text-xs text-ink2">난이도 {DIFF_LABEL[cur.p.diff]}</span>
                    {cur.p.twinGroup && (
                      <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-700">쌍둥이</span>
                    )}
                    {cur.p.source && (
                      <>
                        <span className="text-ink2/40">ㅣ</span>
                        <span className="text-xs text-ink2">{cur.p.source}</span>
                      </>
                    )}
                  </>
                )}
              </div>
              <div className="grid gap-3 p-4">
                {cur.p
                  ? <div className="rounded-xl bg-paper2/50 p-3"><ProblemContent p={cur.p} /></div>
                  : <div className="rounded-xl bg-paper2/50 p-3 text-sm text-ink2">문제를 불러오는 중이에요…</div>}
                <ItemBody no={cur.no} p={cur.p} r={cur.r} />
                {/* ❓ 채점 뒤에도 막힌 문제는 사진 없이 바로 질문 (2026-09-29) */}
                {cur.p && !cur.r?.pending && (
                  <AskProblemButton p={cur.p} where="채점 결과" variant="block" label={`${ws.title} · ${cur.no}번`}
                    studentAnswer={cur.r?.studentAnswer} correct={cur.r ? !!cur.r.correct : undefined} />
                )}
              </div>
            </div>
          </div>
        </>
      )}

      {/* 하단 보충학습 바 */}
      <div className="h-20" />
      <div className="fixed inset-x-0 bottom-0 z-30">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center gap-2 rounded-t-2xl border border-b-0 border-line bg-white px-6 py-3 shadow-[0_-4px_16px_rgba(0,0,0,0.12)]">
          <span className="text-xs text-ink2">
            {!supplement.allowed
              ? <>🔒 {ONE_CLICK_OFF_MSG}</>
              : suppKind === '오답학습' && wrongCount === 0
              ? <>🎉 오답학습 완료! <b className="text-pine-dark">{WRONG_DONE_MSG}</b></>
              : wrongCount > 0 ? <>오답·모름 <b className="text-clay">{wrongCount}문제</b></> : '오답이 없어요'}
          </span>
          <div className="grow" />
          {/* 🪜 오답은 승강제로 (2026-10-02 명수쌤) — 예전 [◎ 오답학습](새 학습지 회차) 대신 */}
          <button onClick={() => { if (!preview.on) nav(`/student/mastery?grading=${encodeURIComponent(g.id)}`) }}
            disabled={wrongTypeCount === 0 || preview.on}
            title={wrongTypeCount === 0 ? '틀린 문제가 없어요' : '틀린 유형을 승강제로 개념부터 최상까지 올려요'}
            className="rounded-lg border border-clay px-4 py-2 text-sm font-bold text-clay hover:bg-red-50 disabled:opacity-30 disabled:hover:bg-transparent">
            🪜 오답 승강제
          </button>
          <button onClick={() => supplement.create('심화학습', ws, g)}
            disabled={!!deepBlocked || sum.correct === 0 || !supplement.allowed}
            title={!supplement.allowed ? ONE_CLICK_OFF_MSG
              : deepBlocked ? `${SUPPLEMENT_RULE_MSG} (진행 중: ${pendingDeep!.title})`
              : sum.correct === 0 ? '심화학습은 맞힌 문제의 유형으로 만들어져요'
              : '맞힌 문제의 유형을 한 단계 높은 난이도로 연습해요'}
            className="rounded-lg bg-pine px-4 py-2 text-sm font-bold text-paper hover:brightness-110 disabled:opacity-40">
            📊 심화학습
          </button>
        </div>
      </div>

      {video && <VideoModal src={video.src} subtitle={video.subtitle} title={video.title} onClose={() => setVideo(null)} />}
    </div>
  )
}
