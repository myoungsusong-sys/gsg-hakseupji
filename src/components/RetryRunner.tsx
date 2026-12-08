import { useEffect, useMemo, useRef, useState } from 'react'
import type { Problem } from '../types'
import { DIFF_LABEL } from '../types'
import { useStore } from '../lib/store'
import { dateKey } from '../lib/dates'
import { FLOOR_NAME, type Floor } from '../lib/mastery'
import { retryPlan, dayLabelKo, retryHints, clipMemo, paceOf, RECALL_SECONDS, MEMO_MAX, type RetryDueItem, type RetryItem, type RetryPlan, type RetryKind } from '../lib/masteryRetry'
import { courseIdOfType, subjectOfType, typeName, typeUnitName, stripCountTag } from '../data/curriculum'
import { problemCoursesOf } from '../data/problemCourses'
import ProblemContent from './ProblemContent'
import MathText from './MathText'
import InkCanvas, { PEN_SIZES, PEN_COLORS, type Stroke } from './student/InkCanvas'
import { autoCorrect, choiceAnswerCount, choiceSlots, isChoiceQ, isImgAnswer, isSelfGraded, toggleChoice } from './student/AnswerInput'
import { answerParts, joinAnswerParts, joinPlainParts, plainAnswerParts } from '../lib/answers'
import MathAnswerField, { levelFromCourse } from './student/MathAnswerField'
import { answerUnit } from '../lib/mathAnswer'
import Celebrate from './student/Celebrate'
import { slowPicks, secLabel, elapsedSec, SLOW_MSG } from '../lib/slowItems'
import { useNavigate } from 'react-router-dom'
import { usePreview, PREVIEW_LOCK_TITLE } from '../pages/student/common'

/**
 * 🔁 지난 시간 틀린 문제 다시 풀기 — 학생 화면 (2026-11-29 명수쌤 지시, 규칙은 lib/masteryRetry.ts)
 *
 * 승강제 메뉴로 들어오면 **오늘 사다리보다 먼저** 이 화면이 뜬다. 한 문제씩 풀고, 맞았는지 바로 알려 준다.
 * 틀리면 정답·해설을 보여 주고 «다음 수업에 한 번 더 나와요»라고 알린다. 다 풀면 결과를 보여 주고 오늘 승강제로 넘긴다.
 * 결과는 한 문제 풀 때마다 바로 저장한다 — 중간에 나가도 푼 것은 남고, 다시 들어오면 남은 것부터 이어진다.
 */

// ── 유형 → 문제 파일 과정 (커리큘럼 밖 유형은 public/type-course.json 색인으로) ──
let typeCourse: Record<string, string> | null = null
let typeCourseReq: Promise<Record<string, string>> | null = null
function loadTypeCourse(): Promise<Record<string, string>> {
  if (typeCourse) return Promise.resolve(typeCourse)
  typeCourseReq ??= fetch(`${import.meta.env.BASE_URL}type-course.json`)
    .then((r) => (r.ok ? r.json() : {}))
    .catch(() => ({}))
    .then((d: Record<string, string>) => (typeCourse = d))
  return typeCourseReq
}

/** 오늘의 다시 풀기 계획 — 날짜는 화면을 연 날 기준(자정을 넘겨도 그 수업 중에는 바뀌지 않는다) */
export function useRetryPlan(studentId: string): RetryPlan {
  const { masteries, masteryRetries } = useStore()
  const [today] = useState(() => dateKey(new Date()))
  return useMemo(() => retryPlan(masteries, masteryRetries, studentId, today), [masteries, masteryRetries, studentId, today])
}

/** 다시 풀 문제들의 원문을 문제은행에서 불러온다. missing = 다 불러왔는데 없는 문항 */
export function useRetryProblems(items: { problemId: string; typeId: string }[]) {
  const { problems, ensureCourse, poolLoaded } = useStore()
  const [idx, setIdx] = useState<Record<string, string> | null>(typeCourse)
  const [timedOut, setTimedOut] = useState(false)
  useEffect(() => { loadTypeCourse().then(setIdx) }, [])
  useEffect(() => { const t = setTimeout(() => setTimedOut(true), 20_000); return () => clearTimeout(t) }, [])
  const coursesOf = useMemo(() => {
    const m = new Map<string, string[]>()
    for (const it of items) {
      const cs = new Set<string>()
      const c1 = courseIdOfType(it.typeId)
      if (c1) cs.add(c1)
      const c2 = idx?.[it.typeId]
      if (c2) cs.add(c2)
      for (const c of problemCoursesOf([it.problemId])) cs.add(c)
      m.set(it.problemId, [...cs])
    }
    return m
  }, [items, idx])
  const need = useMemo(() => [...new Set([...coursesOf.values()].flat())], [coursesOf])
  useEffect(() => { need.forEach((c) => ensureCourse(c)) }, [need.join('|')])   // eslint-disable-line react-hooks/exhaustive-deps
  const byId = useMemo(() => {
    const want = new Set(items.map((x) => x.problemId))
    const m = new Map<string, Problem>()
    for (const p of problems) if (want.has(p.id)) m.set(p.id, p)
    return m
  }, [problems, items])
  const missing = useMemo(() => {
    const s = new Set<string>()
    for (const it of items) {
      if (byId.has(it.problemId)) continue
      const cs = coursesOf.get(it.problemId) ?? []
      const allLoaded = !!idx && cs.every((c) => poolLoaded.has(c))
      if (timedOut || allLoaded) s.add(it.problemId)
    }
    return s
  }, [items, byId, coursesOf, poolLoaded, idx, timedOut])
  return { byId, missing }
}

export default function RetryRunner({ studentId, items, fromDay, onFinish, finishLabel = '오늘 승강제 시작하기 →', easier = false }: {
  studentId: string
  /** 지난 첫 회독 정답률이 40% 미만 — 단서 1단계를 처음부터 펼친다 */
  easier?: boolean
  /** 시작할 때의 목록(스냅샷) — 푸는 도중 저장으로 계획이 바뀌어도 화면이 흔들리지 않게 */
  items: RetryDueItem[]
  fromDay: string
  onFinish: () => void
  finishLabel?: string
}) {
  const { saveRetryResult, allStudents } = useStore()
  const [day] = useState(() => dateKey(new Date()))
  const { byId, missing } = useRetryProblems(items)
  const [results, setResults] = useState<Record<string, RetryItem>>({})
  // 지금 풀 문항 = 아직 결과가 없고 원문을 못 찾은 것도 아닌 첫 문항
  const queue = items.filter((x) => !missing.has(x.problemId))
  const curItem = queue.find((x) => !results[x.problemId])
  const [shownId, setShownId] = useState<string | null>(null)       // 채점 뒤 해설을 보는 중인 문항(다음을 누를 때까지 붙잡는다)
  const item = shownId ? items.find((x) => x.problemId === shownId) : curItem
  const p = item ? byId.get(item.problemId) : undefined
  const done = queue.length - queue.filter((x) => !results[x.problemId]).length
  const grade = allStudents.find((s) => s.id === studentId)?.grade

  if (!item) {
    return <Summary items={queue} results={results} fromDay={fromDay} skipped={items.length - queue.length}
      onFinish={onFinish} finishLabel={finishLabel}
      onMarkConfused={(pid) => {
        // ⏱ «오래 걸린 문제» 제안을 받아 헷갈림 표시 — 맞힌 문제도 다음 회독에 한 번 더 나온다
        const rec = results[pid]
        if (!rec || rec.confused) return
        const next: RetryItem = { ...rec, confused: true }
        setResults((m) => ({ ...m, [pid]: next }))
        saveRetryResult(studentId, day, fromDay, next)
      }} />
  }

  return (
    <div className="rounded-2xl border-2 border-amber/60 bg-white p-5">
      <div className="mb-2 flex flex-wrap items-baseline gap-2">
        <h2 className="text-base font-black">🔁 지난 시간 틀린 문제 다시 풀기</h2>
        <span className="text-xs text-ink2">{fromDay ? `${dayLabelKo(fromDay)} 수업에서 틀린 문제예요` : '지난 수업에서 틀린 문제예요'}</span>
        <span className="ml-auto rounded-full bg-amber-soft px-2.5 py-1 text-xs font-black tabular-nums text-amber">
          {Math.min(done + 1, queue.length)} / {queue.length}
        </span>
      </div>
      <p className="mb-3 text-xs text-ink2">오늘 승강제를 하기 전에, 지난번에 틀리거나 헷갈린 문제와 복습할 문제를 한 번 더 풀어서 이해했는지 확인해요.</p>
      <div className="mb-4 h-1.5 rounded-full bg-line">
        <div className="h-1.5 rounded-full bg-amber transition-all" style={{ width: `${Math.round((done / Math.max(1, queue.length)) * 100)}%` }} />
      </div>
      {!p ? (
        <div className="py-10 text-center text-sm text-ink2">문제를 불러오는 중…</div>
      ) : (
        <SolveOne key={p.id} p={p} item={item} course={courseIdOfType(item.typeId) || undefined} grade={grade} easier={easier}
          onJudged={(r) => {
            const rec: RetryItem = { problemId: item.problemId, typeId: item.typeId, floor: item.floor, wrongAt: item.wrongAt, at: new Date().toISOString(),
              kind: item.kind ?? 'wrong', round: item.misses + 1, ...r }
            setResults((m) => ({ ...m, [item.problemId]: rec }))
            setShownId(item.problemId)
            saveRetryResult(studentId, day, fromDay, rec)
          }}
          onNext={(note) => {
            // «헷갈렸어요»·메모는 채점 뒤에 적으므로 다음을 누를 때 한 번 더 저장(같은 문항은 마지막 결과로 바뀐다)
            const rec = results[item.problemId]
            if (rec && (!!note.confused !== !!rec.confused || (note.memo || '') !== (rec.memo || ''))) {
              const next: RetryItem = { ...rec, confused: note.confused || undefined, memo: note.memo || undefined }
              setResults((m) => ({ ...m, [item.problemId]: next }))
              saveRetryResult(studentId, day, fromDay, next)
            }
            setShownId(null)
          }} />
      )}
    </div>
  )
}

/** ⏱ 오래 걸린 문제 — 평균 시간과 가장 오래 고민한 1~2문제, «헷갈린 문제» 표시 후보 제안 */
function SlowBox({ avg, picks, onMark }: {
  avg: number
  picks: { key: string; no: number; sec: number; correct: boolean; confused: boolean }[]
  onMark?: (problemId: string) => void
}) {
  return (
    <div className="mx-auto mt-3 max-w-md rounded-lg border border-amber/40 bg-amber-soft/30 px-3 py-2 text-left text-sm">
      <p className="font-bold text-ink">⏱ 오래 걸린 문제 <span className="text-xs font-semibold text-ink2">· 문제당 평균 {secLabel(avg)}</span></p>
      {picks.length === 0 ? (
        <p className="mt-1 text-xs text-ink2">유난히 오래 멈춘 문제는 없었어요. 지금처럼 풀어 보시기 바랍니다.</p>
      ) : picks.map((x) => (
        <div key={x.key} className="mt-1.5 rounded-md bg-white/80 px-2.5 py-1.5">
          <p className="text-xs"><b>{x.no}번 · {secLabel(x.sec)}</b> — {SLOW_MSG}</p>
          {x.correct ? (
            x.confused
              ? <p className="mt-0.5 text-[11px] font-bold text-amber">✓ 헷갈린 문제로 표시했어요 — 다음 시간에 한 번 더 나와요.</p>
              : onMark && (
                <button type="button" onClick={() => onMark(x.key)}
                  className="mt-1 rounded-md border border-amber px-2 py-0.5 text-[11px] font-bold text-amber hover:bg-amber-soft">
                  헷갈린 문제로 표시하기 (추천)
                </button>
              )
          ) : <p className="mt-0.5 text-[11px] text-ink2">또 틀린 문제라 다음 수업에 다시 나와요.</p>}
        </div>
      ))}
    </div>
  )
}

/** 문제 하나 — 답 입력 → 자동 채점(승강제와 같은 채점) → 맞음/또 틀림 → 다음 */
export const KIND_LABEL: Record<RetryKind, string> = { wrong: '틀린 문제', confused: '헷갈렸던 문제', spaced: '복습' }

function SolveOne({ p, item, course, grade, easier, onJudged, onNext }: {
  p: Problem; item: RetryDueItem; course?: string; grade?: string; easier?: boolean
  onJudged: (r: { correct: boolean; answer?: string; unknown?: boolean; hints?: number; sec?: number }) => void
  onNext: (note: { confused: boolean; memo: string }) => void
}) {
  const kind: RetryKind = item.kind ?? 'wrong'
  // ⏳ 먼저 떠올려 보세요 — RECALL_SECONDS 초 동안 답 칸을 잠근다
  const [wait, setWait] = useState(RECALL_SECONDS)
  // ⏱ 풀이 시간 — 답 칸이 풀린 순간(먼저 떠올리기 5초 뒤)부터 채점까지
  //    창을 뒤로 보낸(다른 앱·탭) 시간은 빼서 «오래 걸린 문제»가 부풀지 않게 한다
  const startMs = useRef(0)
  const hiddenAt = useRef(0)
  useEffect(() => { if (wait <= 0 && !startMs.current) startMs.current = Date.now() }, [wait])
  useEffect(() => {
    const onVis = () => {
      if (document.hidden) hiddenAt.current = Date.now()
      else if (hiddenAt.current) { if (startMs.current) startMs.current += Date.now() - hiddenAt.current; hiddenAt.current = 0 }
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])
  useEffect(() => {
    if (wait <= 0) return
    const t = setTimeout(() => setWait((w) => w - 1), 1000)
    return () => clearTimeout(t)
  }, [wait])
  // 💡 단서 — 틀린·헷갈린 문제만. 차례(단원) → 첫 글자 → 낱말 하나
  const hints = useMemo(() => retryHints(p, typeUnitName(item.typeId), stripCountTag(typeName(item.typeId))), [p, item.typeId])
  const [hintN, setHintN] = useState(kind !== 'spaced' && easier ? 1 : 0)
  const [confused, setConfused] = useState(false)
  const [memo, setMemo] = useState('')
  const [picked, setPicked] = useState<number | null>(null)
  const [input, setInput] = useState('')
  const [sel, setSel] = useState('')
  const [partVals, setPartVals] = useState<string[]>([])
  const [judged, setJudged] = useState<boolean | null>(null)
  const [revealed, setRevealed] = useState(false)
  const [unknown, setUnknown] = useState(false)
  // ✏️ 필기 — 승강제 화면과 같은 펜(골라야 써진다). 이 기기 메모리에만 둔다
  const [tool, setTool] = useState<'none' | 'pen' | 'eraser'>('none')
  const [ink, setInk] = useState<Stroke[]>([])
  const noWorkArea = ['국어', '사회', '도덕', '역사', '영어'].includes(subjectOfType(item.typeId) ?? '수학')
  const top = useRef<HTMLDivElement>(null)
  useEffect(() => { top.current?.scrollIntoView({ block: 'nearest' }) }, [])

  const isChoice = isChoiceQ(p)   // 12/02: 정답이 번호로 읽힐 때만 번호 단추
  const multi = isChoice && choiceAnswerCount(p.answer) > 1
  const labeled = !isChoice ? answerParts(p.answer) : null
  const plain = !isChoice && !labeled ? plainAnswerParts(p.answer) : null
  const nParts = labeled?.length ?? plain?.length ?? 0
  const joinedParts = labeled ? joinAnswerParts(partVals, p.answer) : plain ? joinPlainParts(partVals) : ''
  const kp = course ? levelFromCourse(course) : grade?.startsWith('초') ? '초등' : grade?.startsWith('중') ? '중등' : '고등'
  const unit = !isChoice && nParts === 0 ? answerUnit(p.answer) : null

  function judge(answer: string) {
    if (judged !== null) return
    const ok = autoCorrect(p, answer)
    setJudged(ok); setRevealed(true)
    onJudged({ correct: ok, answer, hints: hintN || undefined, sec: elapsedSec(startMs.current, Date.now()) })
  }
  function giveUp() {
    if (judged !== null) return
    setUnknown(true); setJudged(false); setRevealed(true)
    onJudged({ correct: false, unknown: true, hints: hintN || undefined, sec: elapsedSec(startMs.current, Date.now()) })
  }

  return (
    <div ref={top}>
      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
        <span className="rounded bg-paper2 px-2 py-0.5 font-bold">{stripCountTag(typeName(item.typeId))}</span>
        <span className="rounded bg-pine-soft px-2 py-0.5 font-bold text-pine-dark">승강제 {FLOOR_NAME[(Math.min(4, Math.max(0, item.floor)) as Floor)]} 단계</span>
        <span className="rounded bg-paper2 px-2 py-0.5">{DIFF_LABEL[p.diff]}</span>
        <span className={`rounded px-2 py-0.5 font-bold ${kind === 'spaced' ? 'bg-pine-soft text-pine-dark' : 'bg-amber-soft text-amber'}`}>
          {kind === 'spaced' ? `${KIND_LABEL.spaced} · ${item.spacedDay === 1 ? '하루' : item.spacedDay === 3 ? '사흘' : '일주일'} 뒤` : KIND_LABEL[kind]}
        </span>
        {item.misses > 0 && <span className="rounded bg-amber-soft px-2 py-0.5 font-bold text-amber">다시 풀기 {item.misses + 1}번째</span>}
      </div>
      {judged === null && wait > 0 && (
        <div className="mb-3 flex items-center gap-3 rounded-xl border border-pine/40 bg-pine-soft/40 px-4 py-3" role="status">
          <span className="text-2xl font-black tabular-nums text-pine-dark">{wait}</span>
          <div className="text-sm">
            <b className="text-pine-dark">먼저 떠올려 보세요</b>
            <p className="text-xs text-ink2">답을 쓰기 전에 지난번에 배운 풀이를 머릿속으로 떠올려 봐요. {wait}초 뒤에 답 칸이 열려요.</p>
          </div>
        </div>
      )}
      {judged === null && kind !== 'spaced' && (
        <div className="mb-3 rounded-xl border border-amber/40 bg-amber-soft/30 px-4 py-2">
          {hints.slice(0, hintN).map((h) => (
            <p key={h.step} className="text-sm"><b className="text-amber">💡 단서 {h.step} · {h.label}</b> {h.text}</p>
          ))}
          {hintN < hints.length ? (
            <button type="button" disabled={wait > 0} onClick={() => setHintN((n) => Math.min(hints.length, n + 1))}
              className="mt-1 text-xs font-bold text-amber underline disabled:opacity-40">
              {hintN === 0 ? '막히면 단서 보기 (1/3 차례)' : `다음 단서 보기 (${hintN + 1}/3 ${hints[hintN].label})`}
            </button>
          ) : <p className="mt-1 text-[11px] text-ink2">단서를 다 봤어요 — 이제 직접 풀어 봐요.</p>}
        </div>
      )}

      <div className="rounded-xl border border-line p-4">
        <div className="mb-2 flex items-center gap-1.5">
          <span className="text-[11px] text-ink2">{tool === 'none' ? '✏️ 펜을 누르면 문제 위에 풀이를 쓸 수 있어요' : tool === 'pen' ? '✏️ 쓰는 중' : '◻ 지우는 중'}</span>
          <div className="grow" />
          <button type="button" onClick={() => setInk((s) => s.slice(0, -1))} disabled={!ink.length} title="되돌리기"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-line bg-white text-sm disabled:opacity-30">↶</button>
          <button type="button" onClick={() => setTool((t) => (t === 'pen' ? 'none' : 'pen'))} title="펜"
            className={`flex h-9 w-9 items-center justify-center rounded-lg border text-sm ${tool === 'pen' ? 'border-pine bg-pine text-paper' : 'border-line bg-white'}`}>✏️</button>
          <button type="button" onClick={() => setTool((t) => (t === 'eraser' ? 'none' : 'eraser'))} title="지우개"
            className={`flex h-9 w-9 items-center justify-center rounded-lg border text-sm ${tool === 'eraser' ? 'border-pine bg-pine text-paper' : 'border-line bg-white'}`}>◻</button>
        </div>
        <InkCanvas strokes={ink} live tool={tool} color={PEN_COLORS[0]} size={PEN_SIZES[1]} handWrite
          onCommit={(s) => setInk((a) => [...a, s])}>
          <ProblemContent p={p} hideChoices />
          {!noWorkArea && (
            <div className="mt-3 flex h-56 items-start justify-end rounded-lg border border-dashed border-line/80 bg-paper2/20 p-2">
              {ink.length === 0 && <span className="text-[11px] text-ink2/60">풀이 칸</span>}
            </div>
          )}
        </InkCanvas>
        {isChoice && (
          <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2">
            {choiceSlots(p).map((c, i) => (
              <button key={i} type="button" disabled={judged !== null || wait > 0}
                onClick={() => { if (multi) setSel((v) => toggleChoice(v, '①②③④⑤⑥⑦⑧⑨⑩'[i])); else { setPicked(i); judge('①②③④⑤⑥⑦⑧⑨⑩'[i]) } }}
                className={`rounded-lg border px-3 py-1.5 text-sm ${
                  (multi ? sel.split(',').includes('①②③④⑤⑥⑦⑧⑨⑩'[i]) : picked === i) ? 'border-pine bg-pine-soft font-bold' : 'border-line hover:bg-paper2'}`}>
                {'①②③④⑤⑥⑦⑧⑨⑩'[i]}{c ? <> <MathText text={c} /></> : null}
              </button>
            ))}
          </div>
        )}
        {multi && judged === null && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-xs text-ink2">정답이 여러 개인 문제예요 — 해당 번호를 모두 고른 뒤 제출해요</span>
            <button type="button" disabled={!sel} onClick={() => judge(sel)}
              className="ml-auto rounded-lg bg-pine px-5 py-2 text-sm font-bold text-paper disabled:opacity-40">제출</button>
          </div>
        )}
      </div>

      {judged === null && wait <= 0 && !isChoice && !isSelfGraded(p) && nParts > 0 && (
        <form className="mt-3 flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (joinedParts) { setInput(joinedParts); judge(joinedParts) } }}>
          <div className="grid flex-1 gap-1.5">
            <span className="text-[11px] text-ink2">답이 {nParts}개인 문제예요 — 칸마다 하나씩 적어요</span>
            {Array.from({ length: nParts }, (_, k) => (
              <div key={k} className="flex items-start gap-2">
                {labeled && <span className="mt-2 w-8 shrink-0 text-sm font-bold text-ink2">({labeled[k].label})</span>}
                <MathAnswerField value={partVals[k] ?? ''} level={kp} width="w-40" placeholder={`답 ${k + 1}`} defaultOpen={k === 0}
                  onChange={(v) => setPartVals((pv) => { const n = [...pv]; n[k] = v; return n })}
                  onSubmit={() => { if (joinedParts) { setInput(joinedParts); judge(joinedParts) } }} />
              </div>
            ))}
          </div>
          <button type="submit" disabled={!joinedParts} className="rounded-lg bg-pine px-5 py-2.5 text-sm font-bold text-paper disabled:opacity-40">제출</button>
        </form>
      )}
      {judged === null && wait <= 0 && !isChoice && !isSelfGraded(p) && nParts === 0 && (
        <form className="mt-3" onSubmit={(e) => { e.preventDefault(); if (input.trim()) judge(input) }}>
          <div className="flex flex-wrap items-start gap-2">
            <MathAnswerField value={input} onChange={setInput} level={kp} width="w-44" defaultOpen hideUnits={!!unit}
              placeholder={unit ? '숫자만' : '답 입력'} onSubmit={() => { if (input.trim()) judge(input) }} />
            {unit && <span className="mt-2 text-sm font-bold text-ink">{unit.label}</span>}
            <button type="submit" disabled={!input.trim()} className="mt-0.5 rounded-lg bg-pine px-5 py-2.5 text-sm font-bold text-paper disabled:opacity-40">제출</button>
          </div>
        </form>
      )}
      {judged === null && wait <= 0 && !isChoice && isSelfGraded(p) && (
        !revealed ? (
          <button type="button" onClick={() => setRevealed(true)}
            className="mt-3 w-full rounded-lg border border-pine py-2.5 text-sm font-bold text-pine hover:bg-pine-soft">풀었습니다 — 정답 보기</button>
        ) : (
          <div className="mt-3 rounded-xl border border-line bg-paper2/40 p-3">
            <p className="text-xs text-ink2">이 문항은 자동 채점이 안 됩니다. 정답과 대조해 직접 표시해 주세요.</p>
            <AnswerAndSolution p={p} />
            <div className="mt-3 flex gap-2">
              <button type="button" onClick={() => judge('○')} className="flex-1 rounded-lg bg-pine py-2.5 text-sm font-bold text-paper">맞았어요</button>
              <button type="button" onClick={() => judge('✕')} className="flex-1 rounded-lg border border-amber py-2.5 text-sm font-bold text-amber">틀렸어요</button>
            </div>
          </div>
        )
      )}
      {judged === null && wait <= 0 && (
        <button type="button" onClick={giveUp} className="mt-3 text-xs text-ink2 underline hover:text-ink">
          모르겠어요 — 정답과 해설 보기
        </button>
      )}

      {judged === true && (
        <div className="mt-3 rounded-xl border border-pine/50 bg-pine-soft/50 p-3">
          <p className="text-sm font-black text-pine-dark">○ 맞았어요! 이번엔 제대로 이해했어요 👏</p>
          <label className="mt-2 flex items-center gap-2 text-sm">
            <input type="checkbox" checked={confused} onChange={(e) => setConfused(e.target.checked)} className="h-4 w-4" />
            <span>헷갈렸어요 <span className="text-xs text-ink2">(두 답 사이에서 망설였으면 표시 — 다음 시간에 한 번 더 나와요)</span></span>
          </label>
          {confused && <MemoField value={memo} onChange={setMemo} />}
          <button type="button" onClick={() => onNext({ confused, memo: confused ? memo.trim() : '' })} className="mt-3 w-full rounded-lg bg-pine py-2.5 text-sm font-bold text-paper">다음 문제 →</button>
        </div>
      )}
      {judged === false && (
        <div className="mt-3 rounded-xl border border-clay/40 bg-red-50/60 p-3">
          <p className="text-sm font-bold text-clay">{unknown ? '괜찮아요 — 정답과 해설을 천천히 읽어 봐요' : '✕ 또 틀렸어요 — 정답과 해설을 꼭 읽어 봐요'}</p>
          <AnswerAndSolution p={p} />
          <p className="mt-2 text-xs text-ink2">이 문제는 <b>다음 수업에 한 번 더</b> 나와요. 모르는 곳은 선생님께 물어보세요.</p>
          <MemoField value={memo} onChange={setMemo} />
          <button type="button" onClick={() => onNext({ confused: false, memo: memo.trim() })} className="mt-3 w-full rounded-lg bg-clay py-2.5 text-sm font-bold text-white">해설을 봤어요 — 다음 문제 →</button>
        </div>
      )}
    </div>
  )
}

/** 한 줄 메모 — 틀린 단서·다음에 할 행동(MEMO_MAX 자) */
function MemoField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="mt-2">
      <div className="flex items-center gap-2">
        <span className="shrink-0 text-xs font-bold text-ink">✍️ 한 줄 메모</span>
        <input value={value} maxLength={MEMO_MAX} onChange={(e) => onChange(clipMemo(e.target.value))}
          placeholder="틀린 단서·다음엔 이렇게 (예: 부호 확인부터)"
          className="min-w-0 flex-1 rounded-lg border border-line bg-white px-2 py-1.5 text-sm" />
        <span className="shrink-0 text-[11px] tabular-nums text-ink2">{[...value].length}/{MEMO_MAX}</span>
      </div>
    </div>
  )
}

/** 정답이 실제로 적혀 있지 않은 칸(«.»·«해설 참조» 등) */
function noAnswerText(answer: unknown): boolean {
  const a = String(answer ?? '').trim()
  return a === '' || a === '.' || /^(해설|풀이)\s*참조\.?$/.test(a)
}

function AnswerAndSolution({ p }: { p: Problem }) {
  const ans = String(p.answer ?? '')
  return (
    <>
      {!noAnswerText(ans) && (
        <div className="mt-2 text-sm">
          <b>정답</b>{' '}
          {isImgAnswer(ans) ? <img src={ans} alt="정답" className="inline-block max-h-10 align-middle" /> : <MathText text={ans} />}
        </div>
      )}
      {p.solution && (p.solution.startsWith('http')
        ? <img src={p.solution} alt="해설" className="mt-2 w-full max-w-[430px] rounded-lg bg-white" />
        : <div className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-ink2"><MathText text={p.solution} /></div>)}
    </>
  )
}

function Summary({ items, results, fromDay, skipped, onFinish, finishLabel, onMarkConfused }: {
  items: RetryDueItem[]; results: Record<string, RetryItem>; fromDay: string; skipped: number
  onFinish: () => void; finishLabel: string; onMarkConfused?: (problemId: string) => void
}) {
  const rs = items.map((x) => results[x.problemId]).filter(Boolean) as RetryItem[]
  const ok = rs.filter((r) => r.correct).length
  const all = rs.length > 0 && ok === rs.length
  const nConfused = rs.filter((r) => r.correct && r.confused).length
  const pv = paceOf(rs)
  const pct = pv.rate !== undefined ? Math.round(pv.rate * 100) : null
  const slow = slowPicks(rs.map((r) => ({ key: r.problemId, sec: r.sec })))
  const noOf = (pid: string) => rs.findIndex((r) => r.problemId === pid) + 1
  return (
    <div className="rounded-2xl border-2 border-pine bg-white p-6 text-center">
      {all && <Celebrate />}
      <div className="text-4xl">{all ? '🏆' : '📝'}</div>
      <p className="mt-2 text-lg font-black text-pine-dark">
        {rs.length ? `다시 풀기 끝! ${rs.length}문제 중 ${ok}문제 맞았어요` : '다시 풀 문제가 없어요'}
      </p>
      {fromDay && <p className="mt-1 text-xs text-ink2">{dayLabelKo(fromDay)} 수업에서 틀린 문제</p>}
      {rs.length > ok && (
        <p className="mt-2 text-sm text-ink2">또 틀린 <b className="text-clay">{rs.length - ok}문제</b>는 다음 수업에 한 번 더 나와요. 선생님도 결과를 보고 계세요.</p>
      )}
      {nConfused > 0 && <p className="mt-1 text-sm text-ink2">헷갈렸다고 표시한 <b className="text-amber">{nConfused}문제</b>도 다음 시간에 한 번 더 나와요.</p>}
      {pct !== null && (
        <p className={`mx-auto mt-2 max-w-md rounded-lg px-3 py-2 text-sm ${pv.pace === 'easier' ? 'bg-red-50 text-clay' : pv.pace === 'reduce' ? 'bg-pine-soft/60 text-pine-dark' : 'bg-paper2 text-ink'}`}>
          처음 다시 푼 문제 정답률 <b>{pct}%</b> —{' '}
          {pv.pace === 'reduce' ? '잘 기억하고 있어요. 다음부터 복습 횟수를 줄여 드립니다.'
            : pv.pace === 'easier' ? '아직 어려워요. 다음 승강제는 쉬운 단계(기본)부터 다시 풀기 바랍니다.'
            : '좋아요. 남은 문제만 다음 시간에 다시 나와요.'}
        </p>
      )}
      {slow.timed >= 2 && (
        <SlowBox avg={slow.avg} picks={slow.picks.map((x) => {
          const r = results[x.key]
          return { key: x.key, no: noOf(x.key), sec: x.sec, correct: !!r?.correct, confused: !!r?.confused }
        })} onMark={onMarkConfused} />
      )}
      {skipped > 0 && <p className="mt-1 text-[11px] text-ink2">문제은행에서 원문을 찾지 못한 {skipped}문제는 건너뛰었어요.</p>}
      {rs.length > 0 && <p className="mt-2 text-xs text-ink2">메모한 단서는 다음 수업 전에 한 번 읽어 보기 바랍니다.</p>}
      {rs.length > 0 && (
        <div className="mx-auto mt-3 flex max-w-md flex-wrap justify-center gap-1">
          {rs.map((r, i) => (
            <span key={r.problemId} title={stripCountTag(typeName(r.typeId))}
              className={`rounded px-1.5 py-0.5 text-[11px] font-bold ${r.correct ? 'bg-pine-soft text-pine-dark' : 'bg-red-100 text-clay'}`}>
              {i + 1}번 {r.correct ? '○' : '✕'}{r.sec ? ` · ${secLabel(r.sec)}` : ''}
            </span>
          ))}
        </div>
      )}
      <button type="button" onClick={onFinish}
        className="mt-5 w-full max-w-sm rounded-xl bg-pine py-3 text-sm font-black text-paper hover:bg-pine-dark">{finishLabel}</button>
    </div>
  )
}

/** «11월 27일 (금) 수업에서 틀린 문제 2개 · 헷갈렸던 문제 1개 · 맞혔던 문제 복습 3개» */
export function cardLine(plan: RetryPlan): string {
  const parts: string[] = []
  if (plan.counts.wrong) parts.push(`${plan.fromDay ? `${dayLabelKo(plan.fromDay)} ` : '지난 '}수업에서 틀린 문제 ${plan.counts.wrong}개`)
  if (plan.counts.confused) parts.push(`헷갈렸던 문제 ${plan.counts.confused}개`)
  if (plan.counts.spaced) parts.push(`맞혔던 문제 복습 ${plan.counts.spaced}개(하루·사흘·일주일 뒤)`)
  return parts.join(' · ') || '지난 수업 문제'
}

/**
 * 🔁 학습 홈 맨 위 카드 — 지난 승강제 날 틀린 문제가 남았으면 «다시 풀기»로 부른다.
 * 오늘 다 풀었으면 결과 한 줄만 남긴다. 선생님 학생앱 미리보기에서는 누르지 못한다(보기 전용).
 */
export function RetryCard({ studentId }: { studentId: string }) {
  const plan = useRetryPlan(studentId)
  const nav = useNavigate()
  const pv = usePreview()
  const todayItems = plan.today?.items ?? []
  if (!plan.due.length) {
    if (!todayItems.length) return null
    const ok = todayItems.filter((x) => x.correct).length
    return (
      <section className="flex flex-wrap items-center gap-2 rounded-2xl border border-pine/40 bg-pine-soft/30 px-5 py-3">
        <span className="text-sm font-black text-pine-dark">🔁 오늘 다시 풀기 끝</span>
        <span className="text-xs text-ink2">지난 시간 틀린 문제 {todayItems.length}개 중 {ok}개 맞았어요{todayItems.length > ok ? ` — 또 틀린 ${todayItems.length - ok}개는 다음 수업에 한 번 더 나와요` : ' 👏'}</span>
      </section>
    )
  }
  return (
    <section className="rounded-2xl border-2 border-amber/70 bg-amber-soft/40 p-5">
      <div className="mb-2 flex flex-wrap items-baseline gap-2">
        <h2 className="font-black">🔁 지난 시간 틀린 문제 다시 풀기</h2>
        <span className="rounded-full bg-white px-2.5 py-1 text-xs font-black text-amber">{plan.due.length}문제</span>
        {todayItems.length > 0 && <span className="text-xs text-ink2">오늘 {todayItems.length}문제 풀었어요</span>}
      </div>
      <p className="mb-3 text-sm text-ink2">
        {cardLine(plan)}. 오늘 승강제를 하기 전에 먼저 떠올려 보고 한 번 더 풀어요.
      </p>
      <button type="button" disabled={pv.on} title={pv.on ? PREVIEW_LOCK_TITLE : undefined}
        onClick={() => { if (!pv.on) nav('/student/mastery') }}
        className="inline-flex items-center gap-2 rounded-xl bg-amber px-4 py-2 text-sm font-black text-white disabled:opacity-50">
        {todayItems.length > 0 ? '이어서 풀기 →' : '다시 풀기 시작 →'}
      </button>
    </section>
  )
}
