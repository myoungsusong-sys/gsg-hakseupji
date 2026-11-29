import { Fragment, useEffect, useMemo, useState } from 'react'
import { useStore } from '../../lib/store'
import { todayKey } from '../../lib/dates'
import { gradeKey } from '../../lib/grade'
import {
  SENT_SETS, finalStatus, isAutoAssigned, keyIndexes, sentProgress, sentReviewQueue, sentSummary, sentWorkbookOf, stageInfos, tokenize,
  type SentItem, type SentSet,
} from '../../lib/sentences'
import {
  assembleRecipe, lessonLabel, makeRecipe, setRefsFor, useCatBooks, useCatMocks, useSentSet, type CatBook, type SentRecipe, type SetRef,
} from '../../lib/sentCatalog'
import type { Grading, Student, Workbook } from '../../types'

// ── 🧠 영어문장 (수업 > 학생 탭, 영어) ───────────────────────────────────────
//
// 명수쌤 2026-11-29 «영어 서술형대비 문장들 암기를 쉽게 할 수 있는 프로그램» ·
//   «선생님이나 관리자가 정무처럼 교과서 출판사와 해당단원과 모의고사 입력하면 자동으로 만들어지게 — 고등만, 중등은 다 만들어놔»
//   · 고등: «교과서·모의고사로 묶음 만들기»에서 고르면 레시피(Student.sentRecipes)가 저장되고, 학생이 열 때 창고에서 조립된다.
//   · 중등: 학생 정보의 교과서(engBook)·학년으로 단원마다 저절로 생긴다(여기서는 보기만).
//   · 직접 만든 묶음(SENT_SETS)은 체크로 내준다. 이름(forNames)으로 저절로 배정된 것도 있다.

const KIND: Record<string, string> = { static: '직접 고른 묶음', name: '이름으로 저절로 배정', book: '교과서로 저절로(중등)', made: '선생님이 만든 묶음' }

export default function SentencePanel({ student }: { student: Student }) {
  const { gradings, workbooks, updateStudent } = useStore()
  const books = useCatBooks()
  const mine = useMemo(() => gradings.filter(g => g.studentId === student.id), [gradings, student.id])
  const refs = useMemo(() => setRefsFor(student, books), [student, books])
  const chosen = student.sentSets ?? []
  const toggle = (id: string) =>
    updateStudent(student.id, { sentSets: chosen.includes(id) ? chosen.filter(x => x !== id) : [...chosen, id] })
  const removeRecipe = (id: string) => {
    if (!window.confirm('이 묶음을 학생에게서 뺄까요? (지금까지 한 기록은 그대로 남아요)')) return
    updateStudent(student.id, { sentRecipes: (student.sentRecipes ?? []).filter(r => r.id !== id) })
  }
  const isMiddle = /^중/.test(gradeKey(student.grade))

  return (
    <div className="grid gap-4">
      <div className="rounded-2xl border border-line bg-white p-5">
        <div className="flex flex-wrap items-baseline gap-2">
          <h2 className="font-black">🧠 영어 문장 외우기</h2>
          <span className="text-xs text-ink2">서술형 대비 · 학생앱 «영어문장» — 스테이지(5문장씩, 앞을 깨야 다음) → 🏁 최종 암기 확인 90% 이상이면 정복 🎆 · 틀린 쓰기는 다음 날 복습</span>
        </div>
        <div className="mt-3 grid gap-2">
          {refs.length === 0 && <p className="text-sm text-ink2">아직 내준 묶음이 없어요.{isMiddle ? ' 중학생은 학생 정보에 «교과서»를 넣으면 단원마다 저절로 생겨요.' : ' 아래에서 교과서·단원·모의고사를 골라 만드세요.'}</p>}
          {refs.map(r => {
            const kind = r.kind === 'static' ? (r.auto ? 'name' : 'static') : r.auto === 'book' ? 'book' : r.auto ? 'name' : 'made'
            return (
              <div key={r.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-pine/40 bg-pine-soft/30 px-3 py-2">
                <span className="rounded bg-white px-1.5 py-0.5 text-[11px] font-bold text-ink2">{KIND[kind]}</span>
                <span className="min-w-0 grow text-sm font-bold">{r.title}</span>
                {r.kind === 'static' && !r.auto && <button onClick={() => toggle(r.id)} className="text-xs font-bold text-clay">빼기</button>}
                {r.kind === 'recipe' && !r.auto && <button onClick={() => removeRecipe(r.id)} className="text-xs font-bold text-clay">빼기</button>}
              </div>
            )
          })}
          {SENT_SETS.filter(s => !chosen.includes(s.id) && !isAutoAssigned(student, s)).map(s => (
            <label key={s.id} className="flex items-center gap-2 rounded-xl border border-dashed border-line px-3 py-2 text-sm">
              <input type="checkbox" checked={false} onChange={() => toggle(s.id)} />
              <span className="text-ink2">직접 고른 묶음 내주기 — {s.title}</span>
            </label>
          ))}
        </div>
      </div>

      <RecipeMaker student={student} onMake={(r) => {
        const cur = student.sentRecipes ?? []
        if (cur.some(x => x.id === r.id)) { window.alert('같은 묶음이 이미 있어요.'); return }
        updateStudent(student.id, { sentRecipes: [...cur, r] })
      }} />

      {refs.map(r => <RefProgress key={r.id} r={r} gradings={mine} workbooks={workbooks} studentId={student.id} />)}
    </div>
  )
}

// ── ➕ 교과서·모의고사로 묶음 만들기 ──────────────────────────────────────────
function RecipeMaker({ student, onMake }: { student: Student; onMake: (r: SentRecipe) => void }) {
  const books = useCatBooks()
  const mocks = useCatMocks()
  const gk = gradeKey(student.grade)
  const level: 'high' | 'middle' = /^중/.test(gk) ? 'middle' : 'high'
  const [open, setOpen] = useState(level === 'high')
  const levelBooks = (books ?? []).filter(b => b.level === level)
  const courses = [...new Set(levelBooks.map(b => b.course))]
  const defCourse = level === 'high'
    ? (courses.find(c => c === (new Date().getMonth() >= 7 ? '공통영어2' : '공통영어1')) ?? courses[0])
    : (courses.find(c => levelBooks.some(b => b.course === c && b.grade === gk)) ?? courses[0])
  const [course, setCourse] = useState<string>('')
  const [pubId, setPubId] = useState<string>('')
  const [lessons, setLessons] = useState<string[]>([])
  const [text, setText] = useState<'core' | 'all' | 'none'>('core')
  const [mockId, setMockId] = useState<string>('')
  const [qFrom, setQFrom] = useState(29)
  const [qTo, setQTo] = useState(40)
  const [preview, setPreview] = useState<{ text: number; mock: number; err?: string } | null>(null)
  const c = course || defCourse || ''
  const pubs = levelBooks.filter(b => b.course === c)
  const book: CatBook | undefined = pubs.find(b => b.id === pubId) ?? pubs.find(b => b.publisher === student.engBook) ?? pubs[0]
  const mockList = (mocks ?? []).filter(m => level === 'high' && (!/^고[123]$/.test(gk) || m.grade === gk))
    .sort((a, b) => b.year - a.year || b.month - a.month)
  const mock = (mocks ?? []).find(m => m.id === mockId)
  const lessonKey = lessons.join(',')
  useEffect(() => { setPreview(null) }, [c, book?.id, lessonKey, text, mockId, qFrom, qTo])
  const recipe = book && lessons.length
    ? makeRecipe(book, lessons, mock, mock ? qFrom : undefined, mock ? qTo : undefined, { textAll: text === 'all', noText: text === 'none' })
    : null
  const canMake = !!recipe && (text !== 'none' || !!mock)

  if (books === null) return <div className="rounded-2xl border border-line bg-white p-5 text-sm text-ink2">문장 창고 목록을 불러오는 중…</div>
  if (!books.length) return <div className="rounded-2xl border border-line bg-white p-5 text-sm text-ink2">➕ 교과서·모의고사로 묶음 만들기 — 교과서 문장 창고를 준비하고 있어요. 들어오면 여기서 출판사·단원·모의고사를 고를 수 있어요.</div>
  return (
    <div className="rounded-2xl border border-line bg-white p-5">
      <button onClick={() => setOpen(o => !o)} className="flex w-full flex-wrap items-center gap-2 text-left">
        <h3 className="font-black">➕ 교과서·모의고사로 묶음 만들기</h3>
        <span className="text-xs text-ink2">{level === 'high' ? '고등 — 교과서 출판사·단원·모의고사·문항 범위를 고르면 저절로 만들어져요' : '중등은 교과서로 저절로 생겨요 — 따로 더 만들 때만'}</span>
        <span className="ml-auto text-xs text-ink2">{open ? '접기 ▲' : '펼치기 ▼'}</span>
      </button>
      {open && (
        <div className="mt-3 grid gap-3 text-sm">
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="grid gap-1 text-xs"><span className="font-bold text-ink2">과목(교과서)</span>
              <select value={c} onChange={e => { setCourse(e.target.value); setPubId(''); setLessons([]) }} className="rounded-lg border border-line bg-white px-2 py-1.5 text-sm font-bold">
                {courses.map(x => <option key={x} value={x}>{x}</option>)}
              </select></label>
            <label className="grid gap-1 text-xs"><span className="font-bold text-ink2">출판사</span>
              <select value={book?.id ?? ''} onChange={e => { setPubId(e.target.value); setLessons([]) }} className="rounded-lg border border-line bg-white px-2 py-1.5 text-sm font-bold">
                {pubs.map(b => <option key={b.id} value={b.id}>{b.publisher}{b.publisher === student.engBook ? ' (학생 교과서)' : ''}</option>)}
              </select></label>
          </div>
          {book && (
            <div className="grid gap-1">
              <span className="text-xs font-bold text-ink2">단원 (여러 개 고를 수 있어요)</span>
              <div className="flex flex-wrap gap-1.5">
                {book.lessons.map(l => {
                  const on = lessons.includes(l.no)
                  return (
                    <button key={l.no} onClick={() => setLessons(on ? lessons.filter(x => x !== l.no) : [...lessons, l.no])}
                      className={`rounded-lg border px-2.5 py-1.5 text-xs font-bold ${on ? 'border-pine bg-pine text-paper' : 'border-line bg-white'}`}
                      title={`${l.title} · 본문 ${l.n}문장 · 암기 ${l.core}문장`}>
                      {lessonLabel(l.no)} <span className="font-normal opacity-80">{l.title.slice(0, 18)} · 암기 {l.core}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="font-bold text-ink2">본문</span>
            {([['core', '암기 문장만(단원 문법 예문·문법이 쓰인 문장)'], ['all', '본문 전체'], ['none', '빼고 모의고사만']] as const).map(([k, t]) => (
              <label key={k} className="flex items-center gap-1"><input type="radio" checked={text === k} onChange={() => setText(k)} />{t}</label>
            ))}
          </div>
          {level === 'high' && (
            <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto]">
              <label className="grid gap-1 text-xs"><span className="font-bold text-ink2">모의고사 (선택)</span>
                <select value={mockId} onChange={e => setMockId(e.target.value)} className="rounded-lg border border-line bg-white px-2 py-1.5 text-sm font-bold">
                  <option value="">— 넣지 않음 —</option>
                  {mockList.map(m => <option key={m.id} value={m.id}>{m.title}</option>)}
                </select></label>
              <label className="grid gap-1 text-xs"><span className="font-bold text-ink2">문항 부터</span>
                <input type="number" min={18} max={45} value={qFrom} disabled={!mock} onChange={e => setQFrom(Number(e.target.value))} className="w-20 rounded-lg border border-line px-2 py-1.5 text-sm" /></label>
              <label className="grid gap-1 text-xs"><span className="font-bold text-ink2">까지</span>
                <input type="number" min={18} max={45} value={qTo} disabled={!mock} onChange={e => setQTo(Number(e.target.value))} className="w-20 rounded-lg border border-line px-2 py-1.5 text-sm" /></label>
            </div>
          )}
          {recipe && <div className="rounded-lg bg-paper2/60 px-3 py-2 text-xs">만들 묶음: <b>{recipe.title}</b></div>}
          <div className="flex flex-wrap items-center gap-2">
            <button disabled={!canMake} onClick={() => {
              if (!recipe) return
              assembleRecipe(recipe).then(s => {
                const m = recipe.mock ? s.items.filter(it => it.id.startsWith(`${recipe.mock}-`)).length : 0
                setPreview({ text: s.items.length - m, mock: m })
              }).catch(e => setPreview({ text: 0, mock: 0, err: String(e?.message ?? e) }))
            }} className="rounded-lg border border-pine px-3 py-2 text-sm font-bold text-pine disabled:opacity-40">미리 세어 보기</button>
            {preview && (preview.err
              ? <span className="text-xs text-clay">{preview.err}</span>
              : <span className="text-xs text-ink2">본문 <b>{preview.text}</b>문장{recipe?.mock ? <> + 모의고사 <b>{preview.mock}</b>문장(단원 문법이 쓰인 것)</> : null} = 스테이지 {Math.max(1, Math.round((preview.text + preview.mock) / 5))}개</span>)}
            <div className="grow" />
            <button disabled={!canMake} onClick={() => recipe && onMake(recipe)}
              className="rounded-lg bg-pine px-4 py-2 text-sm font-black text-paper disabled:opacity-40">이 학생에게 만들기</button>
          </div>
          {!lessons.length && <p className="text-[11px] text-ink2">단원을 하나 이상 고르세요 — 모의고사 문장은 «고른 단원의 문법»이 쓰인 것만 골라 넣어요.</p>}
        </div>
      )}
    </div>
  )
}

// ── 묶음별 진행 ────────────────────────────────────────────────────────────────
function RefProgress({ r, gradings, workbooks, studentId }: { r: SetRef; gradings: Grading[]; workbooks: Workbook[]; studentId: string }) {
  const { set, err } = useSentSet(r)
  if (err) return <div className="rounded-2xl border border-line bg-white p-4 text-sm text-clay">{r.title} — {err}</div>
  if (!set) return <div className="rounded-2xl border border-line bg-white p-4 text-sm text-ink2">{r.title} — 불러오는 중…</div>
  return <SetProgress set={set} gradings={gradings} workbookId={sentWorkbookOf(workbooks, studentId, set)?.id} />
}

function SetProgress({ set, gradings, workbookId }: { set: SentSet; gradings: Grading[]; workbookId?: string }) {
  const today = todayKey()
  const prog = useMemo(() => sentProgress(set, gradings, workbookId), [set, gradings, workbookId])
  const sum = sentSummary(set, prog, gradings, workbookId, today)
  const queue = sentReviewQueue(set, prog, today)
  const stages = stageInfos(set, prog)
  const fin = finalStatus(set, stages, gradings, workbookId)
  const [open, setOpen] = useState<string | null>(null)
  const [showList, setShowList] = useState(false)
  const pointName = (id: string) => { const p = set.points.find(x => x.id === id); return p ? `${p.lesson} ${p.short}` : id }
  const mk = (m?: 'o' | 'tri' | 'x') => (m === 'o' ? '○' : m === 'tri' ? '△' : m === 'x' ? '✕' : '—')

  return (
    <div className="rounded-2xl border border-line bg-white p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-black">{set.short}</h3>
        {fin.conquered && <span className="rounded-full bg-amber px-2.5 py-1 text-xs font-black text-white">🏆 정복</span>}
        <span className="rounded-full bg-pine-soft px-2.5 py-1 text-xs font-black text-pine-dark">스테이지 {stages.filter(s => s.cleared).length}/{stages.length}</span>
        <span className="rounded-full bg-paper2 px-2.5 py-1 text-xs font-bold text-ink2">★★★ {sum.mastered}/{sum.total}</span>
        <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${sum.review ? 'bg-amber-soft text-amber' : 'bg-paper2 text-ink2'}`}>오늘 복습 {sum.review}</span>
        <span className="text-xs text-ink2">최종 확인 {fin.last ? `${fin.last.day.slice(5)} ${fin.last.right}/${fin.last.total}` : fin.unlocked ? '열림·아직 안 함' : '잠김'} · 마지막 {sum.lastDay ?? '기록 없음'}{sum.todayCount ? ` · 오늘 ${sum.todayCount}단계` : ''}</span>
        <div className="grow" />
        <button onClick={() => setShowList(v => !v)} className="rounded-lg border border-line px-3 py-1.5 text-xs font-bold text-ink2 hover:border-pine">
          {showList ? '진행표 보기' : '📄 문장 목록 펼치기'}
        </button>
      </div>
      <p className="mt-1 text-[11px] text-ink2">{set.desc}</p>

      {showList ? (
        <ol className="mt-3 grid gap-2">
          {set.items.map((it, i) => (
            <li key={it.id} className="rounded-xl border border-line p-3 text-sm">
              <div className="flex flex-wrap items-center gap-1.5">
                <b className="text-xs text-ink2">{i + 1}. {it.src}</b>
                {it.points.map(p => <span key={p} className="rounded bg-pine-soft px-1.5 py-0.5 text-[11px] font-bold text-pine-dark">{pointName(p)}</span>)}
              </div>
              <div className="mt-1 leading-relaxed"><Hl item={it} /></div>
              <div className="mt-0.5 text-xs text-ink2">{it.ko}</div>
              <div className="mt-1 text-xs text-pine-dark">💡 {it.note}</div>
            </li>
          ))}
          <li className="text-[11px] text-ink2">출처: {set.sources.join(' · ')}</li>
        </ol>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-ink2">
                <th className="py-1.5 pr-2">단계</th><th className="pr-2">문장</th><th className="pr-2">문법</th><th className="pr-2">별</th>
                <th className="pr-2">최근 쓰기</th><th className="pr-2">다음 복습</th>
              </tr>
            </thead>
            <tbody>
              {stages.flatMap(s => s.items.map((it, k) => {
                const p = prog[it.id]
                const due = queue.includes(it)
                return (
                  <Fragment key={it.id}>
                    <tr onClick={() => setOpen(o => (o === it.id ? null : it.id))}
                      className={`cursor-pointer border-b border-line/60 hover:bg-paper2/50 ${due ? 'bg-amber-soft/30' : ''}`}>
                      <td className="py-1.5 pr-2 text-xs text-ink2">{k === 0 ? `${s.cleared ? '✓' : s.unlocked ? '▶' : '🔒'} ${s.no}` : ''}</td>
                      <td className="pr-2 font-bold">{it.src.replace(/^\d{4}년 \d+월 고\d /, '').replace(' · ', ' ')}</td>
                      <td className="pr-2 text-xs text-ink2">{it.points.map(pointName).join(' · ')}</td>
                      <td className="pr-2">{p.stars.map((x, i) => <span key={i} className={x ? 'text-amber' : 'text-line'}>★</span>)}</td>
                      <td className="pr-2">{mk(p.lastWrite?.mark)}{p.lastWrite ? <span className="ml-1 text-xs text-ink2">{p.lastWrite.day.slice(5)}</span> : null}</td>
                      <td className={`pr-2 text-xs ${due ? 'font-black text-amber' : 'text-ink2'}`}>{p.dueDay ? (due ? '오늘' : p.dueDay.slice(5)) : '—'}</td>
                    </tr>
                    {open === it.id && (
                      <tr className="border-b border-line/60 bg-paper2/40">
                        <td colSpan={6} className="px-2 py-2 text-xs leading-relaxed">
                          <div><Hl item={it} /></div>
                          <div className="text-ink2">{it.ko}</div>
                          {p.lastWrite?.typed && <div className="mt-1">학생이 쓴 답: <b className={p.lastWrite.mark === 'o' ? 'text-pine-dark' : 'text-clay'}>{p.lastWrite.typed}</b></div>}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              }))}
            </tbody>
          </table>
          <p className="mt-2 text-[11px] text-ink2">스테이지 통과 = 그 스테이지 문장의 쓰기를 다 한 번씩 맞힘. ★ = 빈칸 실수 없이 · 배열 실수 없이 · 쓰기 한 번에. 쓰기 ○ 한 번에 / △ 두 번째·힌트 / ✕ 틀림 — 틀리면 다음 날, 맞히면 1·2·4·7일 뒤 복습.</p>
        </div>
      )}
    </div>
  )
}

function Hl({ item }: { item: SentItem }) {
  const keys = keyIndexes(item)
  return <>{tokenize(item.en).map((x, i) => <span key={i}><span className={keys.has(i) ? 'rounded bg-amber-soft px-0.5 font-bold' : ''}>{x.t}</span>{x.sp ? ' ' : ''}</span>)}</>
}
