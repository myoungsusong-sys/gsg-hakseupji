import { useEffect, useMemo, useRef, useState } from 'react'
import type { Problem } from '../types'
import { DIFF_LABEL } from '../types'
import { useStore } from '../lib/store'
import { dateKey } from '../lib/dates'
import { FLOOR_NAME, type Floor } from '../lib/mastery'
import { retryPlan, dayLabelKo, type RetryDueItem, type RetryItem, type RetryPlan } from '../lib/masteryRetry'
import { courseIdOfType, subjectOfType, typeName, stripCountTag } from '../data/curriculum'
import { problemCoursesOf } from '../data/problemCourses'
import ProblemContent from './ProblemContent'
import MathText from './MathText'
import InkCanvas, { PEN_SIZES, PEN_COLORS, type Stroke } from './student/InkCanvas'
import { autoCorrect, choiceAnswerCount, choiceSlots, isChoiceQ, isImgAnswer, isSelfGraded, toggleChoice } from './student/AnswerInput'
import { answerParts, joinAnswerParts, joinPlainParts, plainAnswerParts } from '../lib/answers'
import MathAnswerField, { levelFromCourse } from './student/MathAnswerField'
import { answerUnit } from '../lib/mathAnswer'
import Celebrate from './student/Celebrate'
import { useNavigate } from 'react-router-dom'
import { usePreview, PREVIEW_LOCK_TITLE } from '../pages/student/common'
import SolutionText from './SolutionText'
import { HOEDOK_PASS, canSkip, problemNo, type HoedokRow } from '../lib/hoedok'
import { LastNote } from './student/StudyAid'

/** 📒 «틀린 것만 다시 풀기»로 쓸 때(2026-12-01) — 결과를 다시 풀기 기록(masteryRetries)이 아니라 회독 칸에만 적는다 */
export interface HoedokMode {
  /** 그 문항의 지금 회독(맞힘/푼 횟수) */
  rowOf: (problemId: string) => HoedokRow | undefined
  onRecord: (item: RetryDueItem, correct: boolean) => void
}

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

export default function RetryRunner({ studentId, items, fromDay, onFinish, finishLabel = '오늘 승강제 시작하기 →', hoedok }: {
  studentId: string
  /** 시작할 때의 목록(스냅샷) — 푸는 도중 저장으로 계획이 바뀌어도 화면이 흔들리지 않게 */
  items: RetryDueItem[]
  fromDay: string
  onFinish: () => void
  finishLabel?: string
  hoedok?: HoedokMode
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
      onFinish={onFinish} finishLabel={finishLabel} hoedok={!!hoedok} />
  }

  return (
    <div className="rounded-2xl border-2 border-amber/60 bg-white p-5">
      <div className="mb-2 flex flex-wrap items-baseline gap-2">
        <h2 className="text-base font-black">{hoedok ? '🔁 틀린 것만 다시 풀기' : '🔁 지난 시간 틀린 문제 다시 풀기'}</h2>
        <span className="text-xs text-ink2">{hoedok ? '마지막에 틀린 문제만 모았어요' : fromDay ? `${dayLabelKo(fromDay)} 수업에서 틀린 문제예요` : '지난 수업에서 틀린 문제예요'}</span>
        <span className="ml-auto rounded-full bg-amber-soft px-2.5 py-1 text-xs font-black tabular-nums text-amber">
          {Math.min(done + 1, queue.length)} / {queue.length}
        </span>
      </div>
      <p className="mb-3 text-xs text-ink2">{hoedok
        ? `문항번호로 기록이 이어져요. 같은 문제를 ${HOEDOK_PASS}번 맞히면 넘어가도 됩니다. 승강제 단계는 바뀌지 않아요.`
        : '오늘 승강제를 하기 전에, 지난번에 틀린 문제를 한 번 더 풀어서 이해했는지 확인해요.'}</p>
      <div className="mb-4 h-1.5 rounded-full bg-line">
        <div className="h-1.5 rounded-full bg-amber transition-all" style={{ width: `${Math.round((done / Math.max(1, queue.length)) * 100)}%` }} />
      </div>
      {!p ? (
        <div className="py-10 text-center text-sm text-ink2">문제를 불러오는 중…</div>
      ) : (
        <SolveOne key={p.id} p={p} item={item} course={courseIdOfType(item.typeId) || undefined} grade={grade}
          hoedok={hoedok ? { row: hoedok.rowOf(item.problemId), studentId } : undefined}
          onJudged={(r) => {
            const rec: RetryItem = { problemId: item.problemId, typeId: item.typeId, floor: item.floor, wrongAt: item.wrongAt, at: new Date().toISOString(), ...r }
            setResults((m) => ({ ...m, [item.problemId]: rec }))
            setShownId(item.problemId)
            // 📒 «틀린 것만 다시 풀기»는 회독 칸에만 — 다음 수업 다시 풀기 기록(3번 틀리면 선생님 설명 등)을 움직이지 않는다
            if (hoedok) hoedok.onRecord(item, r.correct)
            else saveRetryResult(studentId, day, fromDay, rec)
          }}
          onNext={() => setShownId(null)} />
      )}
    </div>
  )
}

/** 문제 하나 — 답 입력 → 자동 채점(승강제와 같은 채점) → 맞음/또 틀림 → 다음 */
function SolveOne({ p, item, course, grade, onJudged, onNext, hoedok }: {
  p: Problem; item: RetryDueItem; course?: string; grade?: string
  hoedok?: { row?: HoedokRow; studentId?: string }
  onJudged: (r: { correct: boolean; answer?: string; unknown?: boolean }) => void
  onNext: () => void
}) {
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
    onJudged({ correct: ok, answer })
  }
  function giveUp() {
    if (judged !== null) return
    setUnknown(true); setJudged(false); setRevealed(true)
    onJudged({ correct: false, unknown: true })
  }

  return (
    <div ref={top}>
      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
        <span className="rounded bg-paper2 px-2 py-0.5 font-bold">{stripCountTag(typeName(item.typeId))}</span>
        <span className="rounded bg-pine-soft px-2 py-0.5 font-bold text-pine-dark">승강제 {FLOOR_NAME[(Math.min(4, Math.max(0, item.floor)) as Floor)]} 단계</span>
        <span className="rounded bg-paper2 px-2 py-0.5">{DIFF_LABEL[p.diff]}</span>
        {item.misses > 0 && <span className="rounded bg-amber-soft px-2 py-0.5 font-bold text-amber">다시 풀기 {item.misses + 1}번째</span>}
        {hoedok && (
          <span className="rounded bg-paper2 px-2 py-0.5 tabular-nums text-ink2" data-hoedok-chip>
            문항번호 {problemNo(p.id)} · 회독 {hoedok.row?.ok ?? 0}/{hoedok.row?.n ?? 0}
          </span>
        )}
      </div>

      {/* 📝 «틀린 것만 다시 풀기» — 지난번에 쓴 «다음에 볼 점» 한 줄만(정답·해설은 답을 낸 뒤) (2026-12-06) */}
      {hoedok?.studentId && <LastNote studentId={hoedok.studentId} problemId={p.id} />}
      <div className="rounded-xl border border-line p-4">
        <div className="mb-2 flex items-center gap-1.5">
          <span className="text-[11px] text-ink2">{tool === 'none' ? '✏️ 펜을 누르면 문제 위에 풀이를 쓸 수 있어요' : tool === 'pen' ? '✏️ 쓰는 중' : '◻ 지우는 중'}</span>
          <div className="grow" />
          <button type="button" onClick={() => setInk((s) => s.slice(0, -1))} disabled={!ink.length} title="되돌리기"
            className="flex h-11 w-11 min-w-[44px] shrink-0 items-center justify-center rounded-lg border border-line bg-white text-sm disabled:opacity-30">↶</button>
          <button type="button" onClick={() => setTool((t) => (t === 'pen' ? 'none' : 'pen'))} title="펜"
            className={`flex h-11 w-11 min-w-[44px] shrink-0 items-center justify-center rounded-lg border text-sm ${tool === 'pen' ? 'border-pine bg-pine text-paper' : 'border-line bg-white'}`}>✏️</button>
          <button type="button" onClick={() => setTool((t) => (t === 'eraser' ? 'none' : 'eraser'))} title="지우개"
            className={`flex h-11 w-11 min-w-[44px] shrink-0 items-center justify-center rounded-lg border text-sm ${tool === 'eraser' ? 'border-pine bg-pine text-paper' : 'border-line bg-white'}`}>◻</button>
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
              <button key={i} type="button" disabled={judged !== null}
                onClick={() => { if (multi) setSel((v) => toggleChoice(v, '①②③④⑤⑥⑦⑧⑨⑩'[i])); else { setPicked(i); judge('①②③④⑤⑥⑦⑧⑨⑩'[i]) } }}
                className={`min-h-[44px] min-w-[44px] rounded-lg border px-3 py-1.5 text-sm ${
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
              className="ml-auto min-h-[44px] rounded-lg bg-pine px-5 py-2 text-sm font-bold text-paper disabled:opacity-40">제출</button>
          </div>
        )}
      </div>

      {judged === null && !isChoice && !isSelfGraded(p) && nParts > 0 && (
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
          <button type="submit" disabled={!joinedParts} className="min-h-[44px] rounded-lg bg-pine px-5 py-2.5 text-sm font-bold text-paper disabled:opacity-40">제출</button>
        </form>
      )}
      {judged === null && !isChoice && !isSelfGraded(p) && nParts === 0 && (
        <form className="mt-3" onSubmit={(e) => { e.preventDefault(); if (input.trim()) judge(input) }}>
          <div className="flex flex-wrap items-start gap-2">
            <MathAnswerField value={input} onChange={setInput} level={kp} width="w-44" defaultOpen hideUnits={!!unit}
              placeholder={unit ? '숫자만' : '답 입력'} onSubmit={() => { if (input.trim()) judge(input) }} />
            {unit && <span className="mt-2 text-sm font-bold text-ink">{unit.label}</span>}
            <button type="submit" disabled={!input.trim()} className="mt-0.5 min-h-[44px] rounded-lg bg-pine px-5 py-2.5 text-sm font-bold text-paper disabled:opacity-40">제출</button>
          </div>
        </form>
      )}
      {judged === null && !isChoice && isSelfGraded(p) && (
        !revealed ? (
          <button type="button" onClick={() => setRevealed(true)}
            className="mt-3 min-h-[44px] w-full rounded-lg border border-pine py-2.5 text-sm font-bold text-pine hover:bg-pine-soft">풀었습니다 — 정답 보기</button>
        ) : (
          <div className="mt-3 rounded-xl border border-line bg-paper2/40 p-3">
            <p className="text-xs text-ink2">이 문항은 자동 채점이 안 됩니다. 정답과 대조해 직접 표시해 주세요.</p>
            <AnswerAndSolution p={p} />
            <div className="mt-3 flex gap-2">
              <button type="button" onClick={() => judge('○')} className="min-h-[44px] flex-1 rounded-lg bg-pine py-2.5 text-sm font-bold text-paper">맞았어요</button>
              <button type="button" onClick={() => judge('✕')} className="min-h-[44px] flex-1 rounded-lg border border-amber py-2.5 text-sm font-bold text-amber">틀렸어요</button>
            </div>
          </div>
        )
      )}
      {judged === null && (
        <button type="button" onClick={giveUp} className="mt-3 min-h-[44px] text-xs text-ink2 underline hover:text-ink">
          모르겠어요 — 정답과 해설 보기
        </button>
      )}

      {judged === true && (
        <div className="mt-3 rounded-xl border border-pine/50 bg-pine-soft/50 p-3">
          <p className="text-sm font-black text-pine-dark">○ 맞았어요! 이번엔 제대로 이해했어요 👏</p>
          {hoedok && (canSkip(hoedok.row)
            ? <p className="mt-1 text-sm font-bold text-pine-dark" data-hoedok-pass>✅ {HOEDOK_PASS}번 맞혔어요 — 이 문제는 넘어가도 됩니다.</p>
            : <p className="mt-1 text-xs text-ink2">회독 {hoedok.row?.ok ?? 0}/{hoedok.row?.n ?? 0} — {HOEDOK_PASS}번 맞히면 넘어가도 됩니다.</p>)}
          <button type="button" onClick={onNext} className="mt-3 min-h-[44px] w-full rounded-lg bg-pine py-2.5 text-sm font-bold text-paper">다음 문제 →</button>
        </div>
      )}
      {judged === false && (
        <div className="mt-3 rounded-xl border border-clay/40 bg-red-50/60 p-3">
          <p className="text-sm font-bold text-clay">{unknown ? '괜찮아요 — 정답과 해설을 천천히 읽어 봐요' : '✕ 또 틀렸어요 — 정답과 해설을 꼭 읽어 봐요'}</p>
          <AnswerAndSolution p={p} />
          {hoedok
            ? <p className="mt-2 text-xs text-ink2">이 문제는 <b>«틀린 것만 다시 풀기»에 그대로 남아</b> 있어요(회독 {hoedok.row?.ok ?? 0}/{hoedok.row?.n ?? 0}). 모르는 곳은 선생님께 물어보세요.</p>
            : <p className="mt-2 text-xs text-ink2">이 문제는 <b>다음 수업에 한 번 더</b> 나와요. 모르는 곳은 선생님께 물어보세요.</p>}
          <button type="button" onClick={onNext} className="mt-3 min-h-[44px] w-full rounded-lg bg-clay py-2.5 text-sm font-bold text-white">해설을 봤어요 — 다음 문제 →</button>
        </div>
      )}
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
        : <SolutionText typeId={p.typeId} solution={p.solution} />)}
    </>
  )
}

function Summary({ items, results, fromDay, skipped, onFinish, finishLabel, hoedok = false }: {
  items: RetryDueItem[]; results: Record<string, RetryItem>; fromDay: string; skipped: number
  onFinish: () => void; finishLabel: string; hoedok?: boolean
}) {
  const rs = items.map((x) => results[x.problemId]).filter(Boolean) as RetryItem[]
  const ok = rs.filter((r) => r.correct).length
  const all = rs.length > 0 && ok === rs.length
  return (
    <div className="rounded-2xl border-2 border-pine bg-white p-6 text-center">
      {all && <Celebrate />}
      <div className="text-4xl">{all ? '🏆' : '📝'}</div>
      <p className="mt-2 text-lg font-black text-pine-dark">
        {rs.length ? `다시 풀기 끝! ${rs.length}문제 중 ${ok}문제 맞았어요` : '다시 풀 문제가 없어요'}
      </p>
      {fromDay && !hoedok && <p className="mt-1 text-xs text-ink2">{dayLabelKo(fromDay)} 수업에서 틀린 문제</p>}
      {rs.length > ok && (hoedok
        ? <p className="mt-2 text-sm text-ink2">또 틀린 <b className="text-clay">{rs.length - ok}문제</b>는 «틀린 것만 다시 풀기»에 남아 있어요. 해설을 읽고 한 번 더 풀어 보시기 바랍니다.</p>
        : <p className="mt-2 text-sm text-ink2">또 틀린 <b className="text-clay">{rs.length - ok}문제</b>는 다음 수업에 한 번 더 나와요. 선생님도 결과를 보고 계세요.</p>
      )}
      {skipped > 0 && <p className="mt-1 text-[11px] text-ink2">문제은행에서 원문을 찾지 못한 {skipped}문제는 건너뛰었어요.</p>}
      {rs.length > 0 && (
        <div className="mx-auto mt-3 flex max-w-md flex-wrap justify-center gap-1">
          {rs.map((r, i) => (
            <span key={r.problemId} title={stripCountTag(typeName(r.typeId))}
              className={`rounded px-1.5 py-0.5 text-[11px] font-bold ${r.correct ? 'bg-pine-soft text-pine-dark' : 'bg-red-100 text-clay'}`}>
              {hoedok ? problemNo(r.problemId) : `${i + 1}번`} {r.correct ? '○' : '✕'}
            </span>
          ))}
        </div>
      )}
      <button type="button" onClick={onFinish}
        className="mt-5 w-full max-w-sm rounded-xl bg-pine py-3 text-sm font-black text-paper hover:bg-pine-dark">{finishLabel}</button>
    </div>
  )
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
        {plan.fromDay ? `${dayLabelKo(plan.fromDay)} ` : '지난 '}수업에서 틀린 문제예요. 오늘 승강제를 하기 전에 한 번 더 풀어서 이해했는지 확인해요.
      </p>
      <button type="button" disabled={pv.on} title={pv.on ? PREVIEW_LOCK_TITLE : undefined}
        onClick={() => { if (!pv.on) nav('/student/mastery') }}
        className="inline-flex items-center gap-2 rounded-xl bg-amber px-4 py-2 text-sm font-black text-white disabled:opacity-50">
        {todayItems.length > 0 ? '이어서 풀기 →' : '다시 풀기 시작 →'}
      </button>
    </section>
  )
}
