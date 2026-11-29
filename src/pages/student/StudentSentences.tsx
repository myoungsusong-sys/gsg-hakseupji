import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { useStudentSelf, usePreview } from './common'
import { useStore, uid } from '../../lib/store'
import { dateKey, todayKey } from '../../lib/dates'
import {
  SENT_SETS, checkWrite, chunksOf, coreTok, firstLetterHint, keyIndexes, mergeSentResults, sentItemId, sentProgress,
  sentReviewQueue, sentSetsFor, sentSummary, sentWorkbookName, sentWorkbookOf, shuffleApart, tokenize,
  type SentItem, type SentPoint, type SentSet, type SentStage,
} from '../../lib/sentences'
import type { GradeResult } from '../../types'

// ── 🧠 영어 문장 외우기 (학생앱) ─────────────────────────────────────────────
//
// 명수쌤 2026-11-29 «영어 서술형대비 문장들 암기를 쉽게» · «게임처럼 해도 좋고»
//   한 문장 = 네 단계(👀 보고 듣기 → 🧩 빈칸 → 🔀 배열 → ✍️ 통째로 쓰기). 단계마다 별·XP·콤보.
//   휴대폰에서 쓰기 쉽게 — 빈칸·배열은 낱말 조각을 누르기만 한다(자판 없음). 쓰기만 자판.
//   틀린 쓰기는 다음 날 «🔁 복습»으로 다시 나온다. 규칙은 lib/sentences.ts 맨 위.

type Step = 'a' | 'b' | 'o' | 'w'
type Play = { list: SentItem[]; idx: number; review: boolean }

const STEP_LABEL: Record<Step, string> = { a: '👀 보고 듣기', b: '🧩 빈칸', o: '🔀 배열', w: '✍️ 쓰기' }
const qLabel = (it: SentItem) => { const m = /(\d+)번 · (\d+)번째/.exec(it.src); return m ? `${m[1]}번 ${m[2]}문장` : it.src }

function speak(text: string, rate = 0.9) {
  try {
    const ss = window.speechSynthesis
    if (!ss) return
    ss.cancel()
    const u = new SpeechSynthesisUtterance(text)
    u.lang = 'en-US'; u.rate = rate
    const v = ss.getVoices().find(x => /^en[-_]US/i.test(x.lang)) ?? ss.getVoices().find(x => /^en/i.test(x.lang))
    if (v) u.voice = v
    ss.speak(u)
  } catch { /* 소리를 못 내는 기기 — 무시 */ }
}
function shake(el: HTMLElement | null) {
  el?.animate?.([{ transform: 'translateX(0)' }, { transform: 'translateX(-7px)' }, { transform: 'translateX(7px)' }, { transform: 'translateX(-4px)' }, { transform: 'translateX(0)' }], { duration: 260 })
  try { navigator.vibrate?.(40) } catch { /* 무시 */ }
}
const Stars = ({ s, size = 'text-base' }: { s: boolean[]; size?: string }) => (
  <span className={`${size} tracking-tight`}>{s.map((x, i) => <span key={i} className={x ? 'text-amber' : 'text-line'}>★</span>)}</span>
)

export default function StudentSentences() {
  const me = useStudentSelf()
  const pv = usePreview()
  const { gradings, workbooks, addWorkbook, upsertGrading } = useStore()
  const today = todayKey()
  const assigned = useMemo(() => sentSetsFor(me), [me])
  const [setId, setSetId] = useState<string>(() => assigned[0]?.id ?? SENT_SETS[0]?.id ?? '')
  const set: SentSet | undefined = SENT_SETS.find(s => s.id === setId)
  const wb = set ? sentWorkbookOf(workbooks, me.id, set) : undefined
  const mine = useMemo(() => gradings.filter(g => g.studentId === me.id), [gradings, me.id])
  const prog = useMemo(() => (set ? sentProgress(set, mine, wb?.id) : {}), [set, mine, wb?.id])
  const sum = set ? sentSummary(set, prog, mine, wb?.id, today) : null
  const queue = useMemo(() => (set ? sentReviewQueue(set, prog, today) : []), [set, prog, today])
  const [point, setPoint] = useState<string>('')
  const [play, setPlay] = useState<Play | null>(null)
  const [sessionXp, setSessionXp] = useState(0)
  const [combo, setCombo] = useState(0)
  const [best, setBest] = useState(0)
  const [doneCount, setDoneCount] = useState(0)

  // 저장 — 하루 한 기록에 합친다. 같은 렌더 안에서 두 번 저장해도 교재·기록이 둘로 갈리지 않게 id 를 붙잡아 둔다.
  const wbIdRef = useRef<string | undefined>(undefined)
  const grIdRef = useRef<{ day: string; id: string } | null>(null)
  const resultsRef = useRef<GradeResult[] | null>(null)
  useEffect(() => { wbIdRef.current = wb?.id; grIdRef.current = null; resultsRef.current = null }, [setId])   // eslint-disable-line react-hooks/exhaustive-deps
  function save(results: GradeResult[]) {
    if (pv.on || !set) return
    const wbId = wb?.id ?? wbIdRef.current ?? addWorkbook({
      name: sentWorkbookName(set), publisher: set.book ?? '써밋온', grade: me.grade, studentId: me.id, subject: '영어' })
    wbIdRef.current = wbId
    const exist = gradings.find(g => g.studentId === me.id && g.workbookId === wbId && dateKey(g.date) === today)
    const gid = exist?.id ?? (grIdRef.current?.day === today ? grIdRef.current.id : uid('gr'))
    if (grIdRef.current?.id !== gid) resultsRef.current = null      // 날이 바뀌었거나 처음 — 손에 쥔 결과를 버린다
    grIdRef.current = { day: today, id: gid }
    // 방금 저장한 것이 아직 store 에 안 들어왔을 수 있다 → 손에 쥔 최신본을 먼저 쓴다
    const merged = mergeSentResults(resultsRef.current ?? exist?.results ?? [], results)
    resultsRef.current = merged
    void upsertGrading({ id: gid, studentId: me.id, source: '교재', workbookId: wbId, date: new Date().toISOString(), results: merged })
  }
  const hit = () => setCombo(c => { const n = c + 1; setBest(b => Math.max(b, n)); return n })
  const miss = () => setCombo(0)
  const gain = (n: number) => setSessionXp(x => x + n)

  if (!set || !sum) {
    return <div className="rounded-2xl border border-line bg-white p-8 text-center text-sm text-ink2">아직 외울 문장 묶음이 없어요.</div>
  }
  const filtered = point ? set.items.filter(it => it.points.includes(point)) : set.items
  const nextUnmastered = filtered.findIndex(it => !prog[it.id]?.stars.every(Boolean))
  const startLearn = (list: SentItem[], idx: number) => { setDoneCount(0); setPlay({ list, idx, review: false }) }

  if (play) {
    const item = play.list[play.idx]
    if (!item) {
      return (
        <div className="mx-auto grid max-w-xl gap-4">
          <div className="rounded-3xl border border-line bg-white p-8 text-center">
            <div className="text-5xl">🏆</div>
            <p className="mt-3 text-xl font-black text-pine-dark">{doneCount}문장 완주!</p>
            <p className="mt-1 text-sm text-ink2">이번 판 XP <b className="text-amber">+{sessionXp}</b> · 최고 콤보 🔥{best}</p>
            {play.review && <p className="mt-2 text-sm text-ink2">틀린 문장은 내일 복습에 다시 나와요.</p>}
            <button onClick={() => setPlay(null)} className="mt-5 w-full rounded-xl bg-pine py-3 text-base font-black text-paper">지도로 돌아가기</button>
          </div>
        </div>
      )
    }
    return (
      <SentencePlay key={`${item.id}-${play.idx}-${play.review}`} set={set} item={item} review={play.review}
        pos={`${play.idx + 1} / ${play.list.length}`} combo={combo} xp={sum.xp + (pv.on ? sessionXp : 0)} sessionXp={sessionXp}
        stars={prog[item.id]?.stars ?? [false, false, false]} preview={pv.on}
        onSave={save} onHit={hit} onMiss={miss} onGain={gain}
        onNext={() => { setDoneCount(n => n + 1); setPlay(p => (p ? { ...p, idx: p.idx + 1 } : p)) }}
        onExit={() => setPlay(null)} />
    )
  }

  const pct = Math.round(((sum.xp % 150) / 150) * 100)
  const pointsWithCount = set.points.map(p => ({ p, n: set.items.filter(it => it.points.includes(p.id)).length })).filter(x => x.n > 0)
  return (
    <div className="mx-auto grid max-w-3xl gap-4">
      {/* 머리 — 레벨·XP·별·복습 */}
      <section className="rounded-3xl border border-line bg-gradient-to-br from-pine-soft to-white p-5">
        <div className="flex flex-wrap items-baseline gap-2">
          <h1 className="text-lg font-black">🧠 영어 문장 외우기</h1>
          <span className="text-xs font-bold text-ink2">서술형 대비</span>
        </div>
        {SENT_SETS.length > 1
          ? (
            <select value={setId} onChange={e => { setSetId(e.target.value); setPoint('') }}
              className="mt-2 w-full rounded-lg border border-line bg-white px-2.5 py-2 text-sm font-bold">
              {assigned.map(s => <option key={s.id} value={s.id}>📌 {s.title}</option>)}
              {SENT_SETS.filter(s => !assigned.includes(s)).map(s => <option key={s.id} value={s.id}>{s.title} (자유 연습)</option>)}
            </select>)
          : <p className="mt-1 text-sm font-bold text-pine-dark">{set.title}</p>}
        {!assigned.includes(set) && <p className="mt-1 text-xs text-ink2">선생님이 내준 묶음은 아니에요 — 자유 연습으로 기록돼요.</p>}
        <div className="mt-4 flex items-center gap-3">
          <span className="rounded-xl bg-pine px-2.5 py-1 text-sm font-black text-paper">Lv.{sum.level}</span>
          <div className="h-3 grow overflow-hidden rounded-full bg-white ring-1 ring-line">
            <div className="h-full rounded-full bg-amber transition-all" style={{ width: `${pct}%` }} />
          </div>
          <span className="shrink-0 text-xs font-bold text-ink2">XP {sum.xp}</span>
        </div>
        <div className="mt-3 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl bg-white px-2 py-2 ring-1 ring-line"><div className="text-lg font-black text-pine-dark">{sum.mastered}<span className="text-xs text-ink2">/{sum.total}</span></div><div className="text-[11px] text-ink2">★★★ 정복</div></div>
          <div className="rounded-xl bg-white px-2 py-2 ring-1 ring-line"><div className="text-lg font-black text-ink">{sum.played}</div><div className="text-[11px] text-ink2">도전한 문장</div></div>
          <div className="rounded-xl bg-white px-2 py-2 ring-1 ring-line"><div className={`text-lg font-black ${sum.review ? 'text-amber' : 'text-ink'}`}>{sum.review}</div><div className="text-[11px] text-ink2">오늘 복습</div></div>
        </div>
        {pv.on && <p className="mt-3 rounded-lg bg-amber-soft px-3 py-2 text-xs font-bold text-amber">미리보기 — 눌러 볼 수는 있지만 기록은 남지 않아요.</p>}
        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          {queue.length > 0 && (
            <button onClick={() => { setDoneCount(0); setPlay({ list: queue, idx: 0, review: true }) }}
              className="rounded-xl bg-amber px-4 py-3 text-base font-black text-white">🔁 복습 {queue.length}문장 먼저 하기</button>
          )}
          {nextUnmastered >= 0
            ? <button onClick={() => startLearn(filtered, nextUnmastered)}
                className={`rounded-xl px-4 py-3 text-base font-black ${queue.length ? 'border border-pine bg-white text-pine' : 'bg-pine text-paper'}`}>
                ▶ {sum.played ? '이어서 도전' : '첫 문장부터 시작'} ({qLabel(filtered[nextUnmastered])})
              </button>
            : <button onClick={() => startLearn(filtered, 0)} className="rounded-xl border border-pine bg-white px-4 py-3 text-base font-black text-pine">
                🎉 {point ? '이 문법' : '모든 문장'} ★★★ — 처음부터 다시 돌기
              </button>}
        </div>
      </section>

      {/* 문법별로 모아 하기 */}
      <section className="rounded-2xl border border-line bg-white p-4">
        <div className="mb-2 text-sm font-black">📘 본문 문법별로 골라 하기</div>
        <div className="flex flex-wrap gap-1.5">
          <button onClick={() => setPoint('')}
            className={`rounded-full border px-3 py-1.5 text-xs font-bold ${!point ? 'border-pine bg-pine text-paper' : 'border-line bg-white text-ink2'}`}>전체 {set.items.length}</button>
          {pointsWithCount.map(({ p, n }) => (
            <button key={p.id} onClick={() => setPoint(p.id === point ? '' : p.id)}
              className={`rounded-full border px-3 py-1.5 text-xs font-bold ${point === p.id ? 'border-pine bg-pine text-paper' : 'border-line bg-white text-ink2'}`}>
              {p.lesson} {p.short} {n}
            </button>
          ))}
        </div>
        {point && (() => { const p = set.points.find(x => x.id === point); return p && (
          <div className="mt-3 rounded-xl bg-paper2/60 px-3 py-2 text-xs leading-relaxed">
            <b>{p.lesson} · {p.name}</b>
            {p.textEx.map(t => <div key={t} className="mt-1 text-ink2">📗 본문: {t}</div>)}
          </div>) })()}
      </section>

      {/* 스테이지 지도 */}
      <section className="grid gap-2 sm:grid-cols-2">
        {filtered.map((it, i) => {
          const p = prog[it.id]
          const due = queue.includes(it)
          return (
            <button key={it.id} onClick={() => startLearn(filtered, i)}
              className={`rounded-2xl border bg-white p-3 text-left transition hover:border-pine ${due ? 'border-amber' : p?.stars.every(Boolean) ? 'border-pine/40' : 'border-line'}`}>
              <div className="flex items-center gap-2">
                <span className="rounded-lg bg-paper2 px-2 py-0.5 text-xs font-black text-ink2">{qLabel(it)}</span>
                <Stars s={p?.stars ?? [false, false, false]} />
                {due && <span className="rounded-full bg-amber-soft px-2 py-0.5 text-[11px] font-black text-amber">복습</span>}
                {p?.lastWrite && <span className="ml-auto text-[11px] text-ink2">쓰기 {p.lastWrite.mark === 'o' ? '○' : p.lastWrite.mark === 'tri' ? '△' : '✕'}</span>}
              </div>
              <div className="mt-1.5 line-clamp-2 text-[13px] leading-snug text-ink">{it.en}</div>
              <div className="mt-1 flex flex-wrap gap-1">
                {it.points.map(pid => { const pt = set.points.find(x => x.id === pid); return pt &&
                  <span key={pid} className="rounded bg-pine-soft px-1.5 py-0.5 text-[10px] font-bold text-pine-dark">{pt.lesson} {pt.short}</span> })}
              </div>
            </button>
          )
        })}
      </section>
      <p className="text-center text-[11px] text-ink2">출처: {set.sources.join(' · ')}</p>
    </div>
  )
}

// ── 한 문장 놀이판 ───────────────────────────────────────────────────────────
function SentencePlay(props: {
  set: SentSet; item: SentItem; review: boolean; pos: string; combo: number; xp: number; sessionXp: number
  stars: [boolean, boolean, boolean]; preview: boolean
  onSave: (r: GradeResult[]) => void; onHit: () => void; onMiss: () => void; onGain: (n: number) => void
  onNext: () => void; onExit: () => void
}) {
  const { set, item, review } = props
  const steps: Step[] = review ? ['o', 'w'] : ['a', 'b', 'o', 'w']
  const [si, setSi] = useState(0)
  const [peek, setPeek] = useState(false)
  const [got, setGot] = useState<{ b?: boolean; o?: boolean; w?: 'o' | 'tri' | 'x' }>({})
  const [gained, setGained] = useState(0)
  const step: Step | 'end' = si < steps.length ? steps[si] : 'end'
  const topRef = useRef<HTMLDivElement>(null)
  useEffect(() => { topRef.current?.scrollIntoView?.({ block: 'start' }) }, [si])
  const finish = (stage: SentStage, r: GradeResult, xp: number) => {
    props.onSave([{ ...r, itemId: sentItemId(stage, item.id) }])
    props.onGain(xp); setGained(g => g + xp)
  }
  const advance = () => setSi(i => i + 1)
  const pts = item.points.map(id => set.points.find(p => p.id === id)).filter((p): p is NonNullable<typeof p> => !!p)

  return (
    <div ref={topRef} className="mx-auto grid max-w-xl scroll-mt-24 gap-3">
      {/* HUD */}
      <div className="flex items-center gap-2">
        <button onClick={props.onExit} className="rounded-lg border border-line bg-white px-3 py-1.5 text-sm font-bold text-ink2">✕ 그만</button>
        <span className="text-xs font-bold text-ink2">{review ? '🔁 복습' : '문장'} {props.pos}</span>
        <div className="grow" />
        {props.combo >= 2 && <span className="rounded-full bg-amber-soft px-2.5 py-1 text-xs font-black text-amber">🔥 {props.combo} 콤보</span>}
        <span className="rounded-full bg-pine-soft px-2.5 py-1 text-xs font-black text-pine-dark">XP +{props.sessionXp}</span>
      </div>
      <div className="flex gap-1">
        {steps.map((s, i) => (
          <div key={s} className={`h-2 grow rounded-full ${i < si ? 'bg-pine' : i === si ? 'bg-amber' : 'bg-line'}`} title={STEP_LABEL[s]} />
        ))}
      </div>

      <div className="rounded-3xl border border-line bg-white p-4 sm:p-5">
        <div className="mb-2 flex flex-wrap items-center gap-1.5">
          <span className="rounded-lg bg-paper2 px-2 py-0.5 text-xs font-black text-ink2">{qLabel(item)}</span>
          {step !== 'end' && <span className="text-xs font-black text-pine-dark">{STEP_LABEL[step]}</span>}
          <div className="grow" />
          {step !== 'a' && step !== 'end' && (
            <button onClick={() => setPeek(p => !p)} className="rounded-lg border border-line px-2 py-0.5 text-xs font-bold text-ink2">
              {peek ? '문장 숨기기' : '👀 문장 다시 보기'}
            </button>
          )}
        </div>
        {peek && step !== 'a' && step !== 'end' && (
          <div className="mb-3 rounded-xl bg-paper2/60 p-3 text-sm leading-relaxed"><Highlighted item={item} /></div>
        )}

        {step === 'a' && <StepLook item={item} pts={pts} onGo={advance} />}
        {step === 'b' && (
          <StepBlank item={item} onHit={props.onHit} onMiss={props.onMiss}
            onDone={(mistakes) => {
              const ok = mistakes === 0
              finish('b', { correct: ok, attempts: mistakes + 1, studentAnswer: ok ? '실수 없음' : `실수 ${mistakes}번` }, ok ? 10 : 5)
              setGot(g => ({ ...g, b: ok }))
            }} onNext={advance} />
        )}
        {step === 'o' && (
          <StepOrder item={item} onHit={props.onHit} onMiss={props.onMiss}
            onDone={(mistakes) => {
              const ok = mistakes === 0
              finish('o', { correct: ok, attempts: mistakes + 1, studentAnswer: ok ? '실수 없음' : `실수 ${mistakes}번` }, ok ? 10 : 5)
              setGot(g => ({ ...g, o: ok }))
            }} onNext={advance} />
        )}
        {step === 'w' && (
          <StepWrite item={item} onHit={props.onHit} onMiss={props.onMiss}
            onDone={(mark, typed, first) => {
              finish('w', {
                correct: mark !== 'x', careless: mark === 'tri' ? true : undefined, attempts: first === typed && mark === 'o' ? 1 : 2,
                studentAnswer: typed, retryAnswer: first !== typed ? first : undefined,
              }, mark === 'o' ? 30 : mark === 'tri' ? 15 : 0)
              setGot(g => ({ ...g, w: mark }))
            }} onNext={advance} />
        )}
        {step === 'end' && (
          <div className="py-2 text-center">
            <div className="text-4xl">{got.w === 'o' ? '🌟' : got.w === 'tri' ? '👍' : '💪'}</div>
            <p className="mt-2 text-lg font-black text-pine-dark">
              {got.w === 'o' ? '완벽하게 외웠어요!' : got.w === 'tri' ? '거의 다 왔어요!' : '내일 복습에서 다시 만나요!'}
            </p>
            <div className="mt-2"><Stars size="text-3xl" s={[props.stars[0] || !!got.b, props.stars[1] || !!got.o, props.stars[2] || got.w === 'o']} /></div>
            <p className="mt-1 text-sm text-ink2">이 문장 XP <b className="text-amber">+{gained}</b>{props.preview ? ' (미리보기 — 저장 안 됨)' : ''}</p>
            <div className="mt-3 rounded-xl bg-paper2/60 p-3 text-left text-sm leading-relaxed">
              <Highlighted item={item} />
              <div className="mt-1 text-xs text-ink2">{item.ko}</div>
            </div>
            <button onClick={props.onNext} className="mt-4 w-full rounded-xl bg-pine py-3 text-base font-black text-paper">다음 문장 ▶</button>
          </div>
        )}
      </div>
    </div>
  )
}

/** 문법 자리를 형광으로 */
function Highlighted({ item }: { item: SentItem }) {
  const toks = tokenize(item.en)
  const keys = keyIndexes(item)
  return (
    <span className="text-[15px] leading-7">
      {toks.map((x, i) => (
        <span key={i}>
          <span className={keys.has(i) ? 'rounded bg-amber-soft px-0.5 font-black text-ink' : ''}>{x.t}</span>
          {x.sp ? ' ' : ''}
        </span>
      ))}
    </span>
  )
}

function StepLook({ item, pts, onGo }: { item: SentItem; pts: SentPoint[]; onGo: () => void }) {
  return (
    <div className="grid gap-3">
      <div className="rounded-2xl bg-paper2/50 p-3"><Highlighted item={item} /></div>
      <div className="flex gap-2">
        <button onClick={() => speak(item.en)} className="grow rounded-xl border border-line bg-white py-2.5 text-sm font-black">🔊 듣기</button>
        <button onClick={() => speak(item.en, 0.6)} className="grow rounded-xl border border-line bg-white py-2.5 text-sm font-black">🐢 천천히</button>
      </div>
      <p className="text-sm leading-relaxed text-ink">{item.ko}</p>
      <div className="rounded-xl border border-pine/30 bg-pine-soft/50 p-3 text-[13px] leading-relaxed">
        <div className="font-black text-pine-dark">💡 {item.note}</div>
        {pts.map(p => (
          <div key={p.id} className="mt-1.5 text-xs text-ink2">
            <b>{p.lesson} · {p.name}</b>
            <div>📗 본문: {p.textEx[0]}</div>
          </div>
        ))}
      </div>
      <button onClick={onGo} className="rounded-xl bg-pine py-3 text-base font-black text-paper">외웠어요 — 빈칸 도전 ▶</button>
    </div>
  )
}

function StepBlank({ item, onDone, onNext, onHit, onMiss }: { item: SentItem; onDone: (mistakes: number) => void; onNext: () => void; onHit: () => void; onMiss: () => void }) {
  const toks = useMemo(() => tokenize(item.en), [item.en])
  const keys = useMemo(() => [...keyIndexes(item)].sort((a, b) => a - b), [item])
  const chips = useMemo(() => shuffleApart([
    ...keys.map(i => ({ id: `k${i}`, t: coreTok(toks[i].t) })),
    ...(item.traps ?? []).map((t, j) => ({ id: `t${j}`, t })),
  ], c => c.id), [item, keys, toks])
  const [filled, setFilled] = useState(0)
  const [used, setUsed] = useState<Set<string>>(new Set())
  const [mistakes, setMistakes] = useState(0)
  const [done, setDone] = useState(false)
  const refs = useRef<Record<string, HTMLButtonElement | null>>({})
  const tap = (c: { id: string; t: string }) => {
    if (done || used.has(c.id)) return
    const want = coreTok(toks[keys[filled]].t)
    if (c.t.toLowerCase() === want.toLowerCase()) {
      // 같은 낱말 조각이 둘이면 어느 쪽을 눌러도 된다
      setUsed(u => new Set(u).add(c.id)); onHit()
      const n = filled + 1
      setFilled(n)
      if (n >= keys.length) { setDone(true); onDone(mistakes) }
    } else { setMistakes(m => m + 1); onMiss(); shake(refs.current[c.id]) }
  }
  return (
    <div className="grid gap-3">
      <p className="text-xs text-ink2">{item.ko}</p>
      <div className="rounded-2xl bg-paper2/50 p-3 text-[15px] leading-8">
        {toks.map((x, i) => {
          const k = keys.indexOf(i)
          if (k < 0) return <span key={i}>{x.t}{x.sp ? ' ' : ''}</span>
          const core = coreTok(x.t)
          const pre = x.t.slice(0, x.t.indexOf(core))
          const post = x.t.slice(x.t.indexOf(core) + core.length)
          return (
            <span key={i}>
              {pre}
              {k < filled
                ? <span className="rounded bg-pine-soft px-1 font-black text-pine-dark">{core}</span>
                : <span className={`inline-block min-w-[3.2em] rounded border-b-2 px-1 text-center ${k === filled ? 'border-amber bg-amber-soft/60' : 'border-ink2/40'}`}>&nbsp;</span>}
              {post}{x.sp ? ' ' : ''}
            </span>
          )
        })}
      </div>
      {!done && (
        <div className="flex flex-wrap gap-2">
          {chips.map(c => (
            <button key={c.id} ref={el => { refs.current[c.id] = el }} onClick={() => tap(c)} disabled={used.has(c.id)}
              className={`min-h-[44px] rounded-xl border px-3.5 text-base font-bold ${used.has(c.id) ? 'border-line bg-paper2 text-line' : 'border-ink/20 bg-white text-ink shadow-sm active:scale-95'}`}>
              {c.t}
            </button>
          ))}
        </div>
      )}
      {done && (
        <div className="rounded-xl bg-pine-soft px-3 py-3 text-center">
          <b className="text-pine-dark">{mistakes === 0 ? '✨ 실수 없이 완벽! ★' : `채웠어요! (실수 ${mistakes}번)`}</b>
          <button onClick={onNext} className="mt-2 block w-full rounded-xl bg-pine py-3 text-base font-black text-paper">배열 도전 ▶</button>
        </div>
      )}
    </div>
  )
}

function StepOrder({ item, onDone, onNext, onHit, onMiss }: { item: SentItem; onDone: (mistakes: number) => void; onNext: () => void; onHit: () => void; onMiss: () => void }) {
  const answer = useMemo(() => chunksOf(item.en), [item.en])
  const pool = useMemo(() => shuffleApart(answer.map((t, i) => ({ id: `c${i}`, t })), c => c.t), [answer])
  const [placed, setPlaced] = useState<string[]>([])
  const [used, setUsed] = useState<Set<string>>(new Set())
  const [mistakes, setMistakes] = useState(0)
  const [done, setDone] = useState(false)
  const refs = useRef<Record<string, HTMLButtonElement | null>>({})
  const tap = (c: { id: string; t: string }) => {
    if (done || used.has(c.id)) return
    if (c.t === answer[placed.length]) {
      setUsed(u => new Set(u).add(c.id)); onHit()
      const next = [...placed, c.t]
      setPlaced(next)
      if (next.length === answer.length) { setDone(true); onDone(mistakes) }
    } else { setMistakes(m => m + 1); onMiss(); shake(refs.current[c.id]) }
  }
  return (
    <div className="grid gap-3">
      <p className="rounded-xl bg-paper2/60 px-3 py-2 text-sm font-bold leading-relaxed">{item.ko}</p>
      <div className="min-h-[88px] rounded-2xl border-2 border-dashed border-line bg-white p-2.5 text-[15px] leading-8">
        {placed.length === 0
          ? <span className="text-sm text-ink2">덩어리를 순서대로 누르세요 ({answer.length}덩어리)</span>
          : placed.map((t, i) => <Fragment key={i}><span className="rounded bg-pine-soft px-1 font-semibold text-pine-dark">{t}</span>{' '}</Fragment>)}
      </div>
      {!done && (
        <div className="flex flex-wrap gap-2">
          {pool.map(c => (
            <button key={c.id} ref={el => { refs.current[c.id] = el }} onClick={() => tap(c)} disabled={used.has(c.id)}
              className={`min-h-[44px] rounded-xl border px-3 py-1.5 text-left text-[15px] font-semibold ${used.has(c.id) ? 'hidden' : 'border-ink/20 bg-white text-ink shadow-sm active:scale-95'}`}>
              {c.t}
            </button>
          ))}
        </div>
      )}
      {done && (
        <div className="rounded-xl bg-pine-soft px-3 py-3 text-center">
          <b className="text-pine-dark">{mistakes === 0 ? '✨ 한 번에 배열 성공! ★' : `완성! (실수 ${mistakes}번)`}</b>
          <button onClick={onNext} className="mt-2 block w-full rounded-xl bg-pine py-3 text-base font-black text-paper">보스 단계: 통째로 쓰기 ▶</button>
        </div>
      )}
    </div>
  )
}

function StepWrite({ item, onDone, onNext, onHit, onMiss }: {
  item: SentItem; onDone: (mark: 'o' | 'tri' | 'x', typed: string, first: string) => void; onNext: () => void; onHit: () => void; onMiss: () => void
}) {
  const [typed, setTyped] = useState('')
  const [first, setFirst] = useState<string | null>(null)
  const [hint, setHint] = useState(false)
  const [res, setRes] = useState<ReturnType<typeof checkWrite> | null>(null)
  const [final, setFinal] = useState<'o' | 'tri' | 'x' | null>(null)
  const boxRef = useRef<HTMLTextAreaElement>(null)
  const toks = useMemo(() => tokenize(item.en), [item.en])
  const words = useMemo(() => toks.filter(x => /[A-Za-z0-9]/.test(x.t)), [toks])
  const grade = () => {
    const r = checkWrite(item.en, typed)
    setRes(r)
    if (first === null) {
      setFirst(typed)
      if (r.ok) { const m = hint ? 'tri' : 'o'; setFinal(m); onHit(); onDone(m, typed, typed) }
      else { onMiss(); shake(boxRef.current) }
    } else {
      const m = r.ok ? 'tri' : 'x'
      setFinal(m); if (r.ok) onHit(); else onMiss()
      onDone(m, typed, first)
    }
  }
  return (
    <div className="grid gap-3">
      <p className="rounded-xl bg-paper2/60 px-3 py-2 text-sm font-bold leading-relaxed">{item.ko}</p>
      {hint && !final && <p className="break-words font-mono text-[13px] leading-6 text-ink2">{firstLetterHint(item.en)}</p>}
      {!final && (
        <>
          <textarea ref={boxRef} value={typed} onChange={e => setTyped(e.target.value)} rows={4}
            autoCapitalize="off" autoCorrect="off" spellCheck={false} autoComplete="off"
            placeholder="영어 문장을 통째로 쓰세요 (대문자·마침표는 안 봐요)"
            className="w-full rounded-xl border border-line p-3 text-base leading-relaxed outline-none focus:border-pine" />
          {res && !res.ok && first !== null && (
            <div className="rounded-xl border border-clay/40 bg-red-50 p-3 text-sm leading-7">
              <b className="text-clay">아깝다! 틀린 자리만 빈칸으로 보여 줄게요 — 한 번 더!</b>
              <div className="mt-1">
                {words.map((w, i) => (
                  <Fragment key={i}>
                    {res.marks[i]
                      ? <span className="text-pine-dark">{w.t}</span>
                      : <span className="inline-block min-w-[2.5em] border-b-2 border-clay text-center text-clay">?</span>}{' '}
                  </Fragment>))}
              </div>
              {res.extra.length > 0 && (
                <div className="mt-1 text-xs font-bold text-clay">✂️ 원문에 없는 낱말(잘못 쓰거나 더 쓴 것): {res.extra.map(x => `«${x}»`).join(' ')}</div>
              )}
              <div className="mt-1 text-xs text-ink2">맞힌 낱말 {res.marks.filter(Boolean).length} / {res.expectWords}</div>
            </div>
          )}
          <div className="flex gap-2">
            {!hint && first === null && (
              <button onClick={() => setHint(true)} className="rounded-xl border border-line bg-white px-3 py-3 text-sm font-bold text-ink2">💡 첫 글자 힌트</button>
            )}
            <button onClick={grade} disabled={!typed.trim()}
              className="grow rounded-xl bg-pine py-3 text-base font-black text-paper disabled:opacity-40">
              {first === null ? '채점하기' : '다시 채점하기'}
            </button>
          </div>
        </>
      )}
      {final && res && (
        <div className={`rounded-xl px-3 py-3 ${final === 'x' ? 'bg-red-50' : 'bg-pine-soft'}`}>
          <b className={final === 'x' ? 'text-clay' : 'text-pine-dark'}>
            {final === 'o' ? '🌟 보스 격파! 한 번에 정답 ★' : final === 'tri' ? (hint && first === typed ? '👍 힌트 보고 정답!' : '👍 두 번째에 정답!') : '정답을 보고 한 번 더 읽어 봐요'}
          </b>
          <div className="mt-2 text-sm leading-7">
            {words.map((w, i) => <Fragment key={i}><span className={res.marks[i] ? '' : 'rounded bg-red-100 font-black text-clay'}>{w.t}</span>{' '}</Fragment>)}
          </div>
          {final === 'x' && <div className="mt-1 text-xs text-ink2">내 답: {typed}</div>}
          {final === 'x' && res.extra.length > 0 && <div className="mt-0.5 text-xs font-bold text-clay">✂️ 원문에 없는 낱말: {res.extra.map(x => `«${x}»`).join(' ')}</div>}
          <div className="mt-2 flex gap-2">
            <button onClick={() => speak(item.en)} className="rounded-xl border border-line bg-white px-3 py-3 text-sm font-black">🔊</button>
            <button onClick={onNext} className="grow rounded-xl bg-pine py-3 text-base font-black text-paper">결과 보기 ▶</button>
          </div>
        </div>
      )}
    </div>
  )
}
