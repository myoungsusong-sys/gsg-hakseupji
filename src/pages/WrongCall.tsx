import { useEffect, useState } from 'react'
import MathText from '../components/MathText'
import { isImgAnswer } from '../components/student/AnswerInput'
import { CALL_SUBJECTS, askNotify, entryKey, inPlace, isHerePlace, markHelpDone, setChecked, setPlace, setPlaceStudents, subjectOf, useWrongCalls } from '../lib/wrongCall'
import type { WrongEntry } from '../lib/wrongFeed'
import { alertKeys, alertTypes, helpMessage, hm as hm2, useHelpCalls } from '../lib/helpCall'
import { useAuth } from '../lib/auth'
import { useStore } from '../lib/store'

/**
 * 🆘 틀린 문제 — 학생 불러 설명하기 (2026-12-01 명수쌤 «박성우 선생님한테 학생별 틀린 문제와 해설이 알림으로»
 *   · «학생 불러서 수학·과학은 다 설명을 할 수 있게 체크리스트»)
 * 오늘 승강제에서 틀린 문제를 학생별로 모아 문제·정답·해설을 보여 주고, 수학·과학은 «설명함»을 눌러 지운다.
 */
const FLOOR = ['개념', '기본', '표준', '심화', '최상']
const hm = (iso: string) => { const d = new Date(iso); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}` }

function Rich({ text, small }: { text: string; small?: boolean }) {
  if (isImgAnswer(text)) return <img src={text} alt="" className={small ? 'max-h-10' : 'max-w-full rounded border border-line'} />
  return <div className="whitespace-pre-wrap"><MathText text={text} /></div>
}

export function Item({ sid, e, done, onToggle }: { sid: string; e: WrongEntry; done?: { at: string }; onToggle?: (on: boolean) => void }) {
  const [open, setOpen] = useState(false)
  const [bad, setBad] = useState(false)
  return (
    <div className={`rounded-xl border p-3 ${done ? 'border-line bg-paper2/60 opacity-70' : 'border-red-300 bg-white'}`} data-key={entryKey(sid, e)}>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {onToggle && (
          <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-pine px-2 py-1 font-black text-pine-dark">
            <input type="checkbox" className="h-5 w-5 accent-pine" checked={!!done} onChange={(ev) => onToggle(ev.target.checked)} />
            {done ? `설명함 ${hm(done.at)}` : '불러서 설명함'}
          </label>
        )}
        <b className="text-ink">{e.typeName}</b>
        <span className="rounded bg-paper2 px-1.5 text-[11px] text-ink2">{FLOOR[e.floor] ?? e.floor}</span>
        <span className="text-[11px] text-ink2">{subjectOf(e.course)} · {hm(e.at)} 틀림</span>
        {e.needsTeacher && <span className="rounded bg-red-600 px-1.5 text-[11px] font-bold text-paper">같은 유형 3번 막힘</span>}
        <div className="grow" />
        <button type="button" onClick={() => setOpen((o) => !o)} className="rounded-lg border border-line px-2 py-1 text-xs font-bold text-ink2 hover:bg-paper2">
          {open ? '접기' : '문제·해설 보기'}
        </button>
      </div>
      {open && (
        <div className="mt-2 grid gap-2 text-sm">
          {e.imageUrl && !bad && <img src={e.imageUrl} alt="문제" onError={() => setBad(true)} className="max-w-full rounded border border-line" />}
          {e.imageUrl && bad && (
            // 12/01 박성우 선생님 «문제가 안 나오는 것이 있음» — 그림이 안 열리면 주소를 보이고 학생 화면으로 바로 가게
            <div className="rounded-lg border border-red-300 bg-red-50 p-2 text-xs text-ink2">
              문제 그림을 불러오지 못했습니다.{' '}
              <a href={`#/prep/mastery?student=${encodeURIComponent(sid)}`} className="font-bold text-pine-dark underline">학생 승강제 화면에서 보기</a>
              <div className="mt-1 break-all text-[10px]">{e.imageUrl.startsWith('data:') ? '(앱 안 그림)' : e.imageUrl}</div>
            </div>
          )}
          {e.body && <Rich text={e.body} />}
          {e.choices?.length ? <ol className="ml-1 grid gap-0.5">{e.choices.map((c, i) => <li key={i} className="flex gap-1"><span>{'①②③④⑤'[i]}</span><MathText text={c} /></li>)}</ol> : null}
          <div className="flex items-center gap-1"><b className="text-pine-dark">정답</b>{e.answer ? <Rich text={e.answer} small /> : <span className="text-ink2">없음</span>}</div>
          <div className="rounded-lg bg-pine-soft/30 p-2"><b className="text-pine-dark">해설</b>{e.solution ? <Rich text={e.solution} /> : <p className="text-ink2">이 문항은 해설이 없습니다.</p>}</div>
        </div>
      )}
    </div>
  )
}

export default function WrongCall() {
  const { rows, checks, todo, places, placeStudents } = useWrongCalls()
  const { students } = useStore()
  const [pick, setPick] = useState<Set<string> | null>(null)   // 경남 학생 고르는 중
  const [q, setQ] = useState('')
  const [here, setHere] = useState<boolean | null>(null)
  useEffect(() => { void isHerePlace().then(setHere) }, [places])
  const help = useHelpCalls()
  const { email } = useAuth()
  const [only, setOnly] = useState<'설명' | '전체'>('설명')
  const [hideDone, setHideDone] = useState(false)
  const [perm, setPerm] = useState(typeof Notification === 'undefined' ? 'unsupported' : Notification.permission)

  return (
    <div className="mx-auto max-w-[960px] p-4">
      <h1 className="text-xl font-black text-ink">🆘 틀린 문제 — 학생 불러 설명하기</h1>
      <p className="mt-1 text-sm text-ink2">
        오늘 승강제에서 학생이 틀린 문제가 바로 여기에 뜹니다(20초마다 새로 읽음, 새 오답이면 딩동). 수학·과학은 학생을 불러 설명한 뒤 <b>«불러서 설명함»</b>을 눌러 주세요.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span className="rounded-lg bg-red-600 px-3 py-1.5 text-sm font-black text-paper">설명할 문제 {todo}개 남음</span>
        <div className="flex overflow-hidden rounded-lg border border-line text-sm">
          {(['설명', '전체'] as const).map((k, i) => (
            <button key={k} type="button" onClick={() => setOnly(k)} aria-pressed={only === k}
              className={`${i ? 'border-l border-line ' : ''}px-3 py-1.5 font-bold ${only === k ? 'bg-pine text-paper' : 'bg-white text-ink2'}`}>
              {k === '설명' ? '수학·과학만' : '모든 과목'}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-1 text-sm text-ink2"><input type="checkbox" checked={hideDone} onChange={(e) => setHideDone(e.target.checked)} /> 설명한 것 숨기기</label>
        {perm !== 'granted' && perm !== 'unsupported' && (
          <button type="button" onClick={async () => setPerm(await askNotify())} className="rounded-lg border border-pine px-3 py-1.5 text-sm font-bold text-pine-dark">
            🔔 이 기기에 알림 켜기
          </button>
        )}
        {perm === 'granted' && <span className="text-xs text-pine-dark">🔔 이 기기 알림 켜짐</span>}
      </div>

      {/* 🏫 경남 학생만 (2026-12-06 명수쌤 «경남에서 로그인한 학생들만 박성우선생님이 설명» · «경남학생들이 누구인지 물어보면 되잖아») */}
      <div className="mt-3 rounded-xl border border-line bg-paper2/50 px-3 py-2 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <b>🏫 경남 학생만</b>
          {placeStudents.length > 0
            ? <span className="text-ink2">경남 학생 <b className="text-ink">{placeStudents.length}명</b>만 알리고 설명합니다 — {placeStudents.map((id) => students.find((x) => x.id === id)?.name ?? id).join(', ')}</span>
            : places > 0
              ? <span className="text-ink2">경남 인터넷 {places}곳 등록 — 경남에서 푼 학생의 틀린 문제만 알립니다.{here !== null && <> 이 기기는 <b className={here ? 'text-pine-dark' : 'text-clay'}>{here ? '경남' : '경남 밖'}</b>입니다.</>}</span>
              : <span className="text-clay">아직 경남 학생을 정하지 않아 모든 학생을 알립니다.</span>}
          <div className="grow" />
          <button type="button" onClick={() => setPick(pick ? null : new Set(placeStudents))} className="rounded-lg border border-pine px-2.5 py-1 text-xs font-bold text-pine-dark">{pick ? '닫기' : '경남 학생 고르기'}</button>
          {!placeStudents.length && !here && <button type="button" onClick={async () => { await setPlace('add'); setHere(await isHerePlace()) }} className="rounded-lg border border-line px-2.5 py-1 text-xs text-ink2">이 기기 위치를 경남으로 등록</button>}
          {!placeStudents.length && places > 0 && <button type="button" onClick={() => { if (confirm('경남 인터넷 등록을 모두 지울까요?')) void setPlace('clear') }} className="rounded-lg border border-line px-2.5 py-1 text-xs text-ink2">경남 인터넷 등록 지우기</button>}
        </div>
        {pick && (
          <div className="mt-2 rounded-lg border border-line bg-white p-2">
            <div className="flex flex-wrap items-center gap-2">
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="이름·학년·반 찾기" className="rounded-lg border border-line px-2 py-1 text-sm" />
              <span className="text-xs text-ink2">{pick.size}명 고름</span>
              <div className="grow" />
              <button type="button" onClick={async () => { await setPlaceStudents([...pick]); setPick(null) }} className="rounded-lg bg-pine px-3 py-1 text-sm font-black text-paper">저장</button>
            </div>
            <div className="mt-2 grid max-h-72 grid-cols-2 gap-1 overflow-y-auto sm:grid-cols-4">
              {students.filter((x) => x.active && (!q || `${x.name} ${x.grade} ${x.klass ?? ''}`.includes(q))).sort((a, b) => a.name.localeCompare(b.name, 'ko')).map((x) => (
                <label key={x.id} className={`flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 ${pick.has(x.id) ? 'bg-pine-soft/50 font-bold' : 'hover:bg-paper2'}`}>
                  <input type="checkbox" className="accent-pine" checked={pick.has(x.id)} onChange={(e) => { const n = new Set(pick); if (e.target.checked) n.add(x.id); else n.delete(x.id); setPick(n) }} />
                  {x.name} <span className="text-[11px] text-ink2">{x.grade}{x.klass ? ` · ${x.klass}` : ''}</span>
                </label>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 🚨 30분마다 도움 요청 — 오늘 울린 것과 «설명 완료» 기록 (2026-12-06) */}
      <section className="mt-4 rounded-2xl border border-red-200 bg-red-50/40 p-3">
        <h2 className="text-base font-black text-red-700">🚨 도움 요청 — 30분마다 (오늘 {help.alerts.length}번 · 설명 완료 {help.alerts.length - help.open.length}번)</h2>
        <p className="mt-0.5 text-xs text-ink2">등원 시각(없으면 처음 틀린 시각)부터 30분마다, 그 사이 수학·과학 틀린 문제가 있으면 사이렌과 음성으로 알립니다. 설명을 마치면 «설명 완료»를 눌러 주세요 — 학부모 보고서에 들어갑니다.</p>
        {help.alerts.length === 0 ? <p className="mt-2 text-sm text-ink2">오늘은 아직 도움 요청이 없습니다.</p> : (
          <ul className="mt-2 grid gap-1.5">
            {help.alerts.map((a) => {
              const d = help.helpDone[a.id]
              return (
                <li key={a.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-white px-3 py-2 text-sm">
                  <b className={d ? 'text-ink2' : 'text-red-700'}>{d ? '✅' : '🚨'} {helpMessage(a.name || a.studentId, help.teacherName)}</b>
                  <span className="text-xs text-ink2">{hm2(a.from)}~{hm2(a.to)} · 틀린 {a.entries.length}문제 · {alertTypes(a).slice(0, 3).join(', ')}</span>
                  <div className="grow" />
                  {d ? <span className="text-xs font-bold text-pine-dark">설명 완료 {hm2(d.at)}{d.by ? ` · ${d.by}` : ''}</span> : (
                    <button type="button" onClick={() => markHelpDone(a.id, { by: help.teacherName || email || undefined, studentId: a.studentId, from: a.from, to: a.to, keys: alertKeys(a), types: alertTypes(a) })}
                      className="rounded-lg bg-pine px-3 py-1 text-xs font-black text-paper">✅ 설명 완료</button>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {rows.length === 0 && <p className="mt-6 text-sm text-ink2">오늘은 아직 틀린 문제가 없습니다.</p>}
      <div className="mt-4 grid gap-4">
        {rows.map((r) => {
          const es = [...r.entries].reverse().filter((e) => inPlace(e, r.studentId) && (only === '전체' || CALL_SUBJECTS.includes(subjectOf(e.course))))
            .filter((e) => !hideDone || !checks[entryKey(r.studentId, e)])
          if (!es.length) return null
          const left = es.filter((e) => CALL_SUBJECTS.includes(subjectOf(e.course)) && !checks[entryKey(r.studentId, e)]).length
          return (
            <section key={r.studentId} className="rounded-2xl border border-line bg-paper p-3">
              <h2 className="flex items-center gap-2 text-base font-black text-ink">
                👤 {r.name || r.studentId}
                <span className="text-xs font-bold text-ink2">틀린 {es.length}문제</span>
                {left > 0 ? <span className="rounded bg-red-600 px-1.5 text-xs text-paper">설명 {left}개 남음</span> : <span className="rounded bg-pine px-1.5 text-xs text-paper">설명 다 함</span>}
              </h2>
              <div className="mt-2 grid gap-2">
                {es.map((e) => {
                  const k = entryKey(r.studentId, e)
                  const call = CALL_SUBJECTS.includes(subjectOf(e.course))
                  return <Item key={k} sid={r.studentId} e={e} done={checks[k]} onToggle={call ? (on) => setChecked(k, on) : undefined} />
                })}
              </div>
            </section>
          )
        })}
      </div>
    </div>
  )
}
