import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { useStudentSelf, usePreview } from './common'
import { useStore, uid } from '../../lib/store'
import { dateKey, todayKey } from '../../lib/dates'
import {
  CONQUER_RATE, checkWrite, chunksOf, coreTok, finalStatus, firstLetterHint, keyIndexes, mergeSentResults, sentItemId,
  sentProgress, sentReviewQueue, sentSummary, sentWorkbookName, sentWorkbookOf, shuffleApart, stageInfos, tokenize,
  type SentItem, type SentPoint, type SentSet, type SentStage, type StageInfo,
} from '../../lib/sentences'
import { setRefsFor, useCatBooks, useSentSet, type SetRef } from '../../lib/sentCatalog'
import Fireworks from '../../components/student/Fireworks'
import type { GradeResult } from '../../types'

// ── 🧠 영어 문장 외우기 (학생앱) ─────────────────────────────────────────────
//
// 명수쌤 2026-11-29 «영어 서술형대비 문장들 암기를 쉽게» · «게임처럼» · «태블릿화면으로» ·
//                    «단계별로해주고 최종 암기 확인까지 해서 정복 폭죽터트려줘»
//   묶음 → 스테이지(5문장씩, 앞을 깨야 다음이 열림) → 한 문장 4단계(👀 보고 듣기 → 🧩 빈칸 → 🔀 배열 → ✍️ 쓰기)
//   → 모든 스테이지를 깨면 🏁 최종 암기 확인(우리말만 보고 전 문장, 힌트 없이 한 번에) → 90% 이상이면 정복 🎆.
//   빈칸·배열은 누르기만(자판 없음), 쓰기만 자판. 틀린 쓰기는 다음 날 🔁 복습. 규칙은 lib/sentences.ts.
//   태블릿(md 768px~)에서는 글자·조각·단추를 키운다 — 학생 대부분이 태블릿으로 한다.

type Step = 'a' | 'b' | 'o' | 'w'
type Play = { list: SentItem[]; idx: number; review: boolean; label: string }

const STEP_LABEL: Record<Step, string> = { a: '👀 보고 듣기', b: '🧩 빈칸', o: '🔀 배열', w: '✍️ 쓰기' }
const qLabel = (it: SentItem) => {
  const m = /(\d+)번 · (\d+)번째/.exec(it.src)
  if (m) return `${m[1]}번 ${m[2]}문장`
  const t = /^(\S+과) (?:본문 )?(.*?)(\d+)번째 문장/.exec(it.src)
  return t ? `${t[1]} ${t[2]}${t[3]}` : it.src
}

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
const Stars = ({ s, size = 'text-base md:text-lg' }: { s: boolean[]; size?: string }) => (
  <span className={`${size} tracking-tight`}>{s.map((x, i) => <span key={i} className={x ? 'text-amber' : 'text-line'}>★</span>)}</span>
)
const BTN = 'rounded-xl px-4 py-3 text-base font-black md:py-4 md:text-lg'

export default function StudentSentences() {
  const me = useStudentSelf()
  const books = useCatBooks()
  const refs = useMemo(() => setRefsFor(me, books), [me, books])
  const [refId, setRefId] = useState<string>('')
  const ref: SetRef | undefined = refs.find(r => r.id === refId) ?? refs[0]
  const { set, err } = useSentSet(ref)

  if (!refs.length) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-line bg-white p-8 text-center text-sm text-ink2 md:text-base">
        <div className="text-4xl">🧠</div>
        <p className="mt-2 font-black text-ink">아직 외울 문장 묶음이 없어요.</p>
        <p className="mt-1">선생님이 교과서·단원·모의고사를 골라 주시면 여기에 생겨요.{books === null ? '' : ' (중학생은 학생 정보에 교과서가 있으면 저절로 생겨요)'}</p>
      </div>
    )
  }
  return (
    <div className="mx-auto grid max-w-3xl gap-4 md:max-w-4xl md:gap-5">
      {refs.length > 1 && (
        <select value={ref?.id} onChange={e => setRefId(e.target.value)}
          className="w-full rounded-xl border border-line bg-white px-3 py-2.5 text-sm font-bold md:py-3 md:text-base">
          {refs.map(r => <option key={r.id} value={r.id}>{r.auto === 'book' ? '📗 ' : r.auto ? '📌 ' : '📝 '}{r.title}</option>)}
        </select>
      )}
      {err && <div className="rounded-2xl border border-line bg-white p-6 text-center text-sm text-clay">{err}</div>}
      {!err && !set && <div className="rounded-2xl border border-line bg-white p-8 text-center text-sm text-ink2">문장을 불러오는 중…</div>}
      {set && set.items.length === 0 && <div className="rounded-2xl border border-line bg-white p-8 text-center text-sm text-ink2">이 묶음에는 아직 문장이 없어요.</div>}
      {set && set.items.length > 0 && <SentenceBoard key={set.id} set={set} />}
    </div>
  )
}

// ── 묶음 하나 — 스테이지 지도 · 놀이판 · 최종 확인 ─────────────────────────────
function SentenceBoard({ set }: { set: SentSet }) {
  const me = useStudentSelf()
  const pv = usePreview()
  const { gradings, workbooks, addWorkbook, upsertGrading } = useStore()
  const today = todayKey()
  const wb = sentWorkbookOf(workbooks, me.id, set)
  const mine = useMemo(() => gradings.filter(g => g.studentId === me.id), [gradings, me.id])
  const prog = useMemo(() => sentProgress(set, mine, wb?.id), [set, mine, wb?.id])
  const sum = sentSummary(set, prog, mine, wb?.id, today)
  const queue = useMemo(() => sentReviewQueue(set, prog, today), [set, prog, today])
  const stages = useMemo(() => stageInfos(set, prog), [set, prog])
  const fin = useMemo(() => finalStatus(set, stages, mine, wb?.id), [set, stages, mine, wb?.id])
  const [point, setPoint] = useState<string>('')
  const [play, setPlay] = useState<Play | null>(null)
  const [finalOn, setFinalOn] = useState(false)
  const [sessionXp, setSessionXp] = useState(0)
  const [combo, setCombo] = useState(0)
  const [best, setBest] = useState(0)
  const [doneCount, setDoneCount] = useState(0)
  const [fx, setFx] = useState<null | 'stage' | 'conquer'>(null)
  const [toast, setToast] = useState('')
  const lockRef = useRef<Record<number, HTMLButtonElement | null>>({})

  // 스테이지를 새로 깨면 작은 폭죽 + 안내 (처음 열었을 때 이미 깬 것은 빼고)
  const clearedRef = useRef<Set<number> | null>(null)
  useEffect(() => {
    const now = new Set(stages.filter(s => s.cleared).map(s => s.no))
    const prev = clearedRef.current
    clearedRef.current = now
    if (!prev) return
    const fresh = [...now].filter(n => !prev.has(n))
    if (fresh.length && !finalOn) {
      const n = Math.max(...fresh)
      setFx('stage')
      setToast(n < stages.length ? `🎉 스테이지 ${n} 통과! 🔓 스테이지 ${n + 1}이 열렸어요` : '🎉 모든 스테이지 통과! 🏁 최종 암기 확인이 열렸어요')
    }
  }, [stages, finalOn])

  // 저장 — 하루 한 기록에 합친다. 같은 렌더 안에서 두 번 저장해도 교재·기록이 둘로 갈리지 않게 id 를 붙잡아 둔다.
  const wbIdRef = useRef<string | undefined>(wb?.id)
  const grIdRef = useRef<{ day: string; id: string } | null>(null)
  const resultsRef = useRef<GradeResult[] | null>(null)
  function save(results: GradeResult[]) {
    if (pv.on) return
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
  const startList = (list: SentItem[], idx: number, label: string, review = false) => { setDoneCount(0); setPlay({ list, idx, review, label }) }

  const fxLayer = fx && <Fireworks big={fx === 'conquer'} onDone={() => setFx(null)} />
  const toastLayer = toast && (
    <div className="fixed inset-x-0 top-20 z-[61] flex justify-center px-4" onClick={() => setToast('')}>
      <div className="rounded-2xl bg-ink px-5 py-3 text-center text-sm font-black text-paper shadow-xl md:text-lg">{toast}</div>
    </div>
  )
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(''), 3500); return () => clearTimeout(t) }, [toast])

  if (finalOn) {
    return (
      <>
        {fxLayer}
        <FinalCheck set={set} preview={pv.on} onSave={save}
          onConquer={() => setFx('conquer')}
          onExit={() => setFinalOn(false)} />
      </>
    )
  }

  if (play) {
    const item = play.list[play.idx]
    if (!item) {
      return (
        <div className="mx-auto grid w-full max-w-xl gap-4 md:max-w-2xl">
          {fxLayer}{toastLayer}
          <div className="rounded-3xl border border-line bg-white p-8 text-center md:p-10">
            <div className="text-5xl md:text-6xl">🏆</div>
            <p className="mt-3 text-xl font-black text-pine-dark md:text-2xl">{play.label} — {doneCount}문장 완주!</p>
            <p className="mt-1 text-sm text-ink2 md:text-base">이번 판 XP <b className="text-amber">+{sessionXp}</b> · 최고 콤보 🔥{best}</p>
            {play.review && <p className="mt-2 text-sm text-ink2">틀린 문장은 내일 복습에 다시 나와요.</p>}
            <button onClick={() => setPlay(null)} className={`mt-5 w-full bg-pine text-paper ${BTN}`}>지도로 돌아가기</button>
          </div>
        </div>
      )
    }
    return (
      <>
        {fxLayer}{toastLayer}
        <SentencePlay key={`${item.id}-${play.idx}-${play.review}`} set={set} item={item} review={play.review}
          pos={`${play.label} · ${play.idx + 1} / ${play.list.length}`} combo={combo} sessionXp={sessionXp}
          stars={prog[item.id]?.stars ?? [false, false, false]} preview={pv.on}
          onSave={save} onHit={hit} onMiss={miss} onGain={gain}
          onNext={() => { setDoneCount(n => n + 1); setPlay(p => (p ? { ...p, idx: p.idx + 1 } : p)) }}
          onExit={() => setPlay(null)} />
      </>
    )
  }

  const pct = Math.round(((sum.xp % 150) / 150) * 100)
  const pointsWithCount = set.points.map(p => ({ p, n: set.items.filter(it => it.points.includes(p.id)).length })).filter(x => x.n > 0)
  const curStage = stages.find(s => s.unlocked && !s.cleared)
  const curIdx = curStage ? curStage.items.findIndex(it => !prog[it.id]?.cleared) : -1
  const filtered = point ? set.items.filter(it => it.points.includes(point)) : []
  return (
    <div className="grid gap-4 md:gap-5">
      {fxLayer}{toastLayer}
      {/* 머리 — 묶음·레벨·XP·별·복습 */}
      <section className={`rounded-3xl border p-5 md:p-7 ${fin.conquered ? 'border-amber bg-gradient-to-br from-amber-soft to-white' : 'border-line bg-gradient-to-br from-pine-soft to-white'}`}>
        <div className="flex flex-wrap items-baseline gap-2">
          <h1 className="text-lg font-black md:text-2xl">🧠 영어 문장 외우기</h1>
          <span className="text-xs font-bold text-ink2 md:text-sm">서술형 대비</span>
          {fin.conquered && <span className="rounded-full bg-amber px-3 py-1 text-xs font-black text-white md:text-sm">🏆 정복!</span>}
        </div>
        <p className="mt-1 text-sm font-bold text-pine-dark md:text-lg">{set.title}</p>
        <div className="mt-4 flex items-center gap-3">
          <span className="rounded-xl bg-pine px-2.5 py-1 text-sm font-black text-paper md:px-3.5 md:py-1.5 md:text-lg">Lv.{sum.level}</span>
          <div className="h-3 grow overflow-hidden rounded-full bg-white ring-1 ring-line md:h-4">
            <div className="h-full rounded-full bg-amber transition-all" style={{ width: `${pct}%` }} />
          </div>
          <span className="shrink-0 text-xs font-bold text-ink2 md:text-base">XP {sum.xp}</span>
        </div>
        <div className="mt-3 grid grid-cols-4 gap-2 text-center md:gap-3">
          {[
            [`${stages.filter(s => s.cleared).length}/${stages.length}`, '스테이지'],
            [`${sum.mastered}/${sum.total}`, '★★★ 문장'],
            [String(sum.review), '오늘 복습'],
            [fin.conquered ? '정복' : fin.unlocked ? '열림' : '🔒', '최종 확인'],
          ].map(([v, l], i) => (
            <div key={l} className="rounded-xl bg-white px-1.5 py-2 ring-1 ring-line md:py-3">
              <div className={`text-base font-black md:text-2xl ${i === 2 && sum.review ? 'text-amber' : i === 3 && fin.conquered ? 'text-amber' : 'text-pine-dark'}`}>{v}</div>
              <div className="text-[11px] text-ink2 md:text-sm">{l}</div>
            </div>
          ))}
        </div>
        {pv.on && <p className="mt-3 rounded-lg bg-amber-soft px-3 py-2 text-xs font-bold text-amber">미리보기 — 눌러 볼 수는 있지만 기록은 남지 않아요.</p>}
        <div className="mt-4 grid gap-2 sm:grid-cols-2 md:gap-3">
          {queue.length > 0 && (
            <button onClick={() => startList(queue, 0, '🔁 복습', true)} className={`bg-amber text-white ${BTN}`}>🔁 복습 {queue.length}문장 먼저 하기</button>
          )}
          {curStage && curIdx >= 0
            ? <button onClick={() => startList(curStage.items, curIdx, `스테이지 ${curStage.no}`)}
                className={`${queue.length ? 'border border-pine bg-white text-pine' : 'bg-pine text-paper'} ${BTN}`}>
                ▶ 스테이지 {curStage.no} {sum.played ? '이어서' : '시작'} ({qLabel(curStage.items[curIdx])})
              </button>
            : fin.unlocked && (
              <button onClick={() => setFinalOn(true)} className={`${fin.conquered ? 'border border-amber bg-white text-amber' : 'bg-amber text-white'} ${BTN}`}>
                🏁 최종 암기 확인 {fin.conquered ? '다시 보기' : '도전!'} ({set.items.length}문장)
              </button>
            )}
        </div>
        {fin.last && <p className="mt-2 text-xs text-ink2 md:text-sm">최종 확인 기록: {fin.last.day.slice(5)} {fin.last.right}/{fin.last.total}{fin.best ? ` · 최고 ${fin.best.right}/${set.items.length}` : ''} — {Math.round(CONQUER_RATE * 100)}% 넘으면 정복</p>}
      </section>

      {/* 🪜 스테이지 지도 */}
      <section className="grid gap-3">
        {stages.map(s => <StageCard key={s.no} s={s} prog={prog} queue={queue}
          btnRef={el => { lockRef.current[s.no] = el }}
          onPlay={(i) => {
            if (!s.unlocked) { shake(lockRef.current[s.no]); setToast(`🔒 스테이지 ${s.no - 1}을 먼저 깨야 열려요`); return }
            startList(s.items, i, `스테이지 ${s.no}`)
          }} />)}
        <button disabled={!fin.unlocked} onClick={() => setFinalOn(true)}
          className={`rounded-3xl border-2 border-dashed p-5 text-center md:p-7 ${fin.conquered ? 'border-amber bg-amber-soft/40' : fin.unlocked ? 'border-amber bg-white' : 'border-line bg-paper2/40 text-ink2'}`}>
          <div className="text-3xl md:text-4xl">{fin.conquered ? '🏆' : fin.unlocked ? '🏁' : '🔒'}</div>
          <div className="mt-1 text-base font-black md:text-xl">최종 암기 확인</div>
          <div className="mt-0.5 text-xs text-ink2 md:text-sm">
            {fin.conquered ? '정복했어요! 다시 도전해서 최고 기록을 올려 보세요' : fin.unlocked ? `우리말만 보고 ${set.items.length}문장을 힌트 없이 — ${Math.round(CONQUER_RATE * 100)}% 넘으면 정복 🎆` : '모든 스테이지를 깨면 열려요'}
          </div>
        </button>
      </section>

      {/* 문법별로 골라 하기 (자유 연습 — 잠금 없음) */}
      {pointsWithCount.length > 0 && (
        <section className="rounded-2xl border border-line bg-white p-4 md:p-5">
          <div className="mb-2 text-sm font-black md:text-base">📘 문법별로 골라 하기 <span className="font-normal text-ink2">— 자유 연습</span></div>
          <div className="flex flex-wrap gap-1.5 md:gap-2">
            {pointsWithCount.map(({ p, n }) => (
              <button key={p.id} onClick={() => setPoint(p.id === point ? '' : p.id)}
                className={`rounded-full border px-3 py-1.5 text-xs font-bold md:px-4 md:py-2 md:text-sm ${point === p.id ? 'border-pine bg-pine text-paper' : 'border-line bg-white text-ink2'}`}>
                {p.lesson} {p.short} {n}
              </button>
            ))}
          </div>
          {point && (() => { const p = set.points.find(x => x.id === point); return p && (
            <div className="mt-3 grid gap-2">
              <div className="rounded-xl bg-paper2/60 px-3 py-2 text-xs leading-relaxed md:text-sm">
                <b>{p.lesson} · {p.name}</b>
                {p.textEx.map(t => <div key={t} className="mt-1 text-ink2">📗 본문: {t}</div>)}
              </div>
              <button onClick={() => startList(filtered, 0, `${p.short} 연습`)} className={`bg-pine text-paper ${BTN}`}>▶ {p.short} {filtered.length}문장 연속 도전</button>
            </div>) })()}
        </section>
      )}
      <p className="text-center text-[11px] text-ink2 md:text-xs">출처: {set.sources.join(' · ')}</p>
    </div>
  )
}

function StageCard({ s, prog, queue, onPlay, btnRef }: {
  s: StageInfo; prog: ReturnType<typeof sentProgress>; queue: SentItem[]; onPlay: (i: number) => void; btnRef: (el: HTMLButtonElement | null) => void
}) {
  const doneN = s.items.filter(it => prog[it.id]?.cleared).length
  return (
    <div className={`rounded-3xl border p-4 md:p-5 ${s.cleared ? 'border-pine/40 bg-pine-soft/30' : s.unlocked ? 'border-pine bg-white' : 'border-line bg-paper2/40'}`}>
      <div className="flex items-center gap-2">
        <span className={`flex h-9 w-9 items-center justify-center rounded-full text-sm font-black md:h-11 md:w-11 md:text-lg ${s.cleared ? 'bg-pine text-paper' : s.unlocked ? 'bg-amber text-white' : 'bg-line text-ink2'}`}>
          {s.cleared ? '✓' : s.unlocked ? s.no : '🔒'}
        </span>
        <div className="min-w-0">
          <div className="text-base font-black md:text-xl">스테이지 {s.no}</div>
          <div className="text-xs text-ink2 md:text-sm">{s.cleared ? '통과!' : s.unlocked ? `${doneN}/${s.items.length}문장 깸` : '앞 스테이지를 깨면 열려요'} · ★ {s.stars}/{s.maxStars}</div>
        </div>
        <div className="grow" />
        <button ref={btnRef} onClick={() => onPlay(Math.max(0, s.items.findIndex(it => !prog[it.id]?.cleared)))}
          className={`rounded-xl px-4 py-2 text-sm font-black md:px-5 md:py-3 md:text-base ${s.unlocked ? (s.cleared ? 'border border-pine bg-white text-pine' : 'bg-pine text-paper') : 'bg-line text-ink2'}`}>
          {s.cleared ? '다시' : s.unlocked ? '도전 ▶' : '🔒'}
        </button>
      </div>
      {s.unlocked && (
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {s.items.map((it, i) => {
            const p = prog[it.id]
            const due = queue.includes(it)
            return (
              <button key={it.id} onClick={() => onPlay(i)}
                className={`rounded-2xl border bg-white p-3 text-left transition hover:border-pine md:p-4 ${due ? 'border-amber' : p?.cleared ? 'border-pine/40' : 'border-line'}`}>
                <div className="flex items-center gap-2">
                  <span className="rounded-lg bg-paper2 px-2 py-0.5 text-xs font-black text-ink2 md:text-sm">{qLabel(it)}</span>
                  <Stars s={p?.stars ?? [false, false, false]} />
                  {due && <span className="rounded-full bg-amber-soft px-2 py-0.5 text-[11px] font-black text-amber">복습</span>}
                </div>
                <div className="mt-1.5 line-clamp-2 text-[13px] leading-snug text-ink md:text-[15px]">{it.en}</div>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

// ── 🏁 최종 암기 확인 ──────────────────────────────────────────────────────────
function FinalCheck({ set, preview, onSave, onConquer, onExit }: {
  set: SentSet; preview: boolean; onSave: (r: GradeResult[]) => void; onConquer: () => void; onExit: () => void
}) {
  const order = useMemo(() => shuffleApart(set.items, it => it.id), [set])
  const [i, setI] = useState(0)
  const [typed, setTyped] = useState('')
  const [res, setRes] = useState<ReturnType<typeof checkWrite> | null>(null)
  const [log, setLog] = useState<{ it: SentItem; ok: boolean; typed: string }[]>([])
  const [ended, setEnded] = useState(false)
  const boxRef = useRef<HTMLTextAreaElement>(null)
  const topRef = useRef<HTMLDivElement>(null)
  useEffect(() => { topRef.current?.scrollIntoView?.({ block: 'start' }); setTimeout(() => boxRef.current?.focus(), 80) }, [i])
  const it = order[i]
  const right = log.filter(x => x.ok).length
  const pass = log.length === order.length && right / order.length >= CONQUER_RATE
  const grade = () => {
    const r = checkWrite(it.en, typed)
    setRes(r)
    if (!r.ok) shake(boxRef.current)
    onSave([{ itemId: sentItemId('f', it.id), correct: r.ok, attempts: 1, studentAnswer: typed }])
    setLog(l => [...l, { it, ok: r.ok, typed }])
  }
  const next = () => {
    if (i + 1 >= order.length) {
      setEnded(true)
      const finalRight = log.filter(x => x.ok).length
      if (finalRight / order.length >= CONQUER_RATE) onConquer()
      return
    }
    setI(i + 1); setTyped(''); setRes(null)
  }
  if (ended) {
    const wrong = log.filter(x => !x.ok)
    return (
      <div ref={topRef} className="mx-auto grid w-full max-w-xl gap-4 md:max-w-3xl">
        <div className={`rounded-3xl border p-8 text-center md:p-10 ${pass ? 'border-amber bg-gradient-to-br from-amber-soft to-white' : 'border-line bg-white'}`}>
          <div className="text-6xl md:text-7xl">{pass ? '🏆' : '💪'}</div>
          <p className="mt-3 text-2xl font-black md:text-4xl">{pass ? '정복!' : '거의 다 왔어요!'}</p>
          <p className="mt-2 text-base text-ink2 md:text-xl">{set.items.length}문장 중 <b className="text-pine-dark">{right}</b>문장 정답 ({Math.round(right / order.length * 100)}%)</p>
          {!pass && <p className="mt-1 text-sm text-ink2 md:text-base">{Math.round(CONQUER_RATE * 100)}% 넘으면 정복이에요. 틀린 문장은 내일 복습에 나와요 — 복습하고 다시 도전!</p>}
          {preview && <p className="mt-1 text-xs text-amber">(미리보기 — 저장 안 됨)</p>}
          <button onClick={onExit} className={`mt-5 w-full bg-pine text-paper ${BTN}`}>지도로 돌아가기</button>
        </div>
        {wrong.length > 0 && (
          <div className="grid gap-2">
            <div className="text-sm font-black md:text-base">다시 볼 문장 {wrong.length}개</div>
            {wrong.map(w => (
              <div key={w.it.id} className="rounded-2xl border border-clay/30 bg-red-50 p-3 text-sm md:p-4 md:text-base">
                <div className="font-semibold">{w.it.en}</div>
                <div className="text-xs text-ink2 md:text-sm">{w.it.ko}</div>
                <div className="mt-1 text-xs text-clay md:text-sm">내 답: {w.typed || '(빈칸)'}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    )
  }
  const words = tokenize(it.en).filter(x => /[A-Za-z0-9]/.test(x.t))
  return (
    <div ref={topRef} className="mx-auto grid w-full max-w-xl scroll-mt-24 gap-3 md:max-w-3xl md:gap-4">
      <div className="flex items-center gap-2">
        <button onClick={onExit} className="rounded-lg border border-line bg-white px-3 py-1.5 text-sm font-bold text-ink2 md:px-4 md:py-2 md:text-base">✕ 그만</button>
        <span className="text-xs font-black text-amber md:text-base">🏁 최종 암기 확인 {i + 1} / {order.length}</span>
        <div className="grow" />
        <span className="rounded-full bg-pine-soft px-2.5 py-1 text-xs font-black text-pine-dark md:px-3 md:text-sm">정답 {right}</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-line md:h-3"><div className="h-full bg-amber transition-all" style={{ width: `${(i / order.length) * 100}%` }} /></div>
      <div className="rounded-3xl border border-amber/50 bg-white p-4 md:p-7">
        <p className="rounded-xl bg-paper2/60 px-3 py-3 text-base font-bold leading-relaxed md:px-5 md:py-4 md:text-xl">{it.ko}</p>
        {!res ? (
          <>
            <textarea ref={boxRef} value={typed} onChange={e => setTyped(e.target.value)} rows={4}
              autoCapitalize="off" autoCorrect="off" spellCheck={false} autoComplete="off"
              placeholder="영어 문장을 통째로 — 힌트 없이 한 번에"
              className="mt-3 w-full rounded-xl border border-line p-3 text-base leading-relaxed outline-none focus:border-amber md:p-4 md:text-xl" />
            <button onClick={grade} disabled={!typed.trim()} className={`mt-3 w-full bg-amber text-white disabled:opacity-40 ${BTN}`}>채점하기</button>
          </>
        ) : (
          <div className={`mt-3 rounded-xl px-3 py-3 md:px-5 md:py-4 ${res.ok ? 'bg-pine-soft' : 'bg-red-50'}`}>
            <b className={`md:text-lg ${res.ok ? 'text-pine-dark' : 'text-clay'}`}>{res.ok ? '⭕ 정답!' : '❌ 아쉬워요 — 정답을 보고 넘어가요'}</b>
            <div className="mt-2 text-base leading-8 md:text-xl md:leading-10">
              {words.map((w, k) => <Fragment key={k}><span className={res.marks[k] ? '' : 'rounded bg-red-100 font-black text-clay'}>{w.t}</span>{' '}</Fragment>)}
            </div>
            {!res.ok && <div className="mt-1 text-xs text-ink2 md:text-sm">내 답: {typed}</div>}
            <button onClick={next} className={`mt-3 w-full bg-pine text-paper ${BTN}`}>{i + 1 >= order.length ? '결과 보기 🏁' : '다음 문장 ▶'}</button>
          </div>
        )}
      </div>
    </div>
  )
}

// ── 한 문장 놀이판 ───────────────────────────────────────────────────────────
function SentencePlay(props: {
  set: SentSet; item: SentItem; review: boolean; pos: string; combo: number; sessionXp: number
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
  const pts = item.points.map(id => set.points.find(p => p.id === id)).filter((p): p is SentPoint => !!p)

  return (
    <div ref={topRef} className="mx-auto grid w-full max-w-xl scroll-mt-24 gap-3 md:max-w-3xl md:gap-4">
      {/* HUD */}
      <div className="flex items-center gap-2">
        <button onClick={props.onExit} className="rounded-lg border border-line bg-white px-3 py-1.5 text-sm font-bold text-ink2 md:px-4 md:py-2 md:text-base">✕ 그만</button>
        <span className="text-xs font-bold text-ink2 md:text-base">{props.pos}</span>
        <div className="grow" />
        {props.combo >= 2 && <span className="rounded-full bg-amber-soft px-2.5 py-1 text-xs font-black text-amber md:px-3 md:text-base">🔥 {props.combo} 콤보</span>}
        <span className="rounded-full bg-pine-soft px-2.5 py-1 text-xs font-black text-pine-dark md:px-3 md:text-base">XP +{props.sessionXp}</span>
      </div>
      <div className="flex gap-1 md:gap-1.5">
        {steps.map((s, i) => (
          <div key={s} className={`h-2 grow rounded-full md:h-3 ${i < si ? 'bg-pine' : i === si ? 'bg-amber' : 'bg-line'}`} title={STEP_LABEL[s]} />
        ))}
      </div>

      <div className="rounded-3xl border border-line bg-white p-4 sm:p-5 md:p-7">
        <div className="mb-2 flex flex-wrap items-center gap-1.5 md:mb-3">
          <span className="rounded-lg bg-paper2 px-2 py-0.5 text-xs font-black text-ink2 md:text-sm">{qLabel(item)}</span>
          {step !== 'end' && <span className="text-xs font-black text-pine-dark md:text-base">{STEP_LABEL[step]}</span>}
          <div className="grow" />
          {step !== 'a' && step !== 'end' && (
            <button onClick={() => setPeek(p => !p)} className="rounded-lg border border-line px-2 py-0.5 text-xs font-bold text-ink2 md:px-3 md:py-1 md:text-sm">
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
            <div className="text-4xl md:text-5xl">{got.w === 'o' ? '🌟' : got.w === 'tri' ? '👍' : '💪'}</div>
            <p className="mt-2 text-lg font-black text-pine-dark md:text-2xl">
              {got.w === 'o' ? '완벽하게 외웠어요!' : got.w === 'tri' ? '거의 다 왔어요!' : '내일 복습에서 다시 만나요!'}
            </p>
            <div className="mt-2"><Stars size="text-3xl md:text-4xl" s={[props.stars[0] || !!got.b, props.stars[1] || !!got.o, props.stars[2] || got.w === 'o']} /></div>
            <p className="mt-1 text-sm text-ink2 md:text-base">이 문장 XP <b className="text-amber">+{gained}</b>{props.preview ? ' (미리보기 — 저장 안 됨)' : ''}</p>
            <div className="mt-3 rounded-xl bg-paper2/60 p-3 text-left text-sm leading-relaxed md:p-4">
              <Highlighted item={item} />
              <div className="mt-1 text-xs text-ink2 md:text-sm">{item.ko}</div>
            </div>
            <button onClick={props.onNext} className={`mt-4 w-full bg-pine text-paper ${BTN}`}>다음 문장 ▶</button>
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
    <span className="text-[15px] leading-7 md:text-xl md:leading-10">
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
    <div className="grid gap-3 md:gap-4">
      <div className="rounded-2xl bg-paper2/50 p-3 md:p-5"><Highlighted item={item} /></div>
      <div className="flex gap-2">
        <button onClick={() => speak(item.en)} className="grow rounded-xl border border-line bg-white py-2.5 text-sm font-black md:py-3.5 md:text-lg">🔊 듣기</button>
        <button onClick={() => speak(item.en, 0.6)} className="grow rounded-xl border border-line bg-white py-2.5 text-sm font-black md:py-3.5 md:text-lg">🐢 천천히</button>
      </div>
      <p className="text-sm leading-relaxed text-ink md:text-lg">{item.ko}</p>
      <div className="rounded-xl border border-pine/30 bg-pine-soft/50 p-3 text-[13px] leading-relaxed md:p-4 md:text-base">
        <div className="font-black text-pine-dark">💡 {item.note}</div>
        {pts.map(p => (
          <div key={p.id} className="mt-1.5 text-xs text-ink2 md:text-sm">
            <b>{p.lesson} · {p.name}</b>
            {p.textEx[0] && <div>📗 본문: {p.textEx[0]}</div>}
          </div>
        ))}
      </div>
      <button onClick={onGo} className={`bg-pine text-paper ${BTN}`}>외웠어요 — 빈칸 도전 ▶</button>
    </div>
  )
}

const CHIP = 'min-h-[44px] rounded-xl border px-3.5 text-base font-bold md:min-h-[56px] md:px-5 md:text-xl'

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
    <div className="grid gap-3 md:gap-4">
      <p className="text-xs text-ink2 md:text-base">{item.ko}</p>
      <div className="rounded-2xl bg-paper2/50 p-3 text-[15px] leading-8 md:p-5 md:text-xl md:leading-[2.6rem]">
        {toks.map((x, i) => {
          const k = keys.indexOf(i)
          if (k < 0) return <span key={i}>{x.t}{x.sp ? ' ' : ''}</span>
          const core = coreTok(x.t)
          const at = x.t.indexOf(core)
          const pre = at > 0 ? x.t.slice(0, at) : ''
          const post = at >= 0 ? x.t.slice(at + core.length) : ''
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
        <div className="flex flex-wrap gap-2 md:gap-3">
          {chips.map(c => (
            <button key={c.id} ref={el => { refs.current[c.id] = el }} onClick={() => tap(c)} disabled={used.has(c.id)}
              className={`${CHIP} ${used.has(c.id) ? 'border-line bg-paper2 text-line' : 'border-ink/20 bg-white text-ink shadow-sm active:scale-95'}`}>
              {c.t}
            </button>
          ))}
        </div>
      )}
      {done && (
        <div className="rounded-xl bg-pine-soft px-3 py-3 text-center md:py-4">
          <b className="text-pine-dark md:text-lg">{mistakes === 0 ? '✨ 실수 없이 완벽! ★' : `채웠어요! (실수 ${mistakes}번)`}</b>
          <button onClick={onNext} className={`mt-2 block w-full bg-pine text-paper ${BTN}`}>배열 도전 ▶</button>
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
    <div className="grid gap-3 md:gap-4">
      <p className="rounded-xl bg-paper2/60 px-3 py-2 text-sm font-bold leading-relaxed md:px-4 md:py-3 md:text-lg">{item.ko}</p>
      <div className="min-h-[88px] rounded-2xl border-2 border-dashed border-line bg-white p-2.5 text-[15px] leading-8 md:min-h-[120px] md:p-4 md:text-xl md:leading-[2.6rem]">
        {placed.length === 0
          ? <span className="text-sm text-ink2 md:text-base">덩어리를 순서대로 누르세요 ({answer.length}덩어리)</span>
          : placed.map((t, i) => <Fragment key={i}><span className="rounded bg-pine-soft px-1 font-semibold text-pine-dark">{t}</span>{' '}</Fragment>)}
      </div>
      {!done && (
        <div className="flex flex-wrap gap-2 md:gap-3">
          {pool.map(c => (
            <button key={c.id} ref={el => { refs.current[c.id] = el }} onClick={() => tap(c)} disabled={used.has(c.id)}
              className={`${CHIP} py-1.5 text-left !text-[15px] md:!text-xl ${used.has(c.id) ? 'hidden' : 'border-ink/20 bg-white text-ink shadow-sm active:scale-95'}`}>
              {c.t}
            </button>
          ))}
        </div>
      )}
      {done && (
        <div className="rounded-xl bg-pine-soft px-3 py-3 text-center md:py-4">
          <b className="text-pine-dark md:text-lg">{mistakes === 0 ? '✨ 한 번에 배열 성공! ★' : `완성! (실수 ${mistakes}번)`}</b>
          <button onClick={onNext} className={`mt-2 block w-full bg-pine text-paper ${BTN}`}>보스 단계: 통째로 쓰기 ▶</button>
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
    <div className="grid gap-3 md:gap-4">
      <p className="rounded-xl bg-paper2/60 px-3 py-2 text-sm font-bold leading-relaxed md:px-4 md:py-3 md:text-lg">{item.ko}</p>
      {hint && !final && <p className="break-words font-mono text-[13px] leading-6 text-ink2 md:text-base md:leading-8">{firstLetterHint(item.en)}</p>}
      {!final && (
        <>
          <textarea ref={boxRef} value={typed} onChange={e => setTyped(e.target.value)} rows={4}
            autoCapitalize="off" autoCorrect="off" spellCheck={false} autoComplete="off"
            placeholder="영어 문장을 통째로 쓰세요 (대문자·마침표는 안 봐요)"
            className="w-full rounded-xl border border-line p-3 text-base leading-relaxed outline-none focus:border-pine md:p-4 md:text-xl" />
          {res && !res.ok && first !== null && (
            <div className="rounded-xl border border-clay/40 bg-red-50 p-3 text-sm leading-7 md:p-4 md:text-lg md:leading-9">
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
                <div className="mt-1 text-xs font-bold text-clay md:text-sm">✂️ 원문에 없는 낱말(잘못 쓰거나 더 쓴 것): {res.extra.map(x => `«${x}»`).join(' ')}</div>
              )}
              <div className="mt-1 text-xs text-ink2 md:text-sm">맞힌 낱말 {res.marks.filter(Boolean).length} / {res.expectWords}</div>
            </div>
          )}
          <div className="flex gap-2">
            {!hint && first === null && (
              <button onClick={() => setHint(true)} className="rounded-xl border border-line bg-white px-3 py-3 text-sm font-bold text-ink2 md:px-4 md:py-4 md:text-base">💡 첫 글자 힌트</button>
            )}
            <button onClick={grade} disabled={!typed.trim()} className={`grow bg-pine text-paper disabled:opacity-40 ${BTN}`}>
              {first === null ? '채점하기' : '다시 채점하기'}
            </button>
          </div>
        </>
      )}
      {final && res && (
        <div className={`rounded-xl px-3 py-3 md:px-5 md:py-4 ${final === 'x' ? 'bg-red-50' : 'bg-pine-soft'}`}>
          <b className={`md:text-lg ${final === 'x' ? 'text-clay' : 'text-pine-dark'}`}>
            {final === 'o' ? '🌟 보스 격파! 한 번에 정답 ★' : final === 'tri' ? (hint && first === typed ? '👍 힌트 보고 정답!' : '👍 두 번째에 정답!') : '정답을 보고 한 번 더 읽어 봐요'}
          </b>
          <div className="mt-2 text-sm leading-7 md:text-xl md:leading-10">
            {words.map((w, i) => <Fragment key={i}><span className={res.marks[i] ? '' : 'rounded bg-red-100 font-black text-clay'}>{w.t}</span>{' '}</Fragment>)}
          </div>
          {final === 'x' && <div className="mt-1 text-xs text-ink2 md:text-sm">내 답: {typed}</div>}
          {final === 'x' && res.extra.length > 0 && <div className="mt-0.5 text-xs font-bold text-clay md:text-sm">✂️ 원문에 없는 낱말: {res.extra.map(x => `«${x}»`).join(' ')}</div>}
          <div className="mt-2 flex gap-2">
            <button onClick={() => speak(item.en)} className="rounded-xl border border-line bg-white px-3 py-3 text-sm font-black md:px-5 md:text-lg">🔊</button>
            <button onClick={onNext} className={`grow bg-pine text-paper ${BTN}`}>결과 보기 ▶</button>
          </div>
        </div>
      )}
    </div>
  )
}
