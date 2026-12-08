import { useEffect, useMemo, useRef, useState } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import type { Problem } from '../../types'
import { useStore } from '../../lib/store'
import { coursesForWorksheet } from '../../data/curriculum'
import { problemCoursesOf } from '../../data/problemCourses'
import ProblemContent from '../../components/ProblemContent'
import AnswerInput, { autoCorrect, isSelfGraded } from '../../components/student/AnswerInput'
import { levelFromGrade } from '../../components/student/MathAnswerField'
import { numberLabels } from '../../lib/essayGroup'
import { useStudentSelf } from './StudentShell'
import { examOf, fmtClock } from './common'
import {
  REAL_MINUTES, REAL_DEFAULT_MIN, RETRY_MIN, readReal, writeReal, leftSecOf, leaveLine,
  type RealRecord, type RealRound,
} from '../../lib/realExam'

/**
 * ⏱ 실전 모드 — 학습지·모의고사를 시험장처럼 푼다 (2026-11-23 유튜브 조사 반영 · 근거 영상 2편)
 *
 *  · 시간 고르기(기본 65분) → 시계가 0이 되면 **제출 잠금**(답 고치기·제출 막힘, 쓴 데까지만 채점)
 *  · 다른 앱·탭·창으로 나가면 **이탈 횟수**를 센다 → 결과지에 «이탈 n회» 한 줄
 *  · 풀이 중 정답은 절대 안 보인다. «맞음·틀림만 알려 주기»를 켜면 답 옆에 ○/✗ 만
 *  · 틀린 문항은 **30분 제한**으로 다시 풀기(같은 잠금·이탈 규칙)
 *  · 🔴 기존 채점 기록(hj_gradings)·승강제는 건드리지 않는다 — 기록은 이 기기 `real-exam:` 칸에만
 */
export default function StudentRealExam() {
  const me = useStudentSelf()
  const { wsId } = useParams()
  const nav = useNavigate()
  const { worksheets, assignments, problems, gradings, ensureCourse, synced } = useStore()
  const ws = worksheets.find((w) => w.id === wsId && !w.deletedAt)
  const mine = !!ws && assignments.some((a) => a.worksheetId === ws.id && a.studentId === me.id)

  useEffect(() => {
    if (ws) for (const c of [...coursesForWorksheet(ws.grade, ws.subject), ...problemCoursesOf(ws.problemIds)]) ensureCourse(c)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ws?.id])

  const list = useMemo(() => {
    if (!ws) return []
    const m = new Map(problems.map((p) => [p.id, p]))
    return ws.problemIds.map((id) => m.get(id)).filter((p): p is Problem => !!p)
  }, [problems, ws])
  const noOf = useMemo(() => {
    const labels = numberLabels(list).map((l) => l.short)
    return new Map(list.map((p, i) => [p.id, labels[i] ?? String(i + 1)]))
  }, [list])

  const [rec, setRec] = useState<RealRecord | null>(() => (wsId ? readReal(me.id, wsId) : null))
  const save = (r: RealRecord | null) => { setRec(r); if (wsId) writeReal(me.id, wsId, r) }
  const round: RealRound | undefined = rec?.rounds[rec.rounds.length - 1]
  const running = !!round && !round.endedAt
  const [minutes, setMinutes] = useState<number>(REAL_DEFAULT_MIN)
  const [feedback, setFeedback] = useState(false)

  // ⏱ 시계 — 0이 되면 잠근다(한 번만)
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (!running) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [running])
  const left = round && running ? leftSecOf(round, now) : null
  useEffect(() => {
    if (!rec || !round || !running || round.locked || left === null || left > 0) return
    save({ ...rec, rounds: [...rec.rounds.slice(0, -1), { ...round, locked: true }] })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left, running])

  // 🚪 화면 이탈 — 탭 숨김(다른 앱·탭) + 창 포커스 잃음(다른 창). 둘이 한꺼번에 오면 한 번으로 센다.
  const recRef = useRef(rec); recRef.current = rec
  useEffect(() => {
    if (!running || round?.locked) return
    let lastAt = 0
    const bump = () => {
      const t = Date.now()
      if (t - lastAt < 1500) return
      lastAt = t
      const r = recRef.current
      const cur = r?.rounds[r.rounds.length - 1]
      if (!r || !cur || cur.endedAt || cur.locked) return
      save({ ...r, rounds: [...r.rounds.slice(0, -1), { ...cur, leaves: (cur.leaves || 0) + 1 }] })
    }
    const onVis = () => { if (document.visibilityState === 'hidden') bump() }
    window.addEventListener('blur', bump)
    document.addEventListener('visibilitychange', onVis)
    return () => { window.removeEventListener('blur', bump); document.removeEventListener('visibilitychange', onVis) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, round?.locked, rec?.rounds.length])

  if (!ws && !synced) return <div className="py-20 text-center text-sm text-ink2">학습지를 불러오는 중이에요…</div>
  if (!ws || !mine) return <Navigate to="/student/worksheets" replace />

  // 선생님이 «시험»으로 낸 학습지는 시험 화면으로만 본다(응시 전 미리 보기 방지). 응시를 마친 뒤엔 연습으로 열린다.
  const exam = examOf(assignments, me.id, ws.id)
  const examDone = gradings.some((g) => g.studentId === me.id && g.source === '학습지' && g.worksheetId === ws.id && g.results.length > 0)
  if (exam && !examDone) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-clay/40 bg-red-50 p-8 text-center">
        <p className="text-lg font-black text-clay">⏱ 선생님이 낸 시험이에요</p>
        <p className="mt-1 text-sm text-ink2">시험은 시험 화면에서 먼저 보고, 응시를 마친 뒤에 실전 모드로 다시 연습할 수 있어요.</p>
        <button onClick={() => nav(`/student/solve/${ws.id}`)} className="mt-4 rounded-lg bg-clay px-4 py-2 text-sm font-bold text-paper">시험 화면으로</button>
      </div>
    )
  }

  const byId = new Map(list.map((p) => [p.id, p]))
  const grade = (p: Problem, a: string): boolean | null =>
    !a.trim() ? false : isSelfGraded(p) ? null : autoCorrect(p, a)

  const start = (kind: RealRound['kind'], ids: string[], min: number, fb: boolean) => {
    const base = kind === '본시험' ? { feedback: fb, rounds: [] } : rec!
    save({ ...base, rounds: [...base.rounds, { kind, ids, minutes: min, startedAt: Date.now(), answers: {}, leaves: 0 }] })
    setNow(Date.now())
    window.scrollTo?.(0, 0)
  }
  const setAns = (pid: string, v: string) => {
    if (!rec || !round || round.locked || round.endedAt) return
    save({ ...rec, rounds: [...rec.rounds.slice(0, -1), { ...round, answers: { ...round.answers, [pid]: v } }] })
  }
  const finish = (ask: boolean) => {
    if (!rec || !round) return
    const blank = round.ids.filter((id) => !(round.answers[id] ?? '').trim()).length
    if (ask && !confirm(blank ? `아직 비어 있는 문제가 ${blank}개 있어요. 제출할까요?` : '제출할까요? 제출하면 답을 고칠 수 없어요.')) return
    const results: Record<string, boolean | null> = {}
    for (const id of round.ids) { const p = byId.get(id); if (p) results[id] = grade(p, round.answers[id] ?? '') }
    save({ ...rec, rounds: [...rec.rounds.slice(0, -1), { ...round, endedAt: Date.now(), results }] })
    window.scrollTo?.(0, 0)
  }

  const header = (
    <div className="mb-4 flex flex-wrap items-center gap-3">
      <button onClick={() => nav(`/student/solve/${ws.id}`)} disabled={running && !round?.locked}
        title={running ? '실전 모드 중에는 나갈 수 없어요 — 제출하면 나갈 수 있어요' : undefined}
        className="rounded-lg border border-line px-3 py-2 text-sm font-semibold hover:bg-paper2 disabled:opacity-40">←</button>
      <h1 className="grow text-lg font-black">⏱ 실전 모드 · {ws.title}</h1>
      {running && round && (
        <>
          <span className="rounded-lg bg-amber-soft px-3 py-2 text-sm font-black text-amber" data-testid="real-leaves">🚪 이탈 {round.leaves}회</span>
          <span data-testid="real-clock" className={`rounded-lg px-3 py-2 text-sm font-black tabular-nums ${
            round.locked ? 'bg-ink text-paper' : left !== null && left <= 60 ? 'animate-pulse bg-clay text-paper' : 'bg-red-50 text-clay'}`}>
            {round.locked ? '⏰ 시간 끝' : `⏱ ${fmtClock(left ?? 0)}`}
          </span>
        </>
      )}
    </div>
  )

  // ── 1) 시작 전: 시간·옵션 고르기 ─────────────────────────────────
  if (!rec || !round) {
    return (
      <div className="mx-auto max-w-2xl">
        {header}
        <section className="rounded-2xl border border-line bg-white p-6">
          <p className="text-sm text-ink2">시험장처럼 풀어 봐요. 시간이 끝나면 <b className="text-ink">제출이 잠기고</b>, 다른 앱이나 창으로 나가면 <b className="text-ink">이탈 횟수</b>가 결과지에 남아요. 풀이 중에는 정답이 보이지 않아요.</p>
          <p className="mt-4 text-sm font-black">시험 시간</p>
          <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="시험 시간">
            {REAL_MINUTES.map((m) => (
              <button key={m} type="button" onClick={() => setMinutes(m)} aria-pressed={minutes === m}
                className={`rounded-lg border px-4 py-2 text-sm font-bold ${minutes === m ? 'border-pine bg-pine text-paper' : 'border-line bg-white text-ink2 hover:bg-paper2'}`}>
                {m}분{m === REAL_DEFAULT_MIN ? ' (기본)' : ''}
              </button>
            ))}
          </div>
          <label className="mt-4 flex items-center gap-2 text-sm">
            <input type="checkbox" checked={feedback} onChange={(e) => setFeedback(e.target.checked)} data-testid="real-feedback" />
            풀이 중 <b>맞음·틀림만</b> 알려 주기 <span className="text-xs text-ink2">(정답은 안 보여 줘요)</span>
          </label>
          <p className="mt-3 text-xs text-ink2">{list.length ? `${list.length}문항` : '문제를 불러오는 중…'} · 틀린 문항은 끝나고 {RETRY_MIN}분 동안 다시 풀 수 있어요. 이 기록은 숙제 채점과 따로 남아요.</p>
          <button type="button" onClick={() => start('본시험', list.map((p) => p.id), minutes, feedback)} disabled={!list.length}
            className="mt-5 w-full rounded-xl bg-pine py-3 text-base font-black text-paper disabled:opacity-40">▶ {minutes}분 실전 시작</button>
        </section>
      </div>
    )
  }

  // ── 2) 푸는 중 ───────────────────────────────────────────────────
  if (running) {
    const items = round.ids.map((id) => byId.get(id)).filter((p): p is Problem => !!p)
    const answeredN = round.ids.filter((id) => (round.answers[id] ?? '').trim()).length
    return (
      <div className="mx-auto max-w-3xl pb-24">
        {header}
        {round.kind === '다시풀기' && (
          <p className="mb-3 rounded-xl bg-amber-soft px-4 py-2 text-sm font-bold text-amber">🔁 틀린 문항 다시 풀기 — {RETRY_MIN}분 제한</p>
        )}
        {round.locked && (
          <div className="mb-4 rounded-2xl border-2 border-ink bg-paper2 p-4 text-center" data-testid="real-locked">
            <p className="text-base font-black">⏰ 시험 시간이 끝났어요 — 제출이 잠겼어요</p>
            <p className="mt-1 text-sm text-ink2">답을 더 고칠 수 없어요. 쓴 데까지만 채점해요.</p>
            <button type="button" onClick={() => finish(false)}
              className="mt-3 rounded-lg bg-pine px-6 py-2.5 text-sm font-black text-paper">채점 결과 보기</button>
          </div>
        )}
        <div className="grid gap-4">
          {items.map((p) => {
            const a = round.answers[p.id] ?? ''
            const fb = rec.feedback && a.trim() ? grade(p, a) : undefined
            return (
              <section key={p.id} className="rounded-2xl border border-line bg-white p-4" data-real-q={p.id}>
                <div className="mb-2 text-sm font-black">{noOf.get(p.id)}번</div>
                <ProblemContent p={p} />
                <div className={`mt-3 ${round.locked ? 'pointer-events-none opacity-60' : ''}`} aria-disabled={round.locked}>
                  {isSelfGraded(p)
                    ? <input value={a} disabled={round.locked} onChange={(e) => setAns(p.id, e.target.value)} placeholder="답 쓰기(선생님이 확인)"
                        className="w-full rounded-lg border border-line px-3 py-2 text-sm" />
                    : <AnswerInput p={p} value={a} level={levelFromGrade(ws.grade)} onChange={(v) => setAns(p.id, v)} />}
                </div>
                {fb !== undefined && (
                  <p data-testid="real-mark" className={`mt-2 text-sm font-black ${fb === null ? 'text-ink2' : fb ? 'text-pine-dark' : 'text-clay'}`}>
                    {fb === null ? '선생님이 확인하는 문항' : fb ? '○ 맞음' : '✗ 틀림'}
                  </p>
                )}
              </section>
            )
          })}
        </div>
        {!round.locked && (
          <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-white/95 px-4 py-3">
            <div className="mx-auto flex max-w-3xl items-center gap-3">
              <span className="text-sm text-ink2">{answeredN}/{round.ids.length}문항 답함</span>
              <div className="grow" />
              <button type="button" onClick={() => finish(true)} data-testid="real-submit"
                className="rounded-lg bg-pine px-6 py-2.5 text-sm font-black text-paper">제출하기</button>
            </div>
          </div>
        )}
      </div>
    )
  }

  // ── 3) 결과지 ────────────────────────────────────────────────────
  const first = rec.rounds[0]
  const retry = rec.rounds.find((r) => r.kind === '다시풀기')
  const tally = (r: RealRound) => {
    const vals = r.ids.map((id) => r.results?.[id])
    return { right: vals.filter((v) => v === true).length, wrong: vals.filter((v) => v === false).length, check: vals.filter((v) => v === null).length, total: r.ids.length }
  }
  const t1 = tally(first)
  const wrongIds = first.ids.filter((id) => first.results?.[id] === false)
  const used = (r: RealRound) => fmtClock(Math.min(r.minutes * 60, Math.round(((r.endedAt ?? Date.now()) - r.startedAt) / 1000)))
  return (
    <div className="mx-auto max-w-3xl">
      {header}
      <section className="rounded-2xl border border-line bg-white p-6" data-testid="real-result">
        <div className="text-sm font-semibold text-ink2">⏱ 실전 모드 결과지</div>
        <div className="mt-1 text-xl font-black">총 {t1.total}문제 중 <span className="text-pine-dark">{t1.right}문제</span> 맞혔어요</div>
        <ul className="mt-3 grid gap-1 text-sm">
          <li>시험 시간 {first.minutes}분 · 쓴 시간 {used(first)}{first.locked ? ' · ⏰ 시간 끝 잠금' : ''}</li>
          <li>틀림 {t1.wrong}{t1.check ? ` · 선생님 확인 ${t1.check}` : ''} · 풀이 중 알림 {rec.feedback ? '맞음·틀림만' : '없음'}</li>
          {retry && (() => { const t2 = tally(retry); return (
            <li>🔁 틀린 문항 다시 풀기({RETRY_MIN}분): {t2.total}문제 중 {t2.right}문제 맞힘 · 쓴 시간 {used(retry)}{retry.locked ? ' · 잠금' : ''}</li>) })()}
          <li className="font-black text-clay" data-testid="real-leave-line">🚪 {leaveLine(rec)}</li>
        </ul>
        <div className="mt-4 flex flex-wrap gap-1.5">
          {first.ids.map((id) => {
            const v = first.results?.[id]
            const v2 = retry?.results?.[id]
            return (
              <span key={id} className={`rounded px-2 py-1 text-xs font-bold ${v === true ? 'bg-pine-soft text-pine-dark' : v === false ? 'bg-red-50 text-clay' : 'bg-paper2 text-ink2'}`}>
                {noOf.get(id)}번 {v === true ? '○' : v === false ? '✗' : '확인'}{v2 !== undefined ? ` → ${v2 === true ? '○' : v2 === false ? '✗' : '확인'}` : ''}
              </span>
            )
          })}
        </div>
        <p className="mt-3 text-xs text-ink2">실전 모드는 정답을 보여 주지 않아요. 정답·해설은 학습지 풀기 화면에서 확인해요. 이 기록은 숙제 채점과 따로 남아요.</p>
        <div className="mt-5 flex flex-wrap gap-2">
          {!retry && wrongIds.length > 0 && (
            <button type="button" onClick={() => start('다시풀기', wrongIds, RETRY_MIN, rec.feedback)} data-testid="real-retry"
              className="rounded-lg bg-clay px-4 py-2.5 text-sm font-black text-paper">🔁 틀린 {wrongIds.length}문항 다시 풀기 ({RETRY_MIN}분)</button>
          )}
          <button type="button" onClick={() => { if (confirm('실전 모드를 처음부터 다시 볼까요? 지난 기록은 지워져요.')) save(null) }}
            className="rounded-lg border border-line px-4 py-2.5 text-sm font-bold">처음부터 다시</button>
          <button type="button" onClick={() => nav(`/student/solve/${ws.id}`)}
            className="rounded-lg border border-line px-4 py-2.5 text-sm font-bold">학습지로</button>
        </div>
      </section>
    </div>
  )
}
