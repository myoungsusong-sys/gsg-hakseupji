import { reportGradings, confirmedOnly, pendingCount } from '../../lib/reportFeed'
import { useEffect, useMemo, useRef, useState } from 'react'
import PeriodReport from './PeriodReport'
import { toBlob } from 'html-to-image'
import type { Attitude, DailyNote, Grading, SavedReport, Student } from '../../types'
import { ATTITUDE_TAGS } from '../../types'
import { useStore } from '../../lib/store'
import { helpReportLines, loadHelpSummary, type HelpSummary } from '../../lib/helpCall'
import { brandFor, DEFAULT_ACADEMY } from '../../lib/brand'
import { SUBJECTS, useSubject, subjectOfGrading, subjectOfWorkbook, type Subject } from '../../lib/subject'
import { SUPABASE_ON, authHeaders, supabase } from '../../lib/supabase'
import { dateKey, monthKey, todayKey, krDateLabel, nextClassDate } from '../../lib/dates'
import { resultTypeId } from '../../lib/drill'
import { typeName, typeUnitName, subjectOfType } from '../../data/curriculum'
import { soloSummary } from '../../lib/mastery'

// ── 수업 > 보고서: 일일 보고지 + 월간 보고서 (즉석 실시간 생성 + 저장 목록 레이어) ──────────

type Mode = 'daily' | 'monthly' | 'period'

const KIND_LABEL = { daily: '일일 보고지', monthly: '월간 보고서', analysis: '유형분석 보고서' } as const

export default function ReportPanel({ student }: { student: Student }) {
  const { savedReports, removeSavedReport } = useStore()
  const [mode, setMode] = useState<Mode>('daily')
  // 보고서 과목 — 수학·과학 보고서는 서로 완전히 별개다(집계·코멘트·저장 목록 전부 분리).
  // 헤더 전역 스위처와 연동 — 여기서 바꾸면 헤더도 같이 바뀌고, 헤더에서 바꾸면 보고서도 따라온다.
  const [subject, setSubject] = useSubject()
  const [q, setQ] = useState('')                               // 보고서명 검색
  const [listOpen, setListOpen] = useState(false)              // 저장 목록 섹션
  const [load, setLoad] = useState<{ mode: Mode; period: string; n: number } | null>(null)  // 저장 보고서 열기

  const subjectOfReport = (r: SavedReport): Subject => r.subject ?? '수학'   // 레거시 저장분 = 수학
  const subjectReports = useMemo(
    () => savedReports.filter(r => r.studentId === student.id && subjectOfReport(r) === subject),
    [savedReports, student.id, subject],
  )
  const myReports = useMemo(
    () => subjectReports.filter(r => !q.trim() || r.name.includes(q.trim())),
    [subjectReports, q],
  )

  function openSaved(r: SavedReport) {
    if (r.kind === 'analysis') { alert('유형분석 보고서는 수업 > 유형분석 탭의 [보고서 내역]에서 확인하세요.'); return }
    setMode(r.kind as Mode)
    setLoad(prev => ({ mode: r.kind as Mode, period: r.period, n: (prev?.n ?? 0) + 1 }))
  }

  return (
    <div>
      <div className="no-print mb-5 flex flex-wrap items-center gap-3">
        <div className="flex w-fit rounded-xl border border-line bg-white p-1 text-sm font-bold">
          {([['daily', '일일 보고지'], ['monthly', '월간 보고서'], ['period', '학습 보고서(기간)']] as [Mode, string][]).map(([m, label]) => (
            <button key={m} onClick={() => setMode(m)}
              className={`rounded-lg px-4 py-1.5 ${mode === m ? 'bg-pine text-paper' : 'text-ink2 hover:text-ink'}`}>
              {label}
            </button>
          ))}
        </div>
        {/* 과목 — 수학 보고서와 과학 보고서를 따로 만든다. 헤더 스위처와 같은 값 (확장: lib/subject.ts SUBJECTS에 추가) */}
        <div className="flex w-fit rounded-xl border border-line bg-white p-1 text-sm font-bold"
          title="과목 — 채점 집계·선생님 한마디·저장 목록이 과목별로 따로 관리됩니다 (헤더 과목과 연동)">
          {SUBJECTS.map(s => (
            <button key={s} onClick={() => setSubject(s)}
              className={`rounded-lg px-4 py-1.5 ${subject === s ? 'bg-pine text-paper' : 'text-ink2 hover:text-ink'}`}>
              {s}
            </button>
          ))}
        </div>
        <div className="grow" />
        <input value={q} onChange={e => { setQ(e.target.value); if (e.target.value) setListOpen(true) }}
          placeholder="보고서명 검색" className="w-44 rounded-lg border border-line px-3 py-2 text-sm" />
        <button onClick={() => setListOpen(v => !v)}
          className={`rounded-lg border px-3 py-2 text-sm font-semibold ${listOpen ? 'border-pine bg-pine-soft/60 text-pine-dark' : 'border-line text-ink2 hover:text-ink'}`}>
          🗂 {subject} 저장 목록 ({subjectReports.length})
        </button>
      </div>

      {/* 저장된 보고서 목록 (이름·기간·종류·삭제 + 검색) */}
      {listOpen && (
        <div className="no-print mb-5 rounded-2xl border border-line bg-white p-4">
          {myReports.length === 0 ? (
            <p className="py-6 text-center text-sm text-ink2">
              {q ? '검색 결과가 없습니다.' : <>아직 만들어진 {subject} 보고서가 없습니다. 새로운 보고서를 만들어보세요. — 아래 [보고서 저장]을 누르면 이 목록에 쌓입니다.</>}
            </p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs text-ink2">
                  <th className="py-1.5">보고서명</th><th>종류</th><th>기간</th><th>생성일</th><th className="text-right">관리</th>
                </tr>
              </thead>
              <tbody>
                {myReports.map(r => (
                  <tr key={r.id} className="border-b border-line/50 last:border-0">
                    <td className="py-2 pr-2">
                      <button onClick={() => openSaved(r)} className="text-left font-bold hover:text-pine hover:underline">
                        {r.name}
                      </button>
                    </td>
                    <td className="py-2 text-xs text-ink2">{KIND_LABEL[r.kind]}</td>
                    <td className="py-2 text-xs text-ink2">{r.period}</td>
                    <td className="py-2 text-xs text-ink2">{dateKey(r.createdAt).slice(2).replace(/-/g, '.')} 생성</td>
                    <td className="py-2 text-right">
                      <button onClick={() => { if (confirm(`'${r.name}' 보고서를 삭제할까요?`)) removeSavedReport(r.id) }}
                        className="rounded-lg border border-line px-2.5 py-1 text-xs font-semibold text-clay hover:bg-red-50">삭제</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* key에 과목 포함 — 과목을 바꾸면 편집 중이던 코멘트가 남지 않도록 새로 마운트한다 */}
      {mode === 'period' ? <PeriodReport key={student.id} student={student} /> : mode === 'daily'
        ? <DailyReport key={`${student.id}-${subject}-${load?.n ?? 0}`} student={student} subject={subject}
            initialDate={load?.mode === 'daily' ? load.period : undefined} />
        : <MonthlyReport key={`${student.id}-${subject}-${load?.n ?? 0}`} student={student} subject={subject}
            initialMonth={load?.mode === 'monthly' ? load.period : undefined} />}
    </div>
  )
}

// ── 공용 집계 ──────────────────────────────


function pct(correct: number, total: number): number {
  return total ? Math.round(correct / total * 100) : 0
}

function isBook(g: Grading): boolean {
  return (g.source ?? '교재') === '교재'   // source 없으면 교재 (구버전 데이터 호환)
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = filename; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 4000)
}

async function copyText(text: string, done: () => void) {
  try {
    await navigator.clipboard.writeText(text)
    done()
  } catch {
    alert('복사 실패 — 아래 미리보기 텍스트를 길게 눌러 직접 복사하세요.')
  }
}

// ── 일일 보고지 (하원 시 학부모 단톡방 피드백) ──────────────────────────────

/** 문자열 → 안정적인 해시. 같은 입력이면 늘 같은 값이라 같은 날 다시 열어도 문장이 안 바뀐다. */
function hash(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) }
  return h >>> 0
}

// 오늘 수업 태도 — 버튼 라벨 (저장값은 영문 키, 화면·AI 자료엔 이 말로 나간다)
const FOCUS_LABEL = { good: '좋았음', ok: '보통', low: '흐트러짐' } as const
const HW_LABEL = { done: '해 옴', partial: '일부', none: '못 해 옴' } as const

function DailyReport({ student, subject, initialDate }: { student: Student; subject: Subject; initialDate?: string }) {
  const { gradings, workbooks, worksheets, wbItems, dailyNotes, lecturePlans, saveDailyNote, addSavedReport, academyProfile, masteries } = useStore()
  // 브랜드는 보고서 과목 기준 (헤더 전역 과목이 아니라) — 과학 보고서엔 '깊은생각과학'
  const brand = brandFor(academyProfile.academyName?.trim() || DEFAULT_ACADEMY, subject)
  const [date, setDate] = useState(initialDate ?? todayKey())

  // 🪜 오늘 승강제 (2026-10-06 명수쌤 「승강제를 학생들이 풀면 그날 결과를 과목별로 학부모한테 카톡으로」)
  //    그동안 학부모 보고서는 채점 기록(교재·학습지)만 담았다 — 학생이 승강제를 아무리 풀어도 한 줄도 안 나갔다.
  //    masteries 는 `<학생id>|<유형id>` 키에 MasteryState 를 담고, log 에 푼 기록이 시각과 함께 쌓인다.
  //    🔴 log 의 at 은 UTC ISO 라 앞 10자를 그냥 자르면 한국 새벽(0~9시) 기록이 전날로 샌다 → dateKey 로 **로컬 날짜**로 바꿔 센다.
  const ladders = useMemo(() => {
    const out: { name: string; from: number; to: number; solved: number; correct: number; mastered: boolean; stuck: boolean; soloN: number; soloOk: number }[] = []
    for (const [k, st] of Object.entries(masteries ?? {})) {
      const bar = k.indexOf('|')
      if (bar < 0 || k.slice(0, bar) !== student.id) continue
      const typeId = k.slice(bar + 1)
      if (subjectOfType(typeId) !== subject) continue          // 과목별 보고서 — 다른 과목 유형은 뺀다
      const today = (st?.log ?? []).filter(l => l?.at && dateKey(new Date(l.at)) === date)
      const solo = soloSummary(st, iso => dateKey(new Date(iso)) === date)   // 🧍 혼자 푼 문제 — 숙제 정답률과 따로
      if (!today.length && !solo.n) continue
      out.push({
        name: typeName(typeId) || typeId,
        from: today[0]?.floor ?? st.floor, to: st.floor, soloN: solo.n, soloOk: solo.ok,
        solved: today.length, correct: today.filter(l => l.correct).length,
        mastered: !!st.mastered, stuck: !!st.needsTeacher,
      })
    }
    // 많이 올라간 것 → 많이 푼 것 순서
    return out.sort((a, b) => (b.to - b.from) - (a.to - a.from) || b.solved - a.solved)
  }, [masteries, student.id, subject, date])

  // 저장분 → 화면 상태. 선생님 한마디·다음계획은 과목별(bySubject), 등하원·보강일은 과목 공용.
  // 레거시(bySubject 없음) 기록의 comment/nextPlan은 수학 값으로 읽는다.
  function noteState(n: DailyNote | undefined) {
    const by: Record<string, { comment: string; nextPlan: string; attitude?: Attitude }> = { ...(n?.bySubject ?? {}) }
    if (!by['수학']) by['수학'] = { comment: n?.comment ?? '', nextPlan: n?.nextPlan ?? '' }
    const cur = by[subject] ?? { comment: '', nextPlan: '' }
    return {
      comment: cur.comment, nextPlan: cur.nextPlan, attitude: cur.attitude ?? {}, bySubject: by,
      checkIn: n?.checkIn ?? '', checkOut: n?.checkOut ?? '', makeupDate: n?.makeupDate ?? '',
    }
  }
  const initial = noteState(dailyNotes.find(n => n.studentId === student.id && n.date === date))
  const [comment, setComment] = useState(initial.comment)
  const [nextPlan, setNextPlan] = useState(initial.nextPlan)
  // '없음' 표시값: 채점·발송 교사가 추가할 내용이 없을 때 한 번에 처리 → 보고서에서 해당 항목 생략(선생님 한마디는 기본문구도 표시 안 함)
  const isNone = (s: string) => s.trim() === '없음'
  const [checkIn, setCheckIn] = useState(initial.checkIn)       // 등원 시간 (체크해야 기록)
  const [checkOut, setCheckOut] = useState(initial.checkOut)     // 하원 시간
  const [makeupDate, setMakeupDate] = useState(initial.makeupDate) // 보강일 (있으면 다음수업 우선)
  const [attitude, setAttitude] = useState<Attitude>(initial.attitude) // 오늘 수업 태도 (누른 것만 AI 근거)
  // ⚠️ 태도 칩은 연달아 눌리는 게 정상이다(집중→숙제→태그). 상태를 클로저로 읽으면 같은 틱의
  // 앞 선택이 지워진다(실제로 겪었다 — 셋을 눌렀는데 마지막 하나만 남았다). 등·하원과 같은 ref 방식.
  const attitudeRef = useRef<Attitude>(initial.attitude)
  function patchAttitude(p: Partial<Attitude>) {
    const next: Attitude = { ...attitudeRef.current, ...p }
    for (const k of Object.keys(next) as (keyof Attitude)[]) if (next[k] === undefined) delete next[k]
    attitudeRef.current = next
    setAttitude(next)
    persist({ attitude: next })
  }
  const [copied, setCopied] = useState(false)
  // 같은 틱에 여러 필드를 저장해도(예: 등원·하원 연속 클릭) 스테일 클로저로 서로 덮어쓰지 않도록 ref로 최신값 동기 유지
  const noteRef = useRef(initial)

  // 날짜·학생·과목이 바뀌면 저장분 불러오기
  useEffect(() => {
    const s = noteState(dailyNotes.find(x => x.studentId === student.id && x.date === date))
    setComment(s.comment)
    setNextPlan(s.nextPlan)
    setCheckIn(s.checkIn)
    setCheckOut(s.checkOut)
    setMakeupDate(s.makeupDate)
    setAttitude(s.attitude)
    attitudeRef.current = s.attitude
    noteRef.current = s
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [student.id, date, subject])

  // 현재 값 전체를 하나의 노트로 저장 (ref 기준으로 병합 → 부분 저장 시 다른 필드·다른 과목이 지워지지 않음)
  function persist(patch: Partial<{ comment: string; nextPlan: string; checkIn: string; checkOut: string; makeupDate: string; attitude: Attitude }>) {
    const m = { ...noteRef.current, ...patch }
    // 태도는 비어 있으면(아무것도 안 누름) 저장하지 않는다 — '자료에 없음' 상태를 그대로 유지해야
    // AI 가 태도 이야기를 꺼내지 않는다.
    const at = m.attitude
    const hasAt = !!(at && (at.focus || at.homework || at.tags?.length || at.memo?.trim()))
    m.bySubject = {
      ...m.bySubject,
      [subject]: { comment: m.comment, nextPlan: m.nextPlan, ...(hasAt ? { attitude: at } : {}) },
    }
    noteRef.current = m
    saveDailyNote({
      studentId: student.id, date,
      // 레거시 최상위 필드에는 수학 값을 그대로 유지 — 옛 버전 앱·기존 기록과 호환
      comment: m.bySubject['수학']?.comment ?? '',
      nextPlan: m.bySubject['수학']?.nextPlan ?? '',
      bySubject: m.bySubject,
      checkIn: m.checkIn || undefined,
      checkOut: m.checkOut || undefined,
      makeupDate: m.makeupDate || undefined,
    })
  }

  // 다음 수업일 — 보강일이 있으면 우선(수업 변경), 없으면 수업 요일 기준 자동 계산
  const autoNext = useMemo(() => nextClassDate(date, student.classDays), [date, student.classDays])
  // 🔴 보강일이 보고서 날짜보다 **이전이면 다음 수업이 아니다** (2026-08-26 박성우 선생님 보고:
  //    8/26 리포트에 「다음 수업 8월 25일」이 떴다 — 어제가 다음 수업일 수는 없다).
  //    지나간 보강일은 버리고 요일 기준 자동 계산으로 돌아간다.
  const useMakeup = !!makeupDate && makeupDate > date
  const nextSession = useMakeup
    ? { key: makeupDate as string, label: krDateLabel(makeupDate as string), isMakeup: true }
    : autoNext ? { key: autoNext, label: krDateLabel(autoNext), isMakeup: false } : null

  const wbById = useMemo(() => new Map(workbooks.map(w => [w.id, w])), [workbooks])
  const wsById = useMemo(() => new Map(worksheets.map(w => [w.id, w])), [worksheets])

  // 진도표 연동 — 오늘/다음 수업일의 계획된 진도(교재·쪽·단원)
  // ★ 교재 과목으로 걸러야 한다 — 안 그러면 과학 보고서에 수학 진도표가 그대로 뜬다
  const myPlans = useMemo(
    () => lecturePlans.filter(p => p.studentId === student.id && subjectOfWorkbook(wbById.get(p.workbookId)) === subject),
    [lecturePlans, student.id, wbById, subject],
  )
  function planForDate(k: string | undefined): string {
    if (!k) return ''
    for (const p of myPlans) {
      const s = p.sessions.find(x => x.date === k)
      if (s) {
        const wbName = workbooks.find(w => w.id === p.workbookId)?.name ?? '교재'
        return `${wbName} ${s.pageFrom}~${s.pageTo}p${s.unit ? ` · ${s.unit}` : ''}`
      }
    }
    return ''
  }
  const todayPlanText = useMemo(() => planForDate(date), [myPlans, date, workbooks])
  const nextPlanText = useMemo(() => planForDate(nextSession?.key), [myPlans, nextSession, workbooks])

  // 등원/하원 체크 — 버튼을 눌러야 시간이 기록된다(안 누르면 보고서 미표시)
  function nowHM(): string {
    const d = new Date()
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  }
  function stampIn() { const t = checkIn ? '' : (student.arriveTime || autoAttend?.checkIn || nowHM()); setCheckIn(t); persist({ checkIn: t }) }
  function stampOut() { const t = checkOut ? '' : (student.leaveTime || autoAttend?.checkOut || nowHM()); setCheckOut(t); persist({ checkOut: t }) }

  // 학원관리앱 출결 자동 반영 — 학생에 mgmtId가 있으면 관리앱 키오스크 등하원을 불러온다(수동 체크가 우선).
  const [autoAttend, setAutoAttend] = useState<{ checkIn: string; checkOut: string; status: string; late: boolean } | null>(null)
  useEffect(() => {
    setAutoAttend(null)
    if (!SUPABASE_ON || !student.mgmtId) return
    let alive = true
    ;(async () => {
      try {
        const { data: sess } = await supabase!.auth.getSession()
        const token = sess.session?.access_token
        if (!token) return
        const r = await fetch(`/api/mgmt-attendance?mgmtId=${encodeURIComponent(student.mgmtId!)}&date=${date}`, { headers: { Authorization: `Bearer ${token}` } })
        if (!r.ok) return
        const d = await r.json().catch(() => ({}))
        if (alive && d.attendance) setAutoAttend(d.attendance)
      } catch { /* 무시 — 자동 반영 실패해도 수동 체크로 동작 */ }
    })()
    return () => { alive = false }
  }, [student.mgmtId, date])

  // 🚨 30분 도움 요청·설명 완료 (2026-12-06 명수쌤 «학부모한테 보낼 보고서에도 이 내용 반영») — lib/helpCall.ts
  const [help, setHelp] = useState<HelpSummary | null>(null)
  useEffect(() => {
    setHelp(null)
    if (!SUPABASE_ON) return
    let alive = true
    void loadHelpSummary(student.id, date, checkIn || undefined).then((h) => { if (alive) setHelp(h) })
    return () => { alive = false }
  }, [student.id, date, checkIn])
  const helpLines = helpReportLines(help)

  // 보고서에 쓰는 등원/하원 — 수동 체크 우선, 없으면 관리앱 자동값
  const effCheckIn = checkIn || autoAttend?.checkIn || ''
  const effCheckOut = checkOut || autoAttend?.checkOut || ''

  const itemMap = useMemo(() => new Map(wbItems.map(i => [i.id, i])), [wbItems])
  // ★ 현재 과목 것만 집계 — 안 거르면 같은 날 푼 다른 과목(수학) 교재·유형·단원이 과학 보고서에 섞여 나온다
  // 2026-11-23: 채점 기록 + 승강제 기록을 합치고, AI 채점 승인 대기 문항은 점수에서 빼서 «승인 대기»로 따로 센다
  const feed = useMemo(() => reportGradings(gradings, masteries, student.id), [gradings, masteries, student.id])
  const mineSubj = useMemo(
    () => feed.filter(g => g.studentId === student.id && subjectOfGrading(g, wbById, wsById, itemMap) === subject),
    [feed, student.id, subject, wbById, wsById, itemMap],
  )
  const myGradings = useMemo(() => confirmedOnly(mineSubj), [mineSubj])
  const dayGradings = useMemo(
    () => myGradings.filter(g => dateKey(g.date) === date),
    [myGradings, date],
  )
  // 오늘 승인 대기 문항(이 과목) — 선생님이 승인하면 위 점수에 들어온다
  const pendingToday = useMemo(() => pendingCount(mineSubj.filter(g => dateKey(g.date) === date)), [mineSubj, date])

  // 교재/학습지 분리 집계 — 같은 교재·학습지의 여러 채점(낱장)은 한 줄로 묶어 쪽 범위·점수 합산
  const bookRows = useMemo(() => {
    const m = new Map<string, { name: string; minP: number; maxP: number; total: number; correct: number; unknown: number }>()
    for (const g of dayGradings.filter(isBook)) {
      const name = workbooks.find(w => w.id === g.workbookId)?.name ?? '교재'
      const e = m.get(name) ?? { name, minP: Infinity, maxP: -Infinity, total: 0, correct: 0, unknown: 0 }
      if (g.pageFrom != null) { e.minP = Math.min(e.minP, g.pageFrom); e.maxP = Math.max(e.maxP, g.pageTo ?? g.pageFrom) }
      e.total += g.results.length
      e.correct += g.results.filter(r => r.correct).length
      e.unknown += g.results.filter(r => r.unknown).length
      m.set(name, e)
    }
    return [...m.values()].map(e => ({
      name: e.name, range: e.minP <= e.maxP ? `${e.minP}~${e.maxP}p` : '—',
      total: e.total, correct: e.correct, unknown: e.unknown, score: pct(e.correct, e.total),
    }))
  }, [dayGradings, workbooks])
  const sheetRows = useMemo(() => {
    const m = new Map<string, { name: string; total: number; correct: number; unknown: number }>()
    for (const g of dayGradings.filter(g => !isBook(g))) {
      const name = worksheets.find(w => w.id === g.worksheetId)?.title ?? g.title ?? '학습지'
      const e = m.get(name) ?? { name, total: 0, correct: 0, unknown: 0 }
      e.total += g.results.length
      e.correct += g.results.filter(r => r.correct).length
      e.unknown += g.results.filter(r => r.unknown).length
      m.set(name, e)
    }
    return [...m.values()].map(e => ({ name: e.name, range: '', total: e.total, correct: e.correct, unknown: e.unknown, score: pct(e.correct, e.total) }))
  }, [dayGradings, worksheets])
  // ── 🔎 "AI 보고서를 눌렀는데 아무 내용이 없다"의 원인을 화면이 스스로 말하게 한다 ──
  // 2026-08-13: 이현서 학생 보고서가 비어 있다는 문의. 확인해보니 그날 채점 기록이 0건이었고
  // AI 는 "없는 것은 지어내지 마라" 지시를 지켜 정직하게 짧게 쓴 것이었다. 고장이 아니었는데
  // 화면이 이유를 말해주지 않아 선생님이 원인을 알 수 없었다. 그래서 아래 진단을 붙인다.
  // 🔴 과목 필터를 특히 조심 — myGradings 는 **현재 과목만** 본다. 수학 화면에서 과학만 푼 날은
  //    "기록 없음"으로 보이지만 실제로는 다른 과목에 있다. 그 경우를 구분해 알려준다.
  const otherSubjectToday = useMemo(
    () => feed.filter(g => g.studentId === student.id && dateKey(g.date) === date
      && subjectOfGrading(g, wbById, wsById, itemMap) !== subject)
      .reduce((a, g) => a + g.results.length, 0),
    [feed, student.id, date, subject, wbById, wsById, itemMap],
  )
  const lastGradedDate = useMemo(() => {
    const ds = feed.filter(g => g.studentId === student.id).map(g => dateKey(g.date)).sort()
    return ds.length ? ds[ds.length - 1] : null
  }, [feed, student.id])

  const totalSolved = dayGradings.reduce((a, g) => a + g.results.length, 0)
  const totalCorrect = dayGradings.reduce((a, g) => a + g.results.filter(r => r.correct).length, 0)
  const totalUnknown = dayGradings.reduce((a, g) => a + g.results.filter(r => r.unknown).length, 0)
  const overall = pct(totalCorrect, totalSolved)

  // 내용 업그레이드: 지난 7일 평균 대비 + 연속 학습일
  const { weekAvg, weekDelta, streak } = useMemo(() => {
    const my = myGradings          // 현재 과목 기록만 (수학 학습일이 과학 연속일에 섞이지 않도록)
    const d0 = new Date(date + 'T00:00:00')
    // 지난 7일(오늘 제외) 평균 정답률
    let c = 0, t = 0
    for (const g of my) {
      const gd = new Date(dateKey(g.date) + 'T00:00:00')
      const diff = (d0.getTime() - gd.getTime()) / 86400000
      if (diff >= 1 && diff <= 7) { t += g.results.length; c += g.results.filter(r => r.correct).length }
    }
    const avg = t ? pct(c, t) : null
    // 연속 학습일 (오늘 포함해 과거로)
    const days = new Set(my.map(g => dateKey(g.date)))
    let s = 0
    for (let i = 0; i < 60; i++) {
      const k = dateKey(new Date(d0.getTime() - i * 86400000).toISOString())
      if (days.has(k)) s++
      else break
    }
    return { weekAvg: avg, weekDelta: avg == null || !totalSolved ? null : overall - avg, streak: s }
  }, [myGradings, date, overall, totalSolved])

  // 오늘 약했던 유형 (교재 itemId·학습지 typeId 모두 집계)
  const wrongTypes = useMemo(() => {
    const cnt = new Map<string, number>()
    for (const g of dayGradings)
      for (const r of g.results)
        if (!r.correct) {
          const t = resultTypeId(r, itemMap)
          if (t) cnt.set(t, (cnt.get(t) ?? 0) + 1)
        }
    return [...cnt.entries()].sort((a, b) => b[1] - a[1]).map(([t, n]) => ({ name: typeName(t), n }))
  }, [dayGradings, itemMap])

  // 오늘 수업 내용: 채점된 문항의 유형 → 단원(대·중단원) 단위로 집계
  const coveredUnits = useMemo(() => {
    const units = new Map<string, number>()   // "대단원 · 중단원" → 문항수
    const types = new Set<string>()
    for (const g of dayGradings)
      for (const r of g.results) {
        const t = resultTypeId(r, itemMap)
        if (!t) continue
        types.add(t)
        const raw = typeUnitName(t)
        if (raw) {
          const [big, mid] = raw.split(' · ')
          const label = !mid || big === mid ? big : raw   // 대단원=중단원이면 한 번만
          units.set(label, (units.get(label) ?? 0) + 1)
        }
      }
    return { units: [...units.entries()].sort((a, b) => b[1] - a[1]).map(([name, n]) => ({ name, n })), typeCount: types.size }
  }, [dayGradings, itemMap])

  // 오늘 만든 오답 드릴
  const drills = worksheets.filter(w =>
    !w.deletedAt && dateKey(w.createdAt) === date && w.title.startsWith(student.name) && w.tags.includes('오답')
    && (w.subject ?? '수학') === subject)

  const dateKr = date.replaceAll('-', '. ') + '.'

  // 학생앱에서 푼 기록에만 문항별 풀이 시간(sec)이 남는다 — 있을 때만 쓴다.
  // (선생님이 채점판에서 매긴 기록엔 시간이 없다. 없는데 '빨리 풀었다'는 식으로 쓰면 지어내기다)
  const solveMinutes = useMemo(() => {
    const sec = dayGradings.reduce((a, g) => a + g.results.reduce((b, r) => b + (r.sec ?? 0), 0), 0)
    return sec >= 60 ? Math.round(sec / 60) : 0
  }, [dayGradings])

  // 선생님이 체크한 태도를 한 줄 문장으로 (누른 것만). 비면 자료에 아예 안 넣는다.
  const attitudeText = useMemo(() => {
    const p: string[] = []
    if (attitude.focus) p.push(`집중 ${FOCUS_LABEL[attitude.focus]}`)
    if (attitude.homework) p.push(`숙제 ${HW_LABEL[attitude.homework]}`)
    if (attitude.tags?.length) p.push(attitude.tags.join(', '))
    if (attitude.memo?.trim()) p.push(`선생님 메모: ${attitude.memo.trim()}`)
    return p.join(' · ')
  }, [attitude])

  // 오늘 데이터를 AI에 넘길 컨텍스트 문자열
  const aiContext = useMemo(() => {
    const L: string[] = [`학생: ${student.name}${student.klass ? ` (${student.klass})` : ''} · ${dateKr}`]
    if (coveredUnits.units.length) L.push('오늘 수업 단원: ' + coveredUnits.units.slice(0, 5).map(u => `${u.name}(${u.n}문항)`).join(', '))
    for (const r of bookRows) L.push(`교재 ${r.name} ${r.range}: ${r.total}문항 중 ${r.correct}정답 (${r.score}점)${r.unknown ? ` 모름 ${r.unknown}` : ''}`)
    for (const r of sheetRows) L.push(`학습지 ${r.name}: ${r.total}문항 중 ${r.correct}정답 (${r.score}점)`)
    if (totalSolved) L.push(`오늘 합계: ${totalSolved}문항 중 ${totalCorrect}정답 (${overall}점)${totalUnknown ? ` 모름 ${totalUnknown}` : ''}`)
    if (weekAvg != null && weekDelta != null) L.push(`지난 7일 평균 ${weekAvg}점 대비 ${weekDelta >= 0 ? '+' : ''}${weekDelta}점`)
    if (streak >= 2) L.push(`연속 학습 ${streak}일째`)
    if (wrongTypes.length) L.push('오늘 취약 유형: ' + wrongTypes.slice(0, 3).map(t => t.name).join(', ') + (drills.length ? ' (오답 드릴 학습지 생성함)' : ''))
    if (solveMinutes) L.push(`푼 시간: 약 ${solveMinutes}분 (학생앱에 기록된 시간)`)
    // 태도는 **선생님이 직접 누른 것만** 들어간다. 안 누르면 이 줄이 없고, 자료에 없으면 AI는 안 쓴다.
    if (attitudeText) L.push('오늘 수업 태도(선생님이 직접 체크함): ' + attitudeText)
    if (nextPlan && !isNone(nextPlan)) L.push('다음 학습 계획: ' + nextPlan.trim())
    return L.join('\n')
  }, [student.name, student.klass, dateKr, coveredUnits, bookRows, sheetRows, totalSolved, totalCorrect, totalUnknown, overall, weekAvg, weekDelta, streak, wrongTypes, drills.length, nextPlan, solveMinutes, attitudeText])

  // 🔴 AI 가 고를 수 있는 '오늘의 초점' — **근거가 실제로 있는 것만** 보낸다.
  // 전에는 서버가 일곱 초점을 무조건 돌려서, 자료에 없는 초점이 걸리면 AI 가 태도·다음 계획·
  // 집에서 할 일을 그럴듯하게 지어냈다(2026-07-31 명수쌤 지적). 근거가 없으면 그 초점을 아예 뺀다.
  const aiAngles = useMemo(() => {
    const k: string[] = []
    if (coveredUnits.units.length) k.push('unit')
    if (weekAvg != null && weekDelta != null) k.push('trend')
    if (wrongTypes.length) { k.push('wrong'); k.push('home') }
    if (solveMinutes) k.push('pace')
    if (totalSolved) k.push('best')
    if (nextPlan && !isNone(nextPlan)) k.push('next')
    if (attitudeText) k.push('attitude')      // 선생님이 태도를 체크한 날만 열린다
    return k
  }, [coveredUnits, weekAvg, weekDelta, wrongTypes, solveMinutes, totalSolved, nextPlan, attitudeText])

  // 이 학생에게 최근에 보낸 한마디 (오늘 것 제외, 최신 4개) — AI가 같은 말·같은 틀을 반복하지 않게
  // 하는 가장 강한 장치다. 매 수업 나가는 글이라 표현이 겹치면 바로 '기계가 쓴 티'가 난다.
  const recentComments = useMemo(() => {
    return dailyNotes
      .filter(n => n.studentId === student.id && n.date < date)
      .sort((a, b) => b.date.localeCompare(a.date))
      .map(n => (n.bySubject?.[subject]?.comment ?? (subject === '수학' ? n.comment : '')).trim())
      .filter(c => c && !isNone(c))
      .slice(0, 4)
  }, [dailyNotes, student.id, date, subject])

  // 선생님이 한마디를 비워 두면 이 문구가 그대로 학부모에게 나간다. 문장이 고정이면
  // 매주 토씨까지 같은 글이 가서 가장 먼저 '기계가 쓴 티'가 나므로, 학생·날짜로 표현을
  // 돌린다. 같은 날 다시 열어도 같은 문장, 날이 바뀌면 달라진다. (2026-07-28 명수쌤 지시)
  // 🔴 2026-11-28 윤자혜 선생님 「~쪽이 약해 다음 시간에 다시 보겠습니다 — 획일적인 내용으로 같은 피드백 하지 마」
  //    ① 후보를 «날짜 순번»으로 돌린다(해시는 이틀 연속 같은 문장이 나올 수 있다) → 수업마다 다른 문장
  //    ② 최근 보낸 한마디에 이미 쓴 끝맺음은 건너뛴다
  //    ③ 약한 유형 문장은 «몇 문제를 틀렸나»까지 실제 숫자로, 유형 이름의 «(30문항)» 꼬리는 뗀다
  //    ④ 약한 유형이 오늘 단원과 이름이 같으면 이름을 되풀이하지 않는다
  const templateComment = useMemo(() => {
    const seed = `${student.id}|${date}|${subject}`
    const dayNo = Math.floor(new Date(date + 'T00:00:00').getTime() / 86400000) || 0
    // 최근 한마디와 겹치는 문장인지 — 고유명(「」)·숫자를 뺀 뒤 앞 8자·끝 10자가 이미 나갔으면 겹친 것
    const norm = (t: string) => t.replace(/「[^」]*」/g, '').replace(/\d+/g, '').replace(/\s+/g, ' ').trim()
    const recentNorm = recentComments.map(norm)
    // 몇 번째 최근 한마디에 이미 나갔나(0 = 바로 전 수업). 안 나갔으면 무한대
    const lastUsed = (c: string) => {
      const n = norm(c); if (n.length < 8) return Infinity
      const head = n.slice(0, 8), tail = n.slice(-10)
      const i = recentNorm.findIndex(r => r.includes(head) || r.includes(tail))
      return i < 0 ? Infinity : i
    }
    // 안 쓴 문장 먼저, 다 썼으면 가장 오래전에 쓴 문장 — 바로 전 수업과 같은 문장은 나가지 않는다
    const pick = (slot: string, cands: string[]): string => {
      const off = hash(seed.split('|')[0] + slot) % cands.length
      const order = cands.map((_, i) => cands[(dayNo + off + i) % cands.length])
      let best = order[0], bestAge = -1
      for (const c of order) { const a = lastUsed(c); if (a > bestAge) { best = c; bestAge = a } }
      return best
    }
    const parts: string[] = []
    const unitNames = coveredUnits.units.slice(0, 2).map(u => u.name.split(' · ').pop()).filter(Boolean) as string[]
    if (unitNames.length) {
      const u = unitNames.join(', ')
      parts.push(pick('unit', [
        `오늘은 ${u} 단원을 봤습니다.`,
        `${u} 단원 진도를 나갔어요.`,
        `오늘 수업은 ${u} 단원이었습니다.`,
        `${u} 단원을 공부했습니다.`,
        `오늘 다룬 단원은 ${u}입니다.`,
      ]))
    }
    if (totalSolved) {
      // 🔴 100점에 "거의 다 맞혔습니다"는 틀린 말이다(2026-08-26 박성우 선생님 보고).
      //    만점은 만점이라고 써야 학부모가 읽을 때 어색하지 않다.
      if (overall === 100) parts.push(pick('perfect', [
        `${totalSolved}문항 전부 맞혀 100점입니다.`,
        `100점 — 하나도 틀리지 않았습니다.`,
        `오늘은 만점입니다. 끝까지 집중했어요.`,
        `${totalSolved}문항을 실수 없이 다 맞혔습니다.`,
      ]))
      else if (overall >= 90) parts.push(pick('hi', [
        `${overall}점으로 거의 다 맞혔습니다.`,
        `${totalCorrect}문항을 맞혀 ${overall}점, 아주 잘했어요.`,
        `${overall}점. 오늘은 흔들리는 데가 없었습니다.`,
        `${totalSolved}문항 중 ${totalCorrect}문항을 맞혀 ${overall}점입니다.`,
      ]))
      else if (overall >= 70) parts.push(pick('mid', [
        `${overall}점으로 안정적이었습니다.`,
        `${overall}점, 큰 무리 없이 풀어냈어요.`,
        `${overall}점입니다. 아는 문제는 확실히 잡고 갑니다.`,
        `${totalSolved}문항 중 ${totalCorrect}문항을 맞혀 ${overall}점이 나왔습니다.`,
      ]))
      else parts.push(pick('lo', [
        `${overall}점으로 오늘은 조금 아쉬웠습니다.`,
        `${overall}점. 어려워했지만 끝까지 붙잡고 풀었어요.`,
        `오늘은 ${overall}점으로 고전했습니다.`,
        `${totalSolved}문항 중 ${totalCorrect}문항을 맞혀 ${overall}점입니다.`,
      ]))
    }
    if (weekDelta != null && weekDelta >= 5) parts.push(pick('up', [
      `지난주보다 ${weekDelta}점 올랐습니다.`,
      `지난주 대비 ${weekDelta}점 상승했어요.`,
      `최근 일주일 평균보다 ${weekDelta}점 높습니다.`,
    ]))
    else if (weekDelta != null && weekDelta <= -5) parts.push(pick('dn', [
      `지난주보다 ${Math.abs(weekDelta)}점 내려갔습니다.`,
      `최근 일주일 평균보다 ${Math.abs(weekDelta)}점 낮게 나왔습니다.`,
      `지난주 대비 ${Math.abs(weekDelta)}점 떨어졌어요.`,
    ]))
    if (wrongTypes.length) {
      const clean = (t: string) => t.replace(/\s*\(\d+\s*문항\)\s*$/, '').trim()
      const w1 = { name: clean(wrongTypes[0].name), n: wrongTypes[0].n }
      const w2 = wrongTypes[1] ? { name: clean(wrongTypes[1].name), n: wrongTypes[1].n } : null
      const sameAsUnit = unitNames.some(u => clean(u) === w1.name || clean(u).includes(w1.name) || w1.name.includes(clean(u)))
      const what = w2
        ? pick('wrong2', [
            `「${w1.name}」에서 ${w1.n}문제, 「${w2.name}」에서 ${w2.n}문제를 틀렸습니다.`,
            `틀린 문제는 「${w1.name}」(${w1.n}문제)과 「${w2.name}」(${w2.n}문제)에 몰려 있었어요.`,
            `「${w1.name}」·「${w2.name}」 유형에서 실수가 나왔습니다.`,
          ])
        : sameAsUnit
          ? pick('wrongU', [
              `틀린 ${w1.n}문제를 보면 아직 헷갈리는 부분이 남아 있습니다.`,
              `이 단원에서 ${w1.n}문제를 놓쳤습니다.`,
              `${w1.n}문제는 아직 정확히 잡지 못했어요.`,
            ])
          : pick('wrong1', [
              `「${w1.name}」에서 ${w1.n}문제를 틀렸습니다.`,
              `「${w1.name}」 유형에서 ${w1.n}문제를 놓쳤어요.`,
              `틀린 문제는 주로 「${w1.name}」 유형이었습니다.`,
            ])
      // 🔴 2026-11-28 윤자혜 선생님 «오답문제는 다시 오답유형문제를 만들어서 풀게 하겠다고 해줘»
      const act = pick('act', [
        `틀린 유형으로 문제를 새로 만들어 다시 풀게 하겠습니다.`,
        `오답 유형 문제를 따로 만들어 한 번 더 풀게 하겠습니다.`,
        `같은 유형의 새 문제를 만들어 다시 풀어 보게 하겠습니다.`,
        `틀린 유형은 새 문제로 다시 만들어 풀게 하겠습니다.`,
      ])
      parts.push(`${what} ${act}`)
    }
    // 연속 학습은 매번 붙으면 상투적이라 3회에 1번만
    if (streak >= 3 && hash(seed + 'streak') % 3 === 0) parts.push(`${streak}일째 빠지지 않고 나오고 있습니다.`)
    return parts.join(' ')
  }, [student.id, date, subject, coveredUnits, totalSolved, totalCorrect, overall, weekDelta, wrongTypes, drills.length, streak, recentComments])

  // 보고서 출력용 값 — '없음'이면 빈값(섹션 생략), 선생님 한마디는 비었을 때만 기본문구 사용
  const effComment = isNone(comment) ? '' : (comment.trim() || templateComment)
  const effNextPlan = isNone(nextPlan) ? '' : nextPlan.trim()

  // 선생님 한마디 AI — 작성(generate)/다듬기(polish). 서버리스(/api/comment) 호출, 실패 시 템플릿 폴백.
  const [aiBusy, setAiBusy] = useState<'' | 'generate' | 'polish'>('')
  const [aiNote, setAiNote] = useState('')
  async function aiComment(mode: 'generate' | 'polish') {
    if (mode === 'polish' && (!comment.trim() || isNone(comment))) { setAiNote('다듬을 내용을 먼저 입력하세요.'); return }
    setAiBusy(mode); setAiNote('')
    try {
      const r = await fetch('/api/comment', {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
        body: JSON.stringify({
          mode, context: aiContext, draft: comment,
          // 초점·분량을 고르는 씨앗. 같은 날 다시 눌러도 같은 결, 날·학생·과목이 바뀌면 달라진다
          seed: `${student.id}|${date}|${subject}`,
          recent: recentComments,
          have: aiAngles,          // 근거 있는 초점만 — 없는 초점이 걸리면 AI가 지어낸다
        }),
      })
      if (!r.ok) {
        const e = await r.json().catch(() => ({} as { error?: string }))
        if (r.status === 503) {   // 키 미설정 → 템플릿 폴백(generate) / 안내(polish)
          if (mode === 'generate' && templateComment) { setComment(templateComment); persist({ comment: templateComment }); setAiNote('AI 미설정 — 기본 문구로 작성(설정하면 더 자연스러워집니다).') }
          else setAiNote('AI 다듬기는 서버 설정(ANTHROPIC_API_KEY) 후 사용할 수 있습니다.')
        } else if (r.status === 402) {   // Anthropic 크레딧 소진
          setAiNote(e.error ?? 'AI 크레딧이 부족합니다. Anthropic 콘솔에서 충전해주세요.')
        } else setAiNote('AI 오류: ' + (e.error ?? r.status))
        return
      }
      const { text } = await r.json() as { text: string }
      setComment(text); persist({ comment: text })
    } catch {
      if (mode === 'generate' && templateComment) { setComment(templateComment); persist({ comment: templateComment }); setAiNote('네트워크 오류 — 기본 문구로 작성.') }
      else setAiNote('네트워크 오류로 AI 호출에 실패했습니다.')
    } finally { setAiBusy('') }
  }

  // 단톡방 복사용 텍스트 (교재/학습지 섹션 분리, 모름 표기)
  const kakaoText = useMemo(() => {
    const lines: (string | null)[] = [
      `[${brand}] ${student.name}${student.klass ? ` (${student.klass})` : ''} 오늘 학습`,
      `📅 ${dateKr}`,
      (effCheckIn || effCheckOut) ? `⏰ 등원 ${effCheckIn || '—'} · 하원 ${effCheckOut || '—'}` : null,
      todayPlanText ? `📘 오늘 진도: ${todayPlanText}` : null,
      '',
      coveredUnits.units.length ? '📚 오늘 수업 내용' : null,
      ...coveredUnits.units.slice(0, 4).map(u => `· ${u.name} (${u.n}문항)`),
      coveredUnits.units.length ? '' : null,
      bookRows.length ? '📖 오늘 푼 교재' : null,
      ...bookRows.map(r => `· ${r.name} ${r.range} — ${r.total}문항 중 ${r.correct}개 정답 (${r.score}점)${r.unknown ? ` · 모름 ${r.unknown}개` : ''}`),
      sheetRows.length ? '🧾 오늘 푼 학습지' : null,
      ...sheetRows.map(r => `· ${r.name} — ${r.total}문항 중 ${r.correct}개 정답 (${r.score}점)${r.unknown ? ` · 모름 ${r.unknown}개` : ''}`),
      totalSolved
        ? `= 오늘 총 ${totalSolved}문항 중 ${totalCorrect}개 정답 (${overall}점)${totalUnknown ? ` · 모름 ${totalUnknown}개` : ''}`
        : '오늘 채점 기록이 없습니다.',
      weekDelta != null ? `📈 지난 7일 평균(${weekAvg}점) 대비 ${weekDelta >= 0 ? '+' : ''}${weekDelta}점` : null,
      streak >= 2 ? `🔥 연속 학습 ${streak}일째!` : null,
      wrongTypes.length ? '' : null,
      wrongTypes.length ? '🔁 오늘 약했던 유형' : null,
      wrongTypes.length ? `· ${wrongTypes.map(t => t.name).join(', ')}` : null,
      wrongTypes.length ? '→ 오답 유형 문제를 새로 만들어 다시 풀게 할 예정' : null,
      helpLines ? '' : null,
      helpLines ? helpLines.head : null,
      helpLines?.detail ? `· ${helpLines.detail}` : null,
      effComment ? '' : null,
      effComment ? '📝 선생님 한마디' : null,
      effComment || null,
      effNextPlan ? '' : null,
      effNextPlan ? `📌 다음 학습: ${effNextPlan}` : null,
      nextSession ? `📅 다음 수업${nextSession.isMakeup ? '(보강)' : ''}: ${nextSession.label}${nextPlanText ? ` (${nextPlanText})` : ''}` : null,
      '',
      '오늘도 열심히 했습니다. 감사합니다 😊',
    ]
    return lines.filter((l): l is string => l !== null).join('\n')
  }, [brand, student.name, student.klass, dateKr, coveredUnits, bookRows, sheetRows, totalSolved, totalCorrect, totalUnknown, overall, weekAvg, weekDelta, streak, wrongTypes, drills.length, comment, templateComment, nextPlan, effCheckIn, effCheckOut, nextSession, todayPlanText, nextPlanText, help])

  // 이미지 카드 복사/저장
  const cardRef = useRef<HTMLDivElement>(null)
  const [imgState, setImgState] = useState<'idle' | 'busy' | 'copied' | 'saved'>('idle')
  async function cardToBlob(): Promise<Blob | null> {
    if (!cardRef.current) return null
    return toBlob(cardRef.current, { pixelRatio: 2, backgroundColor: '#ffffff', cacheBust: true })
  }
  async function copyCardImage() {
    setImgState('busy')
    try {
      const blob = await cardToBlob()
      if (!blob) throw new Error('render fail')
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
      setImgState('copied')
    } catch {
      // 클립보드 이미지가 안 되는 환경(사파리 등) → 파일 저장 폴백
      try {
        const blob = await cardToBlob()
        if (!blob) throw new Error('render fail')
        downloadBlob(blob, `${student.name}_일일리포트_${date}.png`)
        setImgState('saved')
      } catch { setImgState('idle'); alert('이미지 생성에 실패했습니다.') }
    }
    setTimeout(() => setImgState('idle'), 2200)
  }
  async function saveCardImage() {
    setImgState('busy')
    try {
      const blob = await cardToBlob()
      if (!blob) throw new Error('render fail')
      downloadBlob(blob, `${student.name}_일일리포트_${date}.png`)
      setImgState('saved')
    } catch { alert('이미지 생성에 실패했습니다.') }
    setTimeout(() => setImgState('idle'), 2200)
  }

  return (
    <div>
      <div className="no-print mb-5 flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm">날짜
          <input type="date" value={date} onChange={e => setDate(e.target.value)} className="rounded-lg border border-line px-3 py-2" />
        </label>
        <div className="grow" />
        <button
          onClick={() => {
            const name = prompt('저장할 보고서 이름', `${student.name} ${date.slice(5).replace('-', '.')} ${subject} 일일 보고지`)
            if (name?.trim()) addSavedReport({ kind: 'daily', subject, studentId: student.id, name: name.trim(), period: date })
          }}
          className="rounded-lg border border-line px-4 py-2 text-sm font-semibold text-ink2 hover:bg-paper2">💾 보고서 저장</button>
        <button onClick={() => copyText(kakaoText, () => { setCopied(true); setTimeout(() => setCopied(false), 1800) })}
          className="rounded-lg border border-amber px-4 py-2 text-sm font-semibold text-amber hover:bg-amber/10">
          {copied ? '✓ 복사됨' : '💬 텍스트 복사'}
        </button>
        <button onClick={copyCardImage} disabled={imgState === 'busy'}
          className="rounded-lg bg-amber px-5 py-2 text-sm font-bold text-white hover:brightness-105 disabled:opacity-60">
          {imgState === 'busy' ? '만드는 중…' : imgState === 'copied' ? '✓ 복사됨 — 카톡에 붙여넣기' : imgState === 'saved' ? '✓ 파일로 저장됨' : '🖼 이미지 카드 복사'}
        </button>
        <button onClick={saveCardImage} disabled={imgState === 'busy'}
          className="rounded-lg border border-line px-3 py-2 text-sm font-semibold text-ink2 hover:bg-paper2" title="PNG 파일로 저장">⬇</button>
        <button onClick={() => window.print()} className="rounded-lg border border-pine px-4 py-2 text-sm font-semibold text-pine hover:bg-pine-soft">🖨 보고지 인쇄</button>
      </div>

      {/* 오늘 수업 태도 — 누른 것만 '선생님 한마디'의 근거가 된다.
          AI 가 태도를 지어내던 문제(21차)의 해법: 없는 것을 쓰게 하지 말고, 사실을 입력받는다. */}
      <div className="no-print mb-3 rounded-xl border border-line bg-paper2/40 px-4 py-3">
        <div className="mb-2 flex flex-wrap items-center gap-2 text-sm font-bold">
          <span>오늘 수업 태도</span>
          <span className="font-normal text-ink2">
            선생님이 누른 것만 [✨ AI 작성]의 근거가 됩니다 — 안 누르면 한마디에 태도 이야기가 나오지 않습니다.
          </span>
          {attitudeText && (
            <button type="button" onClick={() => { attitudeRef.current = {}; setAttitude({}); persist({ attitude: {} }) }}
              className="ml-auto rounded-md border border-line px-2 py-0.5 text-xs font-semibold text-ink2 hover:bg-white">
              지우기
            </button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-bold text-ink2">집중</span>
            {(['good', 'ok', 'low'] as const).map(v => (
              <button key={v} type="button"
                onClick={() => patchAttitude({ focus: attitudeRef.current.focus === v ? undefined : v })}
                className={`rounded-lg border px-2.5 py-1 text-xs font-bold ${attitude.focus === v ? 'border-pine bg-pine-soft text-pine-dark' : 'border-line text-ink2 hover:bg-white'}`}>
                {FOCUS_LABEL[v]}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-bold text-ink2">숙제</span>
            {(['done', 'partial', 'none'] as const).map(v => (
              <button key={v} type="button"
                onClick={() => patchAttitude({ homework: attitudeRef.current.homework === v ? undefined : v })}
                className={`rounded-lg border px-2.5 py-1 text-xs font-bold ${attitude.homework === v ? 'border-pine bg-pine-soft text-pine-dark' : 'border-line text-ink2 hover:bg-white'}`}>
                {HW_LABEL[v]}
              </button>
            ))}
          </div>
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {ATTITUDE_TAGS.map(t => {
            const on = attitude.tags?.includes(t)
            return (
              <button key={t} type="button"
                onClick={() => {
                  const cur = attitudeRef.current.tags ?? []
                  const tags = cur.includes(t) ? cur.filter(x => x !== t) : [...cur, t]
                  patchAttitude({ tags: tags.length ? tags : undefined })
                }}
                className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${on ? 'border-amber bg-amber-soft text-ink' : 'border-line text-ink2 hover:bg-white'}`}>
                {t}
              </button>
            )
          })}
        </div>
        <input value={attitude.memo ?? ''}
          onChange={e => patchAttitude({ memo: e.target.value || undefined })}
          placeholder="한 줄 메모 (예: 삼각비 그림 그려 설명하니 바로 이해) — 적으면 한마디에 그대로 근거로 쓰입니다"
          className="mt-2 w-full rounded-lg border border-line bg-white px-3 py-1.5 text-sm" />
      </div>

      <div className="no-print mb-5 grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1 text-sm font-bold">
          <div className="flex flex-wrap items-center justify-between gap-1">
            <span>선생님 한마디 <span className="font-normal text-ink2">(자동 저장)</span></span>
            <div className="flex gap-1">
              <button type="button" onClick={() => aiComment('generate')} disabled={!!aiBusy}
                className="rounded-md border border-amber/60 px-2.5 py-1 text-xs font-bold text-amber hover:bg-amber/10 disabled:opacity-50"
                title="오늘 데이터로 선생님 한마디를 AI가 작성합니다.">
                {aiBusy === 'generate' ? '작성 중…' : '✨ AI 작성'}
              </button>
              <button type="button" onClick={() => aiComment('polish')} disabled={!!aiBusy}
                className="rounded-md border border-pine/60 px-2.5 py-1 text-xs font-bold text-pine hover:bg-pine-soft disabled:opacity-50"
                title="직접 쓴 문장을 AI가 자연스럽고 정중하게 다듬어 줍니다(내용은 유지).">
                {aiBusy === 'polish' ? '다듬는 중…' : '🪄 AI 다듬기'}
              </button>
              <button type="button" onClick={() => { const v = isNone(comment) ? '' : '없음'; setComment(v); persist({ comment: v }) }}
                className={`rounded-md border px-2.5 py-1 text-xs font-bold ${isNone(comment) ? 'border-ink2 bg-ink2/10 text-ink' : 'border-line text-ink2 hover:bg-paper2'}`}
                title="추가할 내용이 없으면 없음으로 표시 — 보고서엔 이 항목이 빠집니다. 다시 누르면 해제.">
                {isNone(comment) ? '없음 ✓' : '없음'}
              </button>
            </div>
          </div>
          <textarea value={comment}
            onChange={e => { setComment(e.target.value); persist({ comment: e.target.value }) }} rows={3}
            placeholder="직접 입력하거나 [✨ AI 작성]으로 초안을 만들 수 있습니다. 직접 쓴 뒤 [🪄 AI 다듬기]로 문장을 정돈하세요. 비워두면 카드엔 기본 문구가 표시됩니다."
            className="rounded-lg border border-line px-3 py-2 font-normal" />
          {aiNote && <span className="text-xs font-normal text-clay">{aiNote}</span>}
          {/* 🔎 채점 기록이 없으면 AI 는 쓸 내용이 없다 — 버튼을 누르기 전에 이유를 먼저 알려준다.
              (예전에는 AI 가 정직하게 "기록이 없어 전할 이야기가 없다"고만 써서, 선생님은
               고장인지 데이터가 없는 건지 알 수 없었다 — 2026-08-13 이현서 학생 문의) */}
          {totalSolved === 0 && ladders.length === 0 && (
            <div className="rounded-lg border border-amber/50 bg-amber/10 px-3 py-2 text-xs font-normal leading-relaxed text-ink">
              {otherSubjectToday > 0 ? (
                <>⚠️ 오늘 <b>{subject}</b> 채점 기록이 없습니다 — 다만 <b>다른 과목에 {otherSubjectToday}문항</b>이 있어요.
                  위 <b>과목 탭</b>을 바꿔서 확인해보세요. AI 작성은 지금 고른 과목 기록만 씁니다.</>
              ) : (
                <>⚠️ 오늘 이 학생의 채점 기록이 <b>0건</b>이라 AI가 쓸 내용이 없습니다.
                  {pendingToday > 0 && <> (AI 채점 <b>승인 대기 {pendingToday}문항</b>이 있어요 — 오른쪽 아래 [AI 채점 승인]에서 확정하면 보고서에 들어옵니다.)</>}
                  {lastGradedDate && lastGradedDate !== date && <> 마지막 채점일은 <b>{lastGradedDate}</b>예요.</>}
                  {' '}채점을 먼저 하신 뒤 다시 눌러주세요.
                  <span className="mt-1 block text-ink2">
                    채점하셨는데도 이 안내가 뜬다면 — ①다른 학생으로 저장됐거나 ②학원관리앱(프리미엄)에서
                    채점하셨거나 ③저장이 안 된 것입니다.
                  </span>
                </>
              )}
            </div>
          )}
        </div>
        <div className="grid gap-1 text-sm font-bold">
          <div className="flex flex-wrap items-center justify-between gap-1">
            <span>다음 학습 계획 <span className="font-normal text-ink2">(자동 저장)</span></span>
            <button type="button" onClick={() => { const v = isNone(nextPlan) ? '' : '없음'; setNextPlan(v); persist({ nextPlan: v }) }}
              className={`rounded-md border px-2.5 py-1 text-xs font-bold ${isNone(nextPlan) ? 'border-ink2 bg-ink2/10 text-ink' : 'border-line text-ink2 hover:bg-paper2'}`}
              title="추가할 내용이 없으면 없음으로 표시 — 보고서엔 이 항목이 빠집니다. 다시 누르면 해제.">
              {isNone(nextPlan) ? '없음 ✓' : '없음'}
            </button>
          </div>
          <textarea value={nextPlan}
            onChange={e => { setNextPlan(e.target.value); persist({ nextPlan: e.target.value }) }} rows={3}
            placeholder="예: 최소공배수 오답 드릴 + 쎈 91~94p"
            className="rounded-lg border border-line px-3 py-2 font-normal" />
        </div>
      </div>

      {/* 수업 일정(다음 수업·보강) + 등·하원 체크 — 코멘트 근처 (자동 저장) */}
      <div className="no-print mb-5 flex flex-wrap items-center gap-x-6 gap-y-3 rounded-xl border border-line bg-paper2/40 px-4 py-3 text-sm">
        {todayPlanText && (
          <div className="flex items-center gap-2">
            <span className="font-bold">오늘 진도</span>
            <span className="rounded-md bg-pine-soft px-2 py-1 text-xs font-bold text-pine-dark">{todayPlanText}</span>
          </div>
        )}
        <div className="flex items-center gap-2">
          <span className="font-bold">다음 수업</span>
          {nextSession ? (
            <span className={`rounded-md px-2 py-1 text-xs font-bold ${nextSession.isMakeup ? 'bg-amber-soft text-amber' : 'bg-pine-soft text-pine-dark'}`}>
              {nextSession.label}{nextSession.isMakeup ? ' · 보강' : ''}{nextPlanText ? ` · ${nextPlanText}` : ''}
            </span>
          ) : (
            <span className="text-xs text-ink2">수업 요일 미설정 (관리 → 학생 등록에서 지정)</span>
          )}
        </div>
        <label className="flex items-center gap-2">
          <span className="font-bold">보강일</span>
          <input type="date" value={makeupDate}
            onChange={e => { setMakeupDate(e.target.value); persist({ makeupDate: e.target.value }) }}
            className="rounded-lg border border-line px-2 py-1.5 text-sm" />
          {makeupDate && (
            <button type="button" onClick={() => { setMakeupDate(''); persist({ makeupDate: '' }) }}
              className="text-xs text-ink2 underline hover:text-ink">지우기</button>
          )}
          <span className="text-xs text-ink2">있으면 다음 수업 우선</span>
        </label>
        <div className="flex items-center gap-2">
          <span className="font-bold">등·하원</span>
          <button type="button" onClick={stampIn}
            className={`rounded-lg border px-3 py-1.5 text-xs font-bold ${effCheckIn ? 'border-pine bg-pine-soft text-pine-dark' : 'border-line text-ink2 hover:border-pine'}`}>
            {effCheckIn ? `🟢 등원 ${effCheckIn}` : '🟢 등원 체크'}
          </button>
          <button type="button" onClick={stampOut}
            className={`rounded-lg border px-3 py-1.5 text-xs font-bold ${effCheckOut ? 'border-clay bg-red-50 text-clay' : 'border-line text-ink2 hover:border-pine'}`}>
            {effCheckOut ? `🔴 하원 ${effCheckOut}` : '🔴 하원 체크'}
          </button>
          {autoAttend && (!checkIn || !checkOut) && (effCheckIn || effCheckOut) ? (
            <span className="rounded-md bg-indigo-50 px-2 py-0.5 text-xs font-bold text-indigo-600" title="학원관리앱 키오스크 등하원이 자동 반영됨. 버튼을 누르면 수동값이 우선합니다.">🏫 관리앱 자동</span>
          ) : (
            <span className="text-xs text-ink2">누르면 수동 기록(관리앱보다 우선)</span>
          )}
        </div>
      </div>

      {/* 단톡방 이미지 카드 (미리보기가 곧 캡처 원본) */}
      <div className="no-print mb-6">
        <div className="mb-2 text-center text-xs text-ink2">👇 아래 카드가 그대로 이미지가 됩니다 — [🖼 이미지 카드 복사] 후 카톡에 붙여넣기</div>
        <div className="flex justify-center">
          <div ref={cardRef}>
            <ReportCard student={student} brand={brand} subject={subject} dateKr={dateKr} bookRows={bookRows} sheetRows={sheetRows}
              totalSolved={totalSolved} totalCorrect={totalCorrect} totalUnknown={totalUnknown} overall={overall}
              weekAvg={weekAvg} weekDelta={weekDelta} streak={streak} wrongTypes={wrongTypes} ladders={ladders} pendingToday={pendingToday}
              covered={coveredUnits.units} hasDrill={drills.length > 0} comment={effComment} nextPlan={effNextPlan}
              nextSession={nextSession} checkIn={effCheckIn} checkOut={effCheckOut} help={helpLines}
              todayPlanText={todayPlanText} nextPlanText={nextPlanText} />
          </div>
        </div>
      </div>

      {/* 인쇄용 일일 보고지 */}
      <div className="print-root mx-auto max-w-3xl rounded-2xl border border-line bg-white p-8 shadow-sm">
        <div className="mb-1 flex items-baseline gap-2">
          <span className="text-lg font-black text-pine-dark">{brand}</span>
          <span className="text-lg font-light">일일 학습 보고서</span>
        </div>
        <div className="mb-4 flex items-center justify-between border-b-2 border-pine pb-2 text-sm">
          <span className="font-bold">{student.name} {student.klass && <span className="font-normal text-ink2">· {student.klass}</span>}</span>
          <span className="text-ink2">{dateKr}</span>
        </div>
        {(effCheckIn || effCheckOut) && (
          <div className="mb-4 flex gap-4 text-sm">
            <span>🟢 등원 <b>{effCheckIn || '—'}</b></span>
            <span>🔴 하원 <b>{effCheckOut || '—'}</b></span>
          </div>
        )}
        {todayPlanText && (
          <div className="mb-4 text-sm">📘 오늘 진도 <b>{todayPlanText}</b></div>
        )}

        <Section title="📖 오늘 푼 교재">
          {bookRows.length === 0 ? <Dim>오늘 교재 채점 기록이 없습니다.</Dim> : (
            <table className="w-full text-sm">
              <thead><tr className="border-b border-line text-left text-xs text-ink2"><th className="py-1">교재</th><th>범위</th><th>정답/문항</th><th>점수</th><th>모름</th></tr></thead>
              <tbody>
                {bookRows.map((r, i) => (
                  <tr key={i} className="border-b border-line/50">
                    <td className="py-1.5 font-semibold">{r.name}</td>
                    <td>{r.range}</td>
                    <td>{r.correct}/{r.total}</td>
                    <td className="font-bold text-pine-dark">{r.score}점</td>
                    <td className={r.unknown ? 'font-semibold text-clay' : 'text-ink2'}>{r.unknown ? `${r.unknown}개` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Section>

        <Section title="🧾 오늘 푼 학습지">
          {sheetRows.length === 0 ? <Dim>오늘 학습지 채점 기록이 없습니다.</Dim> : (
            <table className="w-full text-sm">
              <thead><tr className="border-b border-line text-left text-xs text-ink2"><th className="py-1">학습지</th><th>정답/문항</th><th>점수</th></tr></thead>
              <tbody>
                {sheetRows.map((r, i) => (
                  <tr key={i} className="border-b border-line/50">
                    <td className="py-1.5 font-semibold">{r.name}</td>
                    <td>{r.correct}/{r.total}</td>
                    <td className="font-bold text-pine-dark">{r.score}점</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Section>

        {totalSolved > 0 && (
          <div className="mb-4 rounded-xl bg-pine-soft/50 px-4 py-2.5 text-sm font-bold">
            합계 — {totalSolved}문항 중 {totalCorrect}개 정답 <span className="text-pine-dark">({overall}점)</span>
            {totalUnknown > 0 && <span className="ml-2 font-semibold text-clay">모름 {totalUnknown}개</span>}
          </div>
        )}

        <Section title="🔁 오늘 약했던 유형">
          {wrongTypes.length === 0 ? <Dim>오답 유형이 없습니다.</Dim> : (
            <div className="flex flex-wrap gap-1.5">
              {wrongTypes.map(t => (
                <span key={t.name} className="rounded bg-red-100 px-2 py-1 text-xs font-semibold text-red-800">
                  {t.name}{t.n > 1 ? ` ×${t.n}` : ''}
                </span>
              ))}
            </div>
          )}
          {drills.length > 0 && (
            <div className="mt-2 text-sm text-ink2">
              → 오답 유형 문제를 새로 만들어 다시 풀게 할 예정 (오답 학습지 <b>{drills.length}건</b>)
              <ul className="mt-1 list-inside list-disc text-xs">
                {drills.map(d => <li key={d.id}>{d.title}</li>)}
              </ul>
            </div>
          )}
        </Section>

        {helpLines && (
          <Section title="🙋 선생님 1:1 설명">
            <p className="text-sm font-semibold">{helpLines.head.replace(/^🙋 /, '')}</p>
            {helpLines.detail && <p className="mt-1 text-sm text-ink2">{helpLines.detail}</p>}
          </Section>
        )}
        {effComment && <Section title="📝 선생님 한마디"><p className="whitespace-pre-wrap text-sm leading-relaxed">{effComment}</p></Section>}
        {effNextPlan && <Section title="📌 다음 학습 계획"><p className="whitespace-pre-wrap text-sm leading-relaxed">{effNextPlan}</p></Section>}
        {nextSession && <Section title={`📅 다음 수업${nextSession.isMakeup ? ' (보강)' : ''}`}><p className="text-sm font-semibold">{nextSession.label}{nextPlanText ? ` · ${nextPlanText}` : ''}</p></Section>}

        <p className="mt-6 text-center text-sm text-ink2">오늘도 열심히 했습니다. 감사합니다 😊</p>
      </div>

      <KakaoPreview text={kakaoText} />
    </div>
  )
}

// ── 월간 보고서 ──────────────────────────────

const MONTH_TOGGLES = [
  { key: 'history', label: '학습 내역' },
  { key: 'weekly', label: '주차별 분석' },
  { key: 'weak', label: '보완 유형' },
] as const
type MonthToggle = typeof MONTH_TOGGLES[number]['key']

function MonthlyReport({ student, subject, initialMonth }: { student: Student; subject: Subject; initialMonth?: string }) {
  const { gradings: rawGradings, workbooks, worksheets, wbItems, addSavedReport, academyProfile, masteries } = useStore()
  // 2026-11-23: 승강제 기록을 합치고 AI 채점 승인 대기 문항은 점수에서 뺀다 (lib/reportFeed.ts)
  const gradings = useMemo(() => confirmedOnly(reportGradings(rawGradings, masteries, student.id)), [rawGradings, masteries, student.id])
  const brand = brandFor(academyProfile.academyName?.trim() || DEFAULT_ACADEMY, subject)
  const [month, setMonth] = useState(initialMonth ?? monthKey(new Date()))
  const [opinion, setOpinion] = useState('')
  const [inc, setInc] = useState<Record<MonthToggle, boolean>>({ history: true, weekly: true, weak: true })
  const [copied, setCopied] = useState(false)

  const itemMap = useMemo(() => new Map(wbItems.map(i => [i.id, i])), [wbItems])
  const wbById = useMemo(() => new Map(workbooks.map(w => [w.id, w])), [workbooks])
  const wsById = useMemo(() => new Map(worksheets.map(w => [w.id, w])), [worksheets])
  // ★ 일일 보고지와 동일 — 현재 과목 기록만 집계
  const monthGradings = useMemo(
    () => gradings.filter(g => g.studentId === student.id && monthKey(g.date) === month
      && subjectOfGrading(g, wbById, wsById, itemMap) === subject),
    [gradings, student.id, month, subject, wbById, wsById, itemMap],
  )

  // 요약 4종
  const studyDays = useMemo(() => new Set(monthGradings.map(g => dateKey(g.date))).size, [monthGradings])
  const totalSolved = monthGradings.reduce((a, g) => a + g.results.length, 0)
  const totalCorrect = monthGradings.reduce((a, g) => a + g.results.filter(r => r.correct).length, 0)
  const totalWrong = totalSolved - totalCorrect   // 오답+모름 ('모름'도 correct=false로 기록됨)
  const overall = pct(totalCorrect, totalSolved)

  // 교재별/학습지별 집계
  const bookAggs = useMemo(() => aggByName(monthGradings.filter(isBook),
    g => workbooks.find(w => w.id === g.workbookId)?.name ?? '교재'), [monthGradings, workbooks])
  const sheetAggs = useMemo(() => aggByName(monthGradings.filter(g => !isBook(g)),
    g => worksheets.find(w => w.id === g.worksheetId)?.title ?? g.title ?? '학습지'), [monthGradings, worksheets])

  // 주차별 학습량 (1~7일=1주차 … 29일~=5주차)
  const weekly = useMemo(() => {
    const acc = [1, 2, 3, 4, 5].map(week => ({ week, total: 0, correct: 0 }))
    for (const g of monthGradings) {
      const day = Number(dateKey(g.date).slice(8, 10))
      const w = Math.min(4, Math.floor((day - 1) / 7))
      acc[w].total += g.results.length
      acc[w].correct += g.results.filter(r => r.correct).length
    }
    return acc
  }, [monthGradings])
  const maxWeekTotal = Math.max(1, ...weekly.map(w => w.total))

  // 보완할 유형 TOP5
  const weakTop5 = useMemo(() => {
    const cnt = new Map<string, number>()
    for (const g of monthGradings)
      for (const r of g.results)
        if (!r.correct) {
          const t = resultTypeId(r, itemMap)
          if (t) cnt.set(t, (cnt.get(t) ?? 0) + 1)
        }
    return [...cnt.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5)
      .map(([t, n]) => ({ name: typeName(t), n }))
  }, [monthGradings, itemMap])

  const [y, m] = month.split('-')
  const monthKr = `${y}년 ${Number(m)}월`

  // 단톡방 복사용 텍스트 (내용 구성 토글 반영)
  const kakaoText = useMemo(() => {
    const lines: (string | null)[] = [
      `[${brand}] ${student.name}${student.klass ? ` (${student.klass})` : ''} ${Number(m)}월 학습 리포트`,
      `📅 ${monthKr}`,
      '',
      '📊 이번 달 요약',
      `· 학습일 ${studyDays}일 · 총 ${totalSolved}문항`,
      `· 정답률 ${overall}% · 오답+모름 ${totalWrong}개`,
    ]
    if (totalSolved === 0) lines.push('이번 달 채점 기록이 없습니다.')
    if (inc.history && (bookAggs.length || sheetAggs.length)) {
      lines.push('')
      if (bookAggs.length) {
        lines.push('📖 교재별 학습')
        for (const a of bookAggs) lines.push(`· ${a.name} — ${a.total}문항 중 ${a.correct}개 정답 (${pct(a.correct, a.total)}%)`)
      }
      if (sheetAggs.length) {
        lines.push('🧾 학습지별 학습')
        for (const a of sheetAggs) lines.push(`· ${a.name} — ${a.total}문항 중 ${a.correct}개 정답 (${pct(a.correct, a.total)}%)`)
      }
    }
    if (inc.weekly && totalSolved > 0) {
      lines.push('', '📅 주차별 학습량')
      for (const w of weekly) if (w.total > 0) lines.push(`· ${w.week}주차 — ${w.total}문항 · 정답률 ${pct(w.correct, w.total)}%`)
    }
    if (inc.weak && weakTop5.length) {
      lines.push('', '🔁 보완할 유형 TOP5')
      for (const t of weakTop5) lines.push(`· ${t.name} (오답 ${t.n})`)
    }
    if (opinion) lines.push('', '📝 선생님 의견', opinion)
    lines.push('', '한 달 동안 수고 많았습니다. 감사합니다 😊')
    return lines.filter((l): l is string => l !== null).join('\n')
  }, [brand, student.name, student.klass, m, monthKr, studyDays, totalSolved, overall, totalWrong, inc, bookAggs, sheetAggs, weekly, weakTop5, opinion])

  return (
    <div>
      <div className="no-print mb-5 flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm">월
          <input type="month" value={month} onChange={e => setMonth(e.target.value)} className="rounded-lg border border-line px-3 py-2" />
        </label>
        <div className="flex items-center gap-3 rounded-lg border border-line bg-white px-3 py-2 text-sm">
          <span className="text-xs font-bold text-ink2">내용 구성</span>
          {MONTH_TOGGLES.map(t => (
            <label key={t.key} className="flex items-center gap-1.5">
              <input type="checkbox" checked={inc[t.key]}
                onChange={e => setInc(prev => ({ ...prev, [t.key]: e.target.checked }))} />
              {t.label}
            </label>
          ))}
        </div>
        <div className="grow" />
        <button
          onClick={() => {
            const name = prompt('저장할 보고서 이름', `${y}년 ${m}월 ${subject} 보고서`)
            if (name?.trim()) addSavedReport({ kind: 'monthly', subject, studentId: student.id, name: name.trim(), period: month })
          }}
          className="rounded-lg border border-line px-4 py-2 text-sm font-semibold text-ink2 hover:bg-paper2">💾 보고서 저장</button>
        <button onClick={() => copyText(kakaoText, () => { setCopied(true); setTimeout(() => setCopied(false), 1800) })}
          className="rounded-lg bg-amber px-5 py-2 text-sm font-bold text-white hover:brightness-105">
          {copied ? '✓ 복사됨' : '💬 단톡방 텍스트 복사'}
        </button>
        <button onClick={() => window.print()} className="rounded-lg border border-pine px-4 py-2 text-sm font-semibold text-pine hover:bg-pine-soft">🖨 인쇄</button>
      </div>

      <label className="no-print mb-5 grid gap-1 text-sm font-bold">선생님 의견 <span className="font-normal text-ink2">(보고서·단톡방 텍스트에 반영)</span>
        <textarea value={opinion} onChange={e => setOpinion(e.target.value)} rows={3}
          placeholder="이번 달 학습 태도·성장한 점·다음 달 목표를 적으면 월간 보고서에 들어갑니다."
          className="rounded-lg border border-line px-3 py-2 font-normal" />
      </label>

      {/* 인쇄용 월간 보고서 */}
      <div className="print-root mx-auto max-w-3xl rounded-2xl border border-line bg-white p-8 shadow-sm">
        <div className="mb-1 flex items-baseline gap-2">
          <span className="text-lg font-black text-pine-dark">{brand}</span>
          <span className="text-lg font-light">월간 학습 보고서</span>
        </div>
        <div className="mb-4 flex items-center justify-between border-b-2 border-pine pb-2 text-sm">
          <span className="font-bold">{student.name} {student.klass && <span className="font-normal text-ink2">· {student.klass}</span>}</span>
          <span className="text-ink2">{monthKr}</span>
        </div>

        {/* 요약 카드 4 */}
        <div className="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <SummaryCard label="학습일 수" value={`${studyDays}일`} />
          <SummaryCard label="총 문항" value={`${totalSolved}문항`} />
          <SummaryCard label="정답률" value={`${overall}%`} />
          <SummaryCard label="오답+모름" value={`${totalWrong}개`} accent />
        </div>
        {totalSolved === 0 && <Dim>이번 달 채점 기록이 없습니다.</Dim>}

        {inc.history && (
          <Section title="📖 학습 내역">
            {bookAggs.length === 0 && sheetAggs.length === 0 ? <Dim>이번 달 학습 내역이 없습니다.</Dim> : (
              <div className="grid gap-3">
                {bookAggs.length > 0 && <AggTable caption="교재" rows={bookAggs} />}
                {sheetAggs.length > 0 && <AggTable caption="학습지" rows={sheetAggs} />}
              </div>
            )}
          </Section>
        )}

        {inc.weekly && (
          <Section title="📅 주차별 학습량">
            {totalSolved === 0 ? <Dim>기록이 없습니다.</Dim> : (
              <div className="grid gap-1.5">
                {weekly.map(w => (
                  <div key={w.week} className="flex items-center gap-2 text-sm">
                    <span className="w-12 shrink-0 text-xs font-bold text-ink2">{w.week}주차</span>
                    <div className="h-4 grow rounded bg-paper2">
                      <div className="h-4 rounded bg-pine" style={{ width: `${Math.round(w.total / maxWeekTotal * 100)}%` }} />
                    </div>
                    <span className="w-32 shrink-0 text-right text-xs">
                      <b>{w.total}문항</b>{w.total > 0 && <span className="text-ink2"> · 정답률 {pct(w.correct, w.total)}%</span>}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Section>
        )}

        {inc.weak && (
          <Section title="🔁 보완할 유형 TOP5">
            {weakTop5.length === 0 ? <Dim>오답 유형이 없습니다.</Dim> : (
              <div className="flex flex-wrap gap-1.5">
                {weakTop5.map(t => (
                  <span key={t.name} className="rounded bg-red-100 px-2 py-1 text-xs font-semibold text-red-800">
                    {t.name} (오답 {t.n})
                  </span>
                ))}
              </div>
            )}
          </Section>
        )}

        {opinion && <Section title="📝 선생님 의견"><p className="whitespace-pre-wrap text-sm leading-relaxed">{opinion}</p></Section>}

        <p className="mt-6 text-center text-sm text-ink2">한 달 동안 수고 많았습니다. 감사합니다 😊</p>
      </div>

      <KakaoPreview text={kakaoText} />
    </div>
  )
}

// ── 월간 집계 헬퍼 ──────────────────────────────

interface NameAgg { name: string; total: number; correct: number }

function aggByName(gs: Grading[], nameOf: (g: Grading) => string): NameAgg[] {
  const map = new Map<string, NameAgg>()
  for (const g of gs) {
    const name = nameOf(g)
    const cur = map.get(name) ?? { name, total: 0, correct: 0 }
    cur.total += g.results.length
    cur.correct += g.results.filter(r => r.correct).length
    map.set(name, cur)
  }
  return [...map.values()].sort((a, b) => b.total - a.total)
}

function AggTable({ caption, rows }: { caption: string; rows: NameAgg[] }) {
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b border-line text-left text-xs text-ink2">
          <th className="py-1">{caption}</th><th>문항</th><th>정답</th><th>정답률</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(r => (
          <tr key={r.name} className="border-b border-line/50">
            <td className="py-1.5 font-semibold">{r.name}</td>
            <td>{r.total}</td>
            <td>{r.correct}</td>
            <td className="font-bold text-pine-dark">{pct(r.correct, r.total)}%</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function SummaryCard({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className={`rounded-xl border p-3 text-center ${accent ? 'border-amber/40 bg-amber-soft' : 'border-line bg-paper2/60'}`}>
      <div className="text-xs text-ink2">{label}</div>
      <div className={`mt-0.5 text-lg font-black ${accent ? 'text-amber' : 'text-pine-dark'}`}>{value}</div>
    </div>
  )
}

// ── 공용 UI ──────────────────────────────

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mb-4">
      <div className="mb-1.5 text-sm font-black text-pine-dark">{title}</div>
      {children}
    </div>
  )
}

function Dim({ children }: { children: React.ReactNode }) {
  return <p className="text-sm text-ink2">{children}</p>
}

function KakaoPreview({ text }: { text: string }) {
  return (
    <div className="no-print mx-auto mt-5 max-w-3xl rounded-2xl border border-line bg-paper2 p-5">
      <div className="mb-2 text-xs font-bold text-ink2">단톡방 전송 미리보기 (복사 버튼으로 그대로 붙여넣기)</div>
      <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed text-ink">{text}</pre>
    </div>
  )
}

// ── 단톡방용 이미지 리포트 카드 (인라인 스타일 — html-to-image 캡처 원본) ──────────
const C = { blue: '#2b7de9', blueDark: '#1b5fc2', blueSoft: '#eef5fe', ink: '#1f2937', ink2: '#6b7280',
  line: '#e5e7eb', amberSoft: '#fff7e6', amber: '#b45309', red: '#dc2626', redSoft: '#fdecec', green: '#15803d' }

function ReportCard({ student, brand, subject, dateKr, bookRows, sheetRows, totalSolved, totalCorrect, totalUnknown, overall,
  weekAvg, weekDelta, streak, wrongTypes, ladders, pendingToday, covered, comment, nextPlan, nextSession, checkIn, checkOut,
  todayPlanText, nextPlanText, help }: {
  student: Student; brand: string; subject: Subject; dateKr: string
  bookRows: { name: string; range: string; total: number; correct: number; unknown: number; score: number }[]
  sheetRows: { name: string; total: number; correct: number; unknown: number; score: number }[]
  totalSolved: number; totalCorrect: number; totalUnknown: number; overall: number
  weekAvg: number | null; weekDelta: number | null; streak: number
  wrongTypes: { name: string; n: number }[]; covered: { name: string; n: number }[]
  ladders: { name: string; from: number; to: number; solved: number; correct: number; mastered: boolean; stuck: boolean; soloN: number; soloOk: number }[]
  pendingToday: number
  hasDrill: boolean; comment: string; nextPlan: string
  nextSession: { key: string; label: string; isMakeup: boolean } | null; checkIn: string; checkOut: string
  todayPlanText: string; nextPlanText: string
  help?: { head: string; detail: string } | null
}) {
  const rows = [
    ...bookRows.map(r => ({ ...r, icon: '📖', sub: r.range })),
    ...sheetRows.map(r => ({ ...r, icon: '🧾', sub: '' })),
  ]
  const boxStyle = { borderRadius: 12, padding: '10px 14px', fontSize: 13, lineHeight: 1.6 } as const
  return (
    <div style={{ width: 440, background: '#ffffff', borderRadius: 20, overflow: 'hidden',
      border: `1px solid ${C.line}`, color: C.ink, fontFamily: 'inherit', boxShadow: '0 2px 10px rgba(0,0,0,.07)' }}>
      {/* 헤더 */}
      <div style={{ background: `linear-gradient(135deg, ${C.blue}, ${C.blueDark})`, color: '#fff', padding: '16px 20px 14px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <span style={{ fontWeight: 900, fontSize: 15 }}>{brand}</span>
          <span style={{ fontSize: 12, opacity: .85 }}>{dateKr}</span>
        </div>
        <div style={{ marginTop: 6, fontSize: 20, fontWeight: 900 }}>
          {student.name} <span style={{ fontWeight: 400, fontSize: 14, opacity: .9 }}>{student.klass ? `· ${student.klass}` : ''} 일일 학습 리포트</span>
        </div>
      </div>

      <div style={{ padding: '14px 18px 16px' }}>
        {/* 등·하원 (체크한 경우에만) */}
        {(checkIn || checkOut) && (
          <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
            <div style={{ flex: 1, background: C.blueSoft, borderRadius: 10, padding: '7px 10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 11.5, fontWeight: 700, color: C.ink2 }}>🟢 등원</span>
              <span style={{ fontSize: 14, fontWeight: 900, color: C.blueDark }}>{checkIn || '—'}</span>
            </div>
            <div style={{ flex: 1, background: C.blueSoft, borderRadius: 10, padding: '7px 10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 11.5, fontWeight: 700, color: C.ink2 }}>🔴 하원</span>
              <span style={{ fontSize: 14, fontWeight: 900, color: C.blueDark }}>{checkOut || '—'}</span>
            </div>
          </div>
        )}
        {todayPlanText && (
          <div style={{ ...boxStyle, background: C.blueSoft, marginBottom: 12 }}>
            <span style={{ fontWeight: 800, color: C.blueDark }}>📘 오늘 진도 </span>
            <span style={{ fontWeight: 700 }}>{todayPlanText}</span>
          </div>
        )}
        {totalSolved === 0 ? (
          <div style={{ ...boxStyle, background: C.blueSoft, textAlign: 'center', color: C.ink2 }}>
            {ladders.length > 0 ? '오늘은 교재·학습지 채점 없이 승강제로 학습했습니다.' : pendingToday > 0 ? `오늘 AI 채점 승인 대기 ${pendingToday}문항 — 선생님 확인 후 반영됩니다.` : '오늘 채점 기록이 없습니다.'}
          </div>
        ) : (
          <>
            {/* 스탯 타일 */}
            <div style={{ display: 'flex', gap: 8 }}>
              {[
                { label: '푼 문제', value: `${totalSolved}문항` },
                { label: '오늘 점수', value: `${overall}점` },
                streak >= 2 ? { label: '연속 학습', value: `🔥 ${streak}일째` } : { label: '정답', value: `${totalCorrect}개` },
              ].map((s, i) => (
                <div key={i} style={{ flex: 1, background: C.blueSoft, borderRadius: 12, padding: '10px 8px', textAlign: 'center' }}>
                  <div style={{ fontSize: 11, color: C.ink2, fontWeight: 700 }}>{s.label}</div>
                  <div style={{ fontSize: 17, fontWeight: 900, color: C.blueDark, marginTop: 2 }}>{s.value}</div>
                </div>
              ))}
            </div>

            {/* 정답률 바 + 주간 비교 */}
            <div style={{ marginTop: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, fontWeight: 700, marginBottom: 4 }}>
                <span>정답률 {overall}%{totalUnknown > 0 && <span style={{ color: C.red, fontWeight: 600 }}> · 모름 {totalUnknown}개</span>}</span>
                {weekDelta != null && (
                  <span style={{ color: weekDelta >= 0 ? C.green : C.red }}>
                    {weekDelta >= 0 ? '▲' : '▼'} 지난 7일 평균({weekAvg}점) 대비 {weekDelta >= 0 ? '+' : ''}{weekDelta}점
                  </span>
                )}
              </div>
              <div style={{ height: 10, borderRadius: 6, background: '#eceff3', overflow: 'hidden' }}>
                <div style={{ width: `${overall}%`, height: '100%', borderRadius: 6,
                  background: `linear-gradient(90deg, ${C.blue}, ${C.blueDark})` }} />
              </div>
            </div>

            {/* 오늘 수업 내용 */}
            {covered.length > 0 && (
              <div style={{ marginTop: 12 }}>
                <div style={{ fontSize: 12, fontWeight: 800, marginBottom: 6 }}>📚 오늘 수업 내용</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {covered.slice(0, 4).map((u, i) => (
                    <span key={i} style={{ background: C.blueSoft, color: C.blueDark, borderRadius: 999,
                      padding: '3px 10px', fontSize: 11.5, fontWeight: 700 }}>{u.name} · {u.n}문항</span>
                  ))}
                  {covered.length > 4 && <span style={{ fontSize: 11.5, color: C.ink2, alignSelf: 'center' }}>외 {covered.length - 4}개 단원</span>}
                </div>
              </div>
            )}

            {/* 학습 내역 */}
            <div style={{ marginTop: 12, border: `1px solid ${C.line}`, borderRadius: 12, overflow: 'hidden' }}>
              {rows.map((r, i) => (
                <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px',
                  borderTop: i ? `1px solid ${C.line}` : 'none', fontSize: 13 }}>
                  <span>{r.icon}</span>
                  <span style={{ flex: 1, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {r.name}{r.sub && <span style={{ fontWeight: 400, color: C.ink2 }}> {r.sub}</span>}
                  </span>
                  <span style={{ color: C.ink2, fontSize: 12 }}>{r.correct}/{r.total}</span>
                  <span style={{ fontWeight: 900, color: C.blueDark, minWidth: 38, textAlign: 'right' }}>{r.score}점</span>
                </div>
              ))}
            </div>
          </>
        )}

        {totalSolved > 0 && pendingToday > 0 && (
          <div style={{ ...boxStyle, background: C.amberSoft, marginTop: 12, color: C.amber, fontSize: 12 }}>
            ⏳ AI 채점 승인 대기 {pendingToday}문항은 선생님 확인 후 점수에 반영됩니다.
          </div>
        )}
        {/* 🪜 오늘 승강제 — 그날 푼 유형의 단계 변화 (2026-10-06 명수쌤 지시) */}
        {ladders.length > 0 && (
          <div style={{ marginTop: 12 }}>
            <div style={{ fontSize: 12, fontWeight: 800, marginBottom: 6 }}>🪜 오늘 승강제 — {subject}</div>
            <div style={{ display: 'grid', gap: 4 }}>
              {ladders.slice(0, 5).map((t, i) => {
                const up = t.to > t.from, down = t.to < t.from
                const label = t.mastered ? '✓ 마스터'
                  : up ? `${t.from + 1}단계 → ${t.to + 1}단계 ↑`
                  : down ? `${t.from + 1}단계 → ${t.to + 1}단계 ↓`
                  : `${t.to + 1}단계 유지`
                const col = t.mastered || up ? C.green : down ? C.amber : C.ink2
                return (
                  <div key={i} style={{ display: 'flex', alignItems: 'baseline', gap: 6, fontSize: 11.5 }}>
                    <span style={{ color: C.ink2 }}>·</span>
                    <span style={{ fontWeight: 700, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.name}</span>
                    <span style={{ fontWeight: 800, color: col, whiteSpace: 'nowrap' }}>{label}</span>
                    <span style={{ color: C.ink2, whiteSpace: 'nowrap' }}>({t.solved}문제)</span>
                  </div>
                )
              })}
              {ladders.length > 5 && (
                <div style={{ fontSize: 11, color: C.ink2 }}>외 {ladders.length - 5}개 유형</div>
              )}
              {/* 🧍 혼자 푼 문제 — 힌트 없이 푼 결과. 위 «N문제»(숙제 정답률)와 섞지 않는다 */}
              {(() => {
                const n = ladders.reduce((a, t) => a + t.soloN, 0), ok = ladders.reduce((a, t) => a + t.soloOk, 0)
                return n > 0 ? (
                  <div style={{ fontSize: 11.5, fontWeight: 800, marginTop: 2 }}>
                    🧍 혼자 푼 문제 <span style={{ color: ok === n ? C.green : C.amber }}>{n}문제 중 {ok}문제 정답</span>
                    <span style={{ color: C.ink2, fontWeight: 500 }}> (힌트 없이 푼 결과)</span>
                  </div>
                ) : null
              })()}
            </div>
          </div>
        )}

        {/* 취약 유형 */}
        {wrongTypes.length > 0 && (
          <div style={{ marginTop: 12 }}>
            <div style={{ fontSize: 12, fontWeight: 800, marginBottom: 6 }}>🔁 오늘 보완할 유형</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {wrongTypes.slice(0, 4).map((t, i) => (
                <span key={i} style={{ background: C.redSoft, color: C.red, borderRadius: 999, padding: '3px 10px',
                  fontSize: 11.5, fontWeight: 700 }}>{t.name}{t.n > 1 ? ` ×${t.n}` : ''}</span>
              ))}
              {wrongTypes.length > 4 && <span style={{ fontSize: 11.5, color: C.ink2, alignSelf: 'center' }}>외 {wrongTypes.length - 4}개</span>}
            </div>
            <div style={{ fontSize: 11.5, color: C.ink2, marginTop: 5 }}>
              → 오답 유형 문제를 새로 만들어 다시 풀게 할 예정입니다.
            </div>
          </div>
        )}

        {/* 🙋 선생님 도움 요청·설명 완료 (2026-12-06) */}
        {help && (
          <div style={{ ...boxStyle, background: C.amberSoft, marginTop: 12 }}>
            <div style={{ fontWeight: 800, color: C.amber }}>{help.head}</div>
            {help.detail && <div style={{ fontSize: 12, color: C.ink2, marginTop: 2 }}>{help.detail}</div>}
          </div>
        )}

        {/* 선생님 한마디 / 다음 학습 */}
        {comment && (
          <div style={{ ...boxStyle, background: C.amberSoft, marginTop: 12 }}>
            <span style={{ fontWeight: 800, color: C.amber }}>📝 선생님 한마디 </span>
            <span style={{ whiteSpace: 'pre-wrap' }}>{comment}</span>
          </div>
        )}
        {nextPlan && (
          <div style={{ ...boxStyle, background: C.blueSoft, marginTop: comment ? 8 : 12 }}>
            <span style={{ fontWeight: 800, color: C.blueDark }}>📌 다음 학습 </span>
            <span style={{ whiteSpace: 'pre-wrap' }}>{nextPlan}</span>
          </div>
        )}
        {nextSession && (
          <div style={{ ...boxStyle, background: nextSession.isMakeup ? C.amberSoft : C.blueSoft, marginTop: 8 }}>
            <span style={{ fontWeight: 800, color: nextSession.isMakeup ? C.amber : C.blueDark }}>
              📅 다음 수업{nextSession.isMakeup ? '(보강)' : ''} </span>
            <span style={{ fontWeight: 700 }}>{nextSession.label}</span>
            {nextPlanText && <span style={{ color: C.ink2 }}> · {nextPlanText}</span>}
          </div>
        )}

        {/* 푸터 */}
        <div style={{ marginTop: 14, paddingTop: 10, borderTop: `1px solid ${C.line}`,
          display: 'flex', justifyContent: 'space-between', fontSize: 10.5, color: C.ink2 }}>
          <span>{brand} 학습관리 시스템 · 자동 생성</span>
          <span>오늘도 열심히 했습니다 😊</span>
        </div>
      </div>
    </div>
  )
}
