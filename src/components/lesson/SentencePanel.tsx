import { Fragment, useMemo, useState } from 'react'
import { useStore } from '../../lib/store'
import { todayKey } from '../../lib/dates'
import {
  SENT_SETS, isAutoAssigned, keyIndexes, sentProgress, sentReviewQueue, sentSummary, sentWorkbookOf, tokenize,
  type SentItem, type SentSet,
} from '../../lib/sentences'
import type { Student } from '../../types'

// ── 🧠 영어문장 (수업 > 학생 탭, 영어) ───────────────────────────────────────
//
// 명수쌤 2026-11-29 «영어 서술형대비 문장들 암기를 쉽게 할 수 있는 프로그램»
//   · 문장 묶음을 학생에게 내준다(Student.sentSets). 묶음의 forNames 에 이름이 있으면 저절로 배정돼 있다.
//   · 학생앱 «영어문장» 기록(평범한 Grading)을 읽어 문장별 별·쓰기 결과·다음 복습 날을 보여 준다.
//   · 문장 목록(영어·해석·본문 문법)은 여기서 펼쳐 본다.

export default function SentencePanel({ student }: { student: Student }) {
  const { gradings, workbooks, updateStudent } = useStore()
  const mine = useMemo(() => gradings.filter(g => g.studentId === student.id), [gradings, student.id])
  const chosen = student.sentSets ?? []
  const toggle = (id: string) =>
    updateStudent(student.id, { sentSets: chosen.includes(id) ? chosen.filter(x => x !== id) : [...chosen, id] })

  return (
    <div className="grid gap-4">
      <div className="rounded-2xl border border-line bg-white p-5">
        <div className="flex flex-wrap items-baseline gap-2">
          <h2 className="font-black">🧠 영어 문장 외우기</h2>
          <span className="text-xs text-ink2">서술형 대비 · 학생앱 «영어문장» — 👀 보고 듣기 → 🧩 빈칸 → 🔀 배열 → ✍️ 통째로 쓰기, 틀린 쓰기는 다음 날 복습</span>
        </div>
        <div className="mt-3 grid gap-2">
          {SENT_SETS.map(set => {
            const auto = isAutoAssigned(student, set)
            const on = chosen.includes(set.id) || auto
            return (
              <label key={set.id} className={`flex items-start gap-3 rounded-xl border p-3 ${on ? 'border-pine bg-pine-soft/40' : 'border-line'}`}>
                <input type="checkbox" className="mt-1" checked={on} disabled={auto} onChange={() => toggle(set.id)} />
                <div className="min-w-0">
                  <div className="text-sm font-black">{set.title}</div>
                  <div className="mt-0.5 text-xs text-ink2">{set.grade} · {set.book} · {set.items.length}문장 — {set.desc}</div>
                  {auto && <div className="mt-1 text-xs font-bold text-pine-dark">📌 «{student.name}» 학생 시험범위로 저절로 배정된 묶음이에요</div>}
                </div>
              </label>
            )
          })}
        </div>
      </div>
      {SENT_SETS.filter(s => chosen.includes(s.id) || isAutoAssigned(student, s)).map(set => (
        <SetProgress key={set.id} set={set} student={student} gradings={mine}
          workbookId={sentWorkbookOf(workbooks, student.id, set)?.id} />
      ))}
    </div>
  )
}

function SetProgress({ set, gradings, workbookId }: { set: SentSet; student: Student; gradings: ReturnType<typeof useStore>['gradings']; workbookId?: string }) {
  const today = todayKey()
  const prog = useMemo(() => sentProgress(set, gradings, workbookId), [set, gradings, workbookId])
  const sum = sentSummary(set, prog, gradings, workbookId, today)
  const queue = sentReviewQueue(set, prog, today)
  const [open, setOpen] = useState<string | null>(null)
  const [showList, setShowList] = useState(false)
  const pointName = (id: string) => { const p = set.points.find(x => x.id === id); return p ? `${p.lesson} ${p.short}` : id }
  const mk = (m?: 'o' | 'tri' | 'x') => (m === 'o' ? '○' : m === 'tri' ? '△' : m === 'x' ? '✕' : '—')

  return (
    <div className="rounded-2xl border border-line bg-white p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-black">{set.short}</h3>
        <span className="rounded-full bg-pine-soft px-2.5 py-1 text-xs font-black text-pine-dark">★★★ {sum.mastered}/{sum.total}</span>
        <span className="rounded-full bg-paper2 px-2.5 py-1 text-xs font-bold text-ink2">도전 {sum.played}</span>
        <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${sum.review ? 'bg-amber-soft text-amber' : 'bg-paper2 text-ink2'}`}>오늘 복습 {sum.review}</span>
        <span className="text-xs text-ink2">Lv.{sum.level} · XP {sum.xp} · 마지막 {sum.lastDay ?? '기록 없음'}{sum.todayCount ? ` · 오늘 ${sum.todayCount}단계` : ''}</span>
        <div className="grow" />
        <button onClick={() => setShowList(v => !v)} className="rounded-lg border border-line px-3 py-1.5 text-xs font-bold text-ink2 hover:border-pine">
          {showList ? '진행표 보기' : '📄 문장 목록 펼치기'}
        </button>
      </div>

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
                <th className="py-1.5 pr-2">문장</th><th className="pr-2">본문 문법</th><th className="pr-2">별</th>
                <th className="pr-2">최근 쓰기</th><th className="pr-2">다음 복습</th>
              </tr>
            </thead>
            <tbody>
              {set.items.map(it => {
                const p = prog[it.id]
                const due = queue.includes(it)
                return (
                  <Fragment key={it.id}>
                    <tr onClick={() => setOpen(o => (o === it.id ? null : it.id))}
                      className={`cursor-pointer border-b border-line/60 hover:bg-paper2/50 ${due ? 'bg-amber-soft/30' : ''}`}>
                      <td className="py-1.5 pr-2 font-bold">{it.src.replace(/^2025년 10월 고1 /, '').replace(' · ', ' ')}</td>
                      <td className="pr-2 text-xs text-ink2">{it.points.map(pointName).join(' · ')}</td>
                      <td className="pr-2">{p.stars.map((x, i) => <span key={i} className={x ? 'text-amber' : 'text-line'}>★</span>)}</td>
                      <td className="pr-2">{mk(p.lastWrite?.mark)}{p.lastWrite ? <span className="ml-1 text-xs text-ink2">{p.lastWrite.day.slice(5)}</span> : null}</td>
                      <td className={`pr-2 text-xs ${due ? 'font-black text-amber' : 'text-ink2'}`}>{p.dueDay ? (due ? '오늘' : p.dueDay.slice(5)) : '—'}</td>
                    </tr>
                    {open === it.id && (
                      <tr className="border-b border-line/60 bg-paper2/40">
                        <td colSpan={5} className="px-2 py-2 text-xs leading-relaxed">
                          <div><Hl item={it} /></div>
                          <div className="text-ink2">{it.ko}</div>
                          {p.lastWrite?.typed && <div className="mt-1">학생이 쓴 답: <b className={p.lastWrite.mark === 'o' ? 'text-pine-dark' : 'text-clay'}>{p.lastWrite.typed}</b></div>}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
          <p className="mt-2 text-[11px] text-ink2">★ = 빈칸 실수 없이 · 배열 실수 없이 · 쓰기 한 번에 힌트 없이. 쓰기 ○ 한 번에 / △ 두 번째·힌트 / ✕ 틀림 — 틀리면 다음 날, 맞히면 1·2·4·7일 뒤 복습.</p>
        </div>
      )}
    </div>
  )
}

function Hl({ item }: { item: SentItem }) {
  const keys = keyIndexes(item)
  return <>{tokenize(item.en).map((x, i) => <span key={i}><span className={keys.has(i) ? 'rounded bg-amber-soft px-0.5 font-bold' : ''}>{x.t}</span>{x.sp ? ' ' : ''}</span>)}</>
}
