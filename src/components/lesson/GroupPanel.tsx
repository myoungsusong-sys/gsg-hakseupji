import { scoreOfResults } from '../../lib/reportFeed'
import { useUrlTab } from '../../lib/urlState'
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import GroupGrade from './GroupGrade'
import { Link } from 'react-router-dom'
import { isVocaGrading, vocaRangeLabel } from '../../lib/voca'
import { fetchLive, pushNote, type LiveSolve } from '../../lib/live'
import { fetchReplayList, fetchReplay, type ReplayMeta, type ReplaySession, type ReplayStroke } from '../../lib/replay'
import ProblemContent from '../ProblemContent'
import type { DailyConfig, Diff, Grading, Problem, Student, Worksheet } from '../../types'
import { DIFFS, DIFF_LABEL } from '../../types'
import { useStore } from '../../lib/store'
import { probIndex } from '../../lib/probIndex'
import { dateKey, todayKey } from '../../lib/dates'
import { resultTypeId } from '../../lib/drill'
import { ACHIEVEMENT_GRADES, achievementOf } from '../../lib/achievement'
import { CURRICULA, curriculumFor, typeName } from '../../data/curriculum'
import { ConfigModal } from './TodayPanel'

// ── 학년(그룹) 단위 수업 화면 (매쓰플랫 /lesson/*/grade/<학년> 변형) ─────────────
// 좌측 패널에서 학년/반 그룹을 선택하면 학생 대신 이 화면이 뜬다.
// 탭: 학습내역(진도/숙제/학습통계/강의) · 오늘의 학습(전체학생) · 유형분석 · 학습지(목록/현황보드) · 보고서(저장 목록)
// 실시간 모니터링([모니터링] 컬럼)은 별도 인프라 과제로 보류.

type Tab = 'history' | 'today' | 'live' | 'analysis' | 'worksheet' | 'material' | 'solvefb' | 'report'
const TABS: { key: Tab; label: string }[] = [
  { key: 'history', label: '학습내역' },
  { key: 'today', label: '오늘의 학습' },
  { key: 'live', label: '실시간 풀이' },
  { key: 'analysis', label: '유형분석' },
  { key: 'worksheet', label: '학습지' },
  { key: 'material', label: '교재' },
  { key: 'solvefb', label: '풀이피드백' },
  { key: 'report', label: '보고서' },
]

// 정답률 컬러 (매쓰플랫 현황보드·학습통계 범례): 미흡(<60)·보통·우수(≥85)·채점 전
function rateColor(score: number | null): string {
  if (score === null) return 'border-line bg-white text-ink2'          // 채점 전
  if (score >= 85) return 'border-lime-400 bg-lime-100 text-lime-900'  // 우수
  if (score >= 60) return 'border-amber bg-amber-soft text-amber'      // 보통
  return 'border-red-300 bg-red-100 text-red-800'                      // 미흡
}
const RATE_LEGEND = [
  ['미흡', 'bg-red-100 border border-red-300'],
  ['보통', 'bg-amber-soft border border-amber'],
  ['우수', 'bg-lime-100 border border-lime-400'],
  ['채점 전', 'bg-white border border-line'],
] as const

// CSV 다운로드 (Excel 다운로드 등가 — BOM 포함해 엑셀에서 한글 정상)
function downloadCsv(filename: string, rows: (string | number)[][]) {
  const esc = (v: string | number) => `"${String(v).replaceAll('"', '""')}"`
  const csv = '﻿' + rows.map(r => r.map(esc).join(',')).join('\n')
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

function scoreOf(g: Grading | undefined): number | null {
  if (!g || g.results.length === 0) return null
  return scoreOfResults(g.results).score
}

export default function GroupPanel({ label, students }: { label: string; students: Student[] }) {
  const [tab, setTab] = useUrlTab<Tab>('gt', 'history')
  return (
    <div>
      <div className="no-print mb-5 flex flex-wrap items-center gap-x-5 gap-y-1 border-b border-line px-1">
        <h1 className="pb-3 text-lg font-black">{label} <span className="text-sm font-bold text-ink2">전체 {students.length}명</span></h1>
        {TABS.map(t => (
          <button key={t.key} onClick={() => setTab(t.key)}
            className={`-mb-px whitespace-nowrap border-b-2 pb-3 text-[15px] font-bold ${tab === t.key ? 'border-pine text-ink' : 'border-transparent text-ink2 hover:text-ink'}`}>
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'history' && <GroupHistory label={label} students={students} />}
      {tab === 'today' && <GroupToday label={label} students={students} />}
      {tab === 'live' && <GroupLiveMonitor students={students} />}
      {tab === 'analysis' && <GroupAnalysis students={students} />}
      {tab === 'worksheet' && <GroupWorksheets label={label} students={students} />}
      {tab === 'material' && <GroupMaterialBoard label={label} students={students} />}
      {tab === 'solvefb' && <GroupSolveFeedback students={students} />}
      {tab === 'report' && <GroupReports students={students} />}
    </div>
  )
}

/* ═══════════ 학습내역 (서브탭 4종: 진도/숙제/학습통계/강의) ═══════════ */

function GroupHistory({ label, students }: { label: string; students: Student[] }) {
  const { gradings, assignments, worksheets, workbooks, wbItems, problems } = useStore()
  const [sub, setSub] = useState<'진도' | '숙제' | '학습통계' | '강의'>('진도')
  const [date, setDate] = useState(todayKey())
  const [selTarget, setSelTarget] = useState<string | null>(null)
  const [weekOffset, setWeekOffset] = useState(0)
  const [openStat, setOpenStat] = useState<string | null>(null)

  const ids = useMemo(() => new Set(students.map(s => s.id)), [students])
  const nameOf = useMemo(() => new Map(students.map(s => [s.id, s.name])), [students])
  const wsMap = useMemo(() => new Map(worksheets.map(w => [w.id, w])), [worksheets])
  const wbMap = useMemo(() => new Map(workbooks.map(w => [w.id, w])), [workbooks])

  // ── 진도: 그날 그룹 채점을 대상(학습지/교재)별로 묶는다
  const dayTargets = useMemo(() => {
    const m = new Map<string, { key: string; badge: '학습지' | '교재'; name: string; gs: Grading[] }>()
    for (const g of gradings) {
      if (!ids.has(g.studentId) || dateKey(g.date) !== date) continue
      const key = g.worksheetId ?? g.workbookId ?? g.title ?? g.id
      const badge: '학습지' | '교재' = (g.source ?? '교재') === '학습지' ? '학습지' : '교재'
      const name = (g.worksheetId ? wsMap.get(g.worksheetId)?.title : g.workbookId ? wbMap.get(g.workbookId)?.name : g.title) ?? badge
      const cur = m.get(key) ?? { key, badge, name, gs: [] }
      cur.gs.push(g)
      m.set(key, cur)
    }
    return [...m.values()]
  }, [gradings, ids, date, wsMap, wbMap])
  const selected = dayTargets.find(t => t.key === selTarget) ?? dayTargets[0]

  // ── 숙제: 그룹 학생 미채점 숙제
  const pendingHomework = useMemo(() =>
    assignments.filter(a => a.kind === '숙제' && ids.has(a.studentId)
      && !gradings.some(g => g.studentId === a.studentId && g.worksheetId === a.worksheetId)),
  [assignments, ids, gradings])

  // ── 학습통계: 주간(월~일) 학생별 집계
  const week = useMemo(() => {
    const now = new Date()
    const mon = new Date(now)
    mon.setDate(now.getDate() - (now.getDay() + 6) % 7 + weekOffset * 7)
    return Array.from({ length: 7 }, (_, i) => { const d = new Date(mon); d.setDate(mon.getDate() + i); return dateKey(d) })
  }, [weekOffset])
  const weekStats = useMemo(() => {
    const keySet = new Set(week)
    const itemMap = new Map(wbItems.map(i => [i.id, i]))
    const pMap = new Map(problems.map(p => [p.id, p]))
    return students.map(st => {
      let total = 0, correct = 0
      const byDiff: Record<Diff, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }
      for (const g of gradings) {
        if (g.studentId !== st.id || !keySet.has(dateKey(g.date))) continue
        const ws = g.worksheetId ? wsMap.get(g.worksheetId) : undefined
        g.results.forEach((r, i) => {
          if (r.pending) return   // 승인 대기는 점수에 넣지 않는다(scoreOfResults 와 같은 기준)
          total++
          if (r.correct) correct++
          let d: Diff = 3
          if (ws) d = pMap.get(r.itemId ?? ws.problemIds[i] ?? '')?.diff ?? 3
          else if (r.itemId) d = itemMap.get(r.itemId)?.diff ?? 3
          byDiff[d]++
        })
      }
      return { st, total, rate: total ? Math.round(correct / total * 100) : null, byDiff }
    })
  }, [students, gradings, week, wsMap, wbItems, problems])
  const avgTotal = weekStats.length ? Math.round(weekStats.reduce((a, r) => a + r.total, 0) / weekStats.length) : 0
  const rated = weekStats.filter(r => r.rate !== null)
  const avgRate = rated.length ? Math.round(rated.reduce((a, r) => a + (r.rate ?? 0), 0) / rated.length) : 0

  const mmdd = (d: string) => d.slice(5).replace('-', '.')

  return (
    <div>
      {/* 서브탭 + 날짜 네비 */}
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="flex rounded-xl border border-line bg-white p-1 text-sm font-bold">
          {(['진도', '숙제', '학습통계', '강의'] as const).map(s => (
            <button key={s} onClick={() => setSub(s)}
              className={`rounded-lg px-4 py-1.5 ${sub === s ? 'bg-pine text-paper' : 'text-ink2 hover:text-ink'}`}>{s}</button>
          ))}
        </div>
        <div className="grow" />
        {sub === '진도' && (
          <input type="date" value={date} onChange={e => { setDate(e.target.value); setSelTarget(null) }}
            className="rounded-lg border border-line px-3 py-1.5 text-sm" />
        )}
      </div>

      {sub === '진도' && (
        dayTargets.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-line bg-white/60 p-12 text-center text-sm text-ink2">
            이 날짜에 {label} 학생들의 채점 기록이 없습니다.
          </div>
        ) : (
          <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
            <aside className="grid h-fit gap-2">
              {dayTargets.map(t => (
                <button key={t.key} onClick={() => setSelTarget(t.key)}
                  className={`rounded-xl border p-3 text-left ${selected?.key === t.key ? 'border-pine bg-pine-soft/50' : 'border-line bg-white hover:border-pine'}`}>
                  <span className={`rounded px-1.5 py-0.5 text-[11px] font-bold ${t.badge === '학습지' ? 'bg-amber-soft text-amber' : 'bg-pine-soft text-pine-dark'}`}>{t.badge}</span>
                  <div className="mt-1 text-sm font-bold leading-snug">{t.name}</div>
                  <div className="text-xs text-ink2">{t.gs.length}명</div>
                </button>
              ))}
            </aside>
            <div className="grid h-fit gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {selected?.gs.map(g => {
                const s = scoreOf(g) ?? 0
                const correct = g.results.filter(r => r.correct).length
                const wrong = g.results.length - correct
                const C = 2 * Math.PI * 22
                return (
                  <div key={g.id} className="rounded-2xl border border-line bg-white p-4">
                    <div className="mb-2 flex items-center gap-2">
                      <b>{nameOf.get(g.studentId) ?? '학생'}</b>
                      <span className="text-[11px] font-bold text-pine">● 채점 완료</span>
                    </div>
                    <div className="flex items-center gap-4">
                      {/* 정답률 도넛 */}
                      <svg viewBox="0 0 56 56" className="h-14 w-14 shrink-0">
                        <circle cx="28" cy="28" r="22" fill="none" stroke="var(--color-line)" strokeWidth="6" />
                        <circle cx="28" cy="28" r="22" fill="none" stroke="var(--color-pine)" strokeWidth="6"
                          strokeDasharray={`${C * s / 100} ${C}`} strokeLinecap="round" transform="rotate(-90 28 28)" />
                        <text x="28" y="32" textAnchor="middle" fontSize="12" fontWeight="900" fill="var(--color-pine-dark)">{s}%</text>
                      </svg>
                      <div className="text-xs text-ink2">
                        {(g.pageFrom != null || isVocaGrading(g)) && <div>진도 {isVocaGrading(g) ? vocaRangeLabel(g) : `${g.pageFrom}P~${g.pageTo ?? g.pageFrom}P`}</div>}
                        <div>채점 문제 수 <b className="text-ink">{g.results.length}문제</b></div>
                        <div><span className="font-bold text-pine">○{correct}</span> <span className="ml-1 font-bold text-clay">✗{wrong}</span></div>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )
      )}

      {sub === '숙제' && (
        pendingHomework.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-line bg-white/60 p-12 text-center text-sm text-ink2">
            숙제 내역이 없습니다.
            <div className="mt-2">
              <button onClick={() => alert('숙제 내기 방법\n\n수업 > 학습지 탭에서 학습지를 체크하고 하단 바의 [숙제 내기]를 누르거나, 행의 [숙제내기] 버튼을 누르세요.')}
                className="text-xs font-semibold text-pine hover:underline">숙제는 어떻게 내주나요?</button>
            </div>
          </div>
        ) : (
          <div className="grid gap-2">
            {pendingHomework.map(a => (
              <div key={a.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-white px-4 py-2.5 text-sm">
                <b>{nameOf.get(a.studentId)}</b>
                <span className="rounded bg-stone-200 px-1.5 py-0.5 text-[11px] font-bold text-stone-700">숙제</span>
                <span className="font-semibold">{wsMap.get(a.worksheetId)?.title ?? '삭제된 학습지'}</span>
                <div className="grow" />
                <span className="text-xs text-ink2">{dateKey(a.date)} 출제 · 미채점</span>
              </div>
            ))}
          </div>
        )
      )}

      {sub === '학습통계' && (
        <div className="rounded-2xl border border-line bg-white p-5">
          <div className="mb-3 flex flex-wrap items-center gap-3 text-sm">
            <button onClick={() => setWeekOffset(o => o - 1)} className="rounded-lg border border-line px-2 py-1 text-xs font-bold hover:bg-paper2">←</button>
            <b>{weekOffset === 0 ? '이번 주' : ''} {mmdd(week[0])} ~ {mmdd(week[6])}</b>
            <button onClick={() => setWeekOffset(o => o + 1)} disabled={weekOffset >= 0}
              className="rounded-lg border border-line px-2 py-1 text-xs font-bold hover:bg-paper2 disabled:opacity-30">→</button>
            {weekOffset !== 0 && (
              <button onClick={() => setWeekOffset(0)} className="rounded-lg border border-line px-2.5 py-1 text-xs font-bold text-pine hover:bg-pine-soft">이번주</button>
            )}
            <div className="mx-2 flex items-center gap-2 text-xs text-ink2">
              {RATE_LEGEND.filter(([t]) => t !== '채점 전').map(([t, cls]) => (
                <span key={t} className="flex items-center gap-1"><span className={`inline-block h-3 w-3 rounded ${cls}`} />{t}</span>
              ))}
            </div>
            <div className="grow" />
            <button
              onClick={() => downloadCsv(`학습통계_${label}_${week[0]}.csv`, [
                ['학생명', '푼 문제 수', '정답률(%)', ...DIFFS.map(d => `난이도 ${DIFF_LABEL[d]}`)],
                ...weekStats.map(r => [r.st.name, r.total, r.rate ?? '', ...DIFFS.map(d => r.byDiff[d])]),
              ])}
              className="rounded-lg border border-pine px-3 py-1.5 text-xs font-bold text-pine hover:bg-pine-soft">
              Excel 다운로드
            </button>
          </div>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-ink2">
                <th className="py-1.5">학생명</th>
                <th>푼 문제 수 <span className="font-normal">(평균 {avgTotal}문제)</span></th>
                <th>정답률 <span className="font-normal">(평균 {avgRate}%)</span></th>
                <th>난이도별 푼 문제수 비율</th>
              </tr>
            </thead>
            <tbody>
              {weekStats.map(r => (
                <Fragment key={r.st.id}>
                  <tr className="border-b border-line/50">
                    <td className="py-2 font-semibold">{r.st.name}</td>
                    <td className="py-2">{r.total}문제</td>
                    <td className="py-2">
                      <span className={`rounded-lg border px-2 py-0.5 text-xs font-bold ${rateColor(r.rate)}`}>
                        {r.rate !== null ? `${r.rate}%` : '채점 전'}
                      </span>
                    </td>
                    <td className="py-2 pr-2">
                      <button onClick={() => setOpenStat(openStat === r.st.id ? null : r.st.id)}
                        className="flex h-4 w-full max-w-56 overflow-hidden rounded bg-paper2" title="누르면 상세 정보를 볼 수 있습니다">
                        {DIFFS.map(d => r.byDiff[d] > 0 && (
                          <span key={d} style={{ width: `${r.byDiff[d] / Math.max(1, r.total) * 100}%` }}
                            className={['bg-stone-300', 'bg-pine/50', 'bg-amber/70', 'bg-orange-400', 'bg-red-400'][d - 1]} />
                        ))}
                      </button>
                    </td>
                  </tr>
                  {openStat === r.st.id && (
                    <tr className="border-b border-line/50 bg-paper2/60">
                      <td colSpan={4} className="px-2 py-1.5 text-xs text-ink2">
                        {DIFFS.map(d => `${DIFF_LABEL[d]} ${r.byDiff[d]}문제`).join(' · ')}
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-[11px] text-ink2">난이도별 푼 문제수를 누르면 상세 정보를 볼 수 있습니다!</p>
        </div>
      )}

      {sub === '강의' && (
        <div className="rounded-2xl border border-dashed border-line bg-white/60 p-12 text-center text-sm text-ink2">
          강의 출제내역이 없습니다.
        </div>
      )}
    </div>
  )
}

/* ═══════════ 오늘의 학습 (전체학생) ═══════════ */

function GroupToday({ label, students }: { label: string; students: Student[] }) {
  const { assignments, worksheets, gradings, setDailyConfig, dailyConfigs } = useStore()
  const [date, setDate] = useState(todayKey())
  const [setting, setSetting] = useState(false)

  const wsMap = useMemo(() => new Map(worksheets.map(w => [w.id, w])), [worksheets])
  const rows = useMemo(() => students.map(st => {
    const dayAs = assignments.filter(a => a.studentId === st.id && dateKey(a.date) === date)
    let solved = 0, scoreSum = 0, scoreN = 0
    for (const a of dayAs) {
      const g = gradings.find(x => x.studentId === st.id && x.worksheetId === a.worksheetId)
      if (g && g.results.length) {
        solved++
        scoreSum += g.results.filter(r => r.correct).length / g.results.length * 100
        scoreN++
      }
    }
    return { st, issued: dayAs.length, solved, score: scoreN ? Math.round(scoreSum / scoreN) : null, titles: dayAs.map(a => wsMap.get(a.worksheetId)?.title ?? '') }
  }), [students, assignments, gradings, date, wsMap])

  const [y, m, d] = date.split('-')
  const first = students[0]

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="text-sm font-black">{label} 전체학생 — 오늘의 학습 결과를 확인하세요.</div>
        <div className="grow" />
        <span className="text-sm font-bold">{y}년 {Number(m)}월 {Number(d)}일</span>
        <input type="date" value={date} onChange={e => setDate(e.target.value)} className="rounded-lg border border-line px-3 py-1.5 text-sm" />
        {date !== todayKey() && (
          <button onClick={() => setDate(todayKey())} className="rounded-lg border border-line px-2.5 py-1.5 text-xs font-bold text-pine hover:bg-pine-soft">오늘</button>
        )}
        <button onClick={() => setSetting(true)}
          className="rounded-lg bg-pine px-4 py-2 text-sm font-bold text-paper hover:brightness-105">
          ⚙ 전체학생 학습 설정하기
        </button>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-line bg-white">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs text-ink2">
              <th className="px-4 py-2.5">학생명</th><th>푼 문제/출제된 문제수</th><th>점수</th><th>출제 학습지</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.st.id} className="border-b border-line/50 last:border-0">
                <td className="px-4 py-2.5 font-semibold">{r.st.name}</td>
                <td className="py-2.5">{r.issued === 0 ? <span className="text-ink2">—</span> : r.solved === 0 ? <span className="text-ink2">시작 전</span> : `${r.solved}/${r.issued}`}</td>
                <td className="py-2.5 font-bold text-pine-dark">{r.score !== null ? `${r.score}점` : <span className="font-semibold text-ink2">{r.issued ? '시작 전' : '—'}</span>}</td>
                <td className="max-w-[220px] truncate py-2.5 pr-3 text-xs text-ink2">{r.titles.join(', ') || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* 전체학생 일괄 설정 — 오늘의 학습 설정 모달을 그룹 전원에 적용 */}
      {setting && first && (
        <ConfigModal
          student={first}
          initial={dailyConfigs[first.id]}
          onSave={(cfg: DailyConfig) => {
            for (const st of students) setDailyConfig(st.id, cfg)
            setSetting(false)
            alert(`${label} 학생 ${students.length}명에게 오늘의 학습 설정을 일괄 적용했습니다.`)
          }}
          onClose={() => setSetting(false)}
        />
      )}
    </div>
  )
}

/* ═══════════ 유형분석 (그룹 합산 — 원본 학년 화면: 보고서 버튼 없음) ═══════════ */

function GroupAnalysis({ students }: { students: Student[] }) {
  const { gradings, wbItems, ensureCourse } = useStore()
  const [courseId, setCourseId] = useState(() => CURRICULA.find(c => c.grade === students[0]?.grade)?.id ?? 'm1-1')
  useEffect(() => { ensureCourse(courseId) }, [courseId, ensureCourse])
  const course = curriculumFor(courseId)
  const ids = useMemo(() => new Set(students.map(s => s.id)), [students])

  // 그룹 전체 채점을 유형별 합산
  const statMap = useMemo(() => {
    const itemMap = new Map(wbItems.map(i => [i.id, i]))
    const m = new Map<string, { wrong: number; total: number }>()
    for (const g of gradings) {
      if (!ids.has(g.studentId)) continue
      for (const r of g.results) {
        const t = resultTypeId(r, itemMap)
        if (!t) continue
        const cur = m.get(t) ?? { wrong: 0, total: 0 }
        cur.total++
        if (!r.correct) cur.wrong++
        m.set(t, cur)
      }
    }
    return m
  }, [gradings, ids, wbItems])

  const sections = useMemo(() => {
    const out: { key: string; title: string; rows: { id: string; name: string }[] }[] = []
    for (const u of course.units)
      for (const m of u.mids) {
        const all = m.subs.flatMap(s => s.types)
        if (!all.some(t => statMap.has(t.id))) continue
        out.push({ key: m.id, title: `${u.name} | ${m.name}`, rows: all })
      }
    return out
  }, [course, statMap])

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-3 text-sm">
        <select value={courseId} onChange={e => setCourseId(e.target.value)}
          className="rounded-lg border border-line px-3 py-2 font-semibold">
          {CURRICULA.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
        <span className="text-xs text-ink2">그룹 전체 채점을 합산한 유형별 성취도입니다.</span>
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink2">
        {ACHIEVEMENT_GRADES.map(g => (
          <span key={g.key} className="flex items-center gap-1">
            <span className={`inline-block h-3 w-3 rounded ${g.dot}`} />{g.name}
          </span>
        ))}
      </div>
      {sections.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line bg-white/60 p-12 text-center text-sm text-ink2">
          이 과정에 그룹 채점 데이터가 없습니다.
        </div>
      ) : sections.map(sec => (
        <div key={sec.key} className="mb-4 rounded-2xl border border-line bg-white p-4">
          <div className="mb-2 text-sm font-black">{sec.title}</div>
          <div className="flex flex-wrap gap-1.5">
            {sec.rows.map(t => {
              const s = statMap.get(t.id)
              const g = achievementOf(s)
              return (
                <span key={t.id} title={s ? `${g.name} — 채점 ${s.total} · 오답 ${s.wrong}` : g.name}
                  className={`rounded-lg px-2 py-1 text-xs font-semibold ${g.cls}`}>
                  {t.name}{s && <span className="ml-1 opacity-75">{Math.round((1 - s.wrong / s.total) * 100)}%</span>}
                </span>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}

/* ═══════════ 교재 현황 보드 — 교재 이름별로 쪽 × 학생 점수 칩 + Excel (2026-11-20) ═══════════
   학생마다 배정된 교재는 따로 등록돼 있어(같은 책이라도 교재 id 가 다르다) 이름으로 묶는다. */
function GroupMaterialBoard({ label, students }: { label: string; students: Student[] }) {
  const { gradings, workbooks } = useStore()
  const boards = useMemo(() => {
    const ids = new Set(students.map(s => s.id))
    const wbName = new Map(workbooks.map(w => [w.id, w.name]))
    // 교재 이름 → 쪽 → 학생 → [맞은 수, 채점 수] (같은 쪽을 다시 채점했으면 최신 것)
    const by = new Map<string, Map<number, Map<string, { ok: number; n: number; date: string }>>>()
    for (const g of gradings) {
      if (!ids.has(g.studentId) || (g.source ?? '교재') !== '교재' || !g.workbookId || g.results.length === 0) continue
      const name = wbName.get(g.workbookId) ?? g.title
      if (!name) continue
      const from = g.pageFrom ?? 0, to = g.pageTo ?? from
      const pages = by.get(name) ?? new Map(); by.set(name, pages)
      // 여러 쪽을 한 번에 채점한 기록은 시작 쪽 줄에 «from~to» 로 모은다
      const row = pages.get(from) ?? new Map(); pages.set(from, row)
      const cur = row.get(g.studentId)
      if (!cur || g.date > cur.date) row.set(g.studentId, { ok: g.results.filter(r => r.correct).length, n: g.results.length, date: g.date, ...(to !== from ? { to } : {}) } as never)
    }
    return [...by].map(([name, pages]) => ({ name, rows: [...pages].sort((a, b) => a[0] - b[0]) }))
  }, [gradings, workbooks, students])

  function exportCsv() {
    const rows: (string | number)[][] = [['교재', '쪽', ...students.map(s => s.name)]]
    for (const b of boards) for (const [page, row] of b.rows) {
      rows.push([b.name, page, ...students.map(s => { const c = row.get(s.id); return c ? Math.round(c.ok / c.n * 100) : '' })])
    }
    downloadCsv(`교재현황보드_${label}.csv`, rows)
  }

  if (boards.length === 0) {
    return <div className="rounded-2xl border border-dashed border-line bg-white/60 p-12 text-center text-sm text-ink2">{label} 학생들의 교재 채점 기록이 아직 없습니다.</div>
  }
  return (
    <div data-material-board>
      <div className="mb-3 flex flex-wrap items-center gap-3 text-xs text-ink2">
        <span className="flex items-center gap-2">교재 현황 보드 — 정답률 컬러:
          {RATE_LEGEND.map(([t, cls]) => <span key={t} className="flex items-center gap-1"><span className={`inline-block h-3 w-3 rounded ${cls}`} />{t}</span>)}
        </span>
        <div className="grow" />
        <button onClick={exportCsv} className="rounded-lg border border-pine px-3 py-1.5 text-xs font-bold text-pine hover:bg-pine-soft">Excel 다운로드</button>
      </div>
      <div className="grid gap-4">
        {boards.map(b => (
          <div key={b.name} className="overflow-x-auto rounded-2xl border border-line bg-white">
            <div className="border-b border-line bg-paper2/60 px-4 py-2 text-sm font-bold">{b.name} <span className="font-normal text-ink2">· 채점한 쪽 {b.rows.length}개</span></div>
            <table className="w-full text-sm">
              <thead><tr className="border-b border-line text-xs text-ink2">
                <th className="px-4 py-2 text-left">쪽</th>
                {students.map(s => <th key={s.id} className="px-2 py-2 text-center">{s.name}</th>)}
              </tr></thead>
              <tbody>
                {b.rows.map(([page, row]) => (
                  <tr key={page} className="border-b border-line/50 last:border-0">
                    <td className="whitespace-nowrap px-4 py-1.5 font-semibold tabular-nums">{page}쪽</td>
                    {students.map(s => {
                      const c = row.get(s.id)
                      const score = c ? Math.round(c.ok / c.n * 100) : null
                      return (
                        <td key={s.id} className="px-1 py-1 text-center">
                          <span data-chip className={`inline-block min-w-14 rounded-lg border px-2 py-0.5 text-xs font-bold ${rateColor(score)}`} title={c ? `${c.n}문제 중 ${c.ok}문제 맞음` : '채점 전'}>
                            {score !== null ? `${score}점` : '·'}
                          </span>
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </div>
    </div>
  )
}

/* ═══════════ 학습지 (목록 / 현황보드 + Excel) ═══════════ */

function GroupWorksheets({ label, students }: { label: string; students: Student[] }) {
  const { assignments, worksheets, gradings } = useStore()
  const [view, setView] = useState<'list' | 'board'>('list')
  const [excludeDrill, setExcludeDrill] = useState(false)
  // 그룹 채점 — 학습지 한 장을 받은 학생들의 채점 칸을 나란히 연다
  const [gradeWsId, setGradeWsId] = useState<string | null>(null)

  const ids = useMemo(() => new Set(students.map(s => s.id)), [students])
  const DRILL_TAGS = ['오답', '오답학습', '심화학습', '복습', '취약유형', '기간별 오답', '학습지 오답', '교재 오답', '단원별 취약']

  // 그룹에 출제된 학습지 (학생별 최신 채점 점수 포함)
  const rows = useMemo(() => {
    const byWs = new Map<string, { ws: Worksheet; date: string; studentIds: Set<string> }>()
    for (const a of assignments) {
      if (!ids.has(a.studentId)) continue
      const ws = worksheets.find(w => w.id === a.worksheetId)
      if (!ws || ws.deletedAt) continue
      const cur = byWs.get(ws.id) ?? { ws, date: a.date, studentIds: new Set<string>() }
      if (a.date < cur.date) cur.date = a.date
      cur.studentIds.add(a.studentId)
      byWs.set(ws.id, cur)
    }
    let list = [...byWs.values()]
    if (excludeDrill) list = list.filter(r => !r.ws.tags.some(t => DRILL_TAGS.includes(t)) && !r.ws.supplement)
    return list
      .map(r => ({
        ...r,
        scores: students.filter(s => r.studentIds.has(s.id)).map(s => {
          let latest: Grading | undefined
          for (const g of gradings) {
            if (g.studentId !== s.id || g.source !== '학습지' || g.worksheetId !== r.ws.id) continue
            if (!latest || g.date > latest.date) latest = g
          }
          return { student: s, score: scoreOf(latest) }
        }),
      }))
      .sort((a, b) => b.date.localeCompare(a.date))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assignments, worksheets, gradings, ids, students, excludeDrill])

  function exportCsv() {
    downloadCsv(`학습지현황보드_${label}.csv`, [
      ['출제일', '학습지명', ...students.map(s => s.name)],
      ...rows.map(r => [
        dateKey(r.date), r.ws.title,
        ...students.map(s => {
          const cell = r.scores.find(x => x.student.id === s.id)
          return cell ? (cell.score !== null ? cell.score : '채점 전') : ''
        }),
      ]),
    ])
  }

  const gradeRow = gradeWsId ? rows.find(r => r.ws.id === gradeWsId) : null
  if (gradeRow) {
    return <GroupGrade ws={gradeRow.ws} students={students.filter(s => gradeRow.studentIds.has(s.id))} onClose={() => setGradeWsId(null)} />
  }

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-3 text-sm">
        <div className="flex rounded-xl border border-line bg-white p-1 text-sm font-bold">
          {([['list', '목록'], ['board', '현황']] as const).map(([v, t]) => (
            <button key={v} onClick={() => setView(v)}
              className={`rounded-lg px-4 py-1.5 ${view === v ? 'bg-pine text-paper' : 'text-ink2 hover:text-ink'}`}>{t}</button>
          ))}
        </div>
        <label className="flex cursor-pointer items-center gap-1.5 font-semibold text-ink2">
          <input type="checkbox" checked={excludeDrill} onChange={e => setExcludeDrill(e.target.checked)} />
          오답∙복습학습지 제외
        </label>
        <div className="grow" />
        {view === 'board' && (
          <>
            <span className="flex items-center gap-2 text-xs text-ink2">
              학습지 현황보드 — 정답률 컬러:
              {RATE_LEGEND.map(([t, cls]) => (
                <span key={t} className="flex items-center gap-1"><span className={`inline-block h-3 w-3 rounded ${cls}`} />{t}</span>
              ))}
            </span>
            <button onClick={exportCsv}
              className="rounded-lg border border-pine px-3 py-1.5 text-xs font-bold text-pine hover:bg-pine-soft">
              Excel 다운로드
            </button>
          </>
        )}
      </div>

      {rows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line bg-white/60 p-12 text-center text-sm text-ink2">
          {label} 학생들에게 출제한 학습지가 없습니다.
        </div>
      ) : view === 'list' ? (
        <div className="overflow-x-auto rounded-2xl border border-line bg-white">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-ink2">
                <th className="px-3 py-2.5">학년</th><th>태그</th><th>학습지명</th><th>출제일</th><th>미리보기</th><th>출제</th><th className="pr-3">채점</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(r => {
                const done = r.scores.filter(s => s.score !== null)
                const avg = done.length ? Math.round(done.reduce((a, s) => a + (s.score ?? 0), 0) / done.length) : null
                return (
                  <tr key={r.ws.id} className="border-b border-line/50 last:border-0">
                    <td className="whitespace-nowrap px-3 py-2.5">
                      <div className="font-semibold">{r.ws.grade.split('-')[0]}</div>
                      <div className="text-[11px] text-ink2">(22개정)</div>
                    </td>
                    <td className="py-2.5">
                      <div className="flex max-w-40 flex-wrap gap-1">
                        {r.ws.tags.map(t => <span key={t} className="rounded bg-paper2 px-1.5 py-0.5 text-[11px] text-ink2">{t}</span>)}
                      </div>
                    </td>
                    <td className="py-2.5 pr-3">
                      <b>{r.ws.title}</b>
                      <div className="text-xs text-pine">{r.ws.problemIds.length}문제</div>
                    </td>
                    <td className="whitespace-nowrap py-2.5 text-ink2">{dateKey(r.date).slice(2).replace(/-/g, '.')}</td>
                    <td className="py-2.5">
                      <Link to={`/worksheet/${r.ws.id}`} className="rounded-lg border border-line px-2.5 py-1 text-xs font-semibold hover:bg-paper2">미리보기</Link>
                    </td>
                    <td className="whitespace-nowrap py-2.5 text-xs text-ink2">{r.studentIds.size}명</td>
                    <td className="whitespace-nowrap py-2.5 pr-3">
                      <button onClick={() => setGradeWsId(r.ws.id)} title="학생들의 채점 칸을 나란히 놓고 채점합니다"
                        className={`rounded-lg px-2.5 py-1 text-xs font-bold ${avg !== null ? 'border border-line text-ink hover:bg-paper2' : 'bg-pine text-paper'}`}>
                        {avg !== null ? <>이어 채점 · {done.length}/{r.studentIds.size}명 · 평균 <b className="text-pine-dark">{avg}점</b></> : '채점'}
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid gap-3">
          {rows.map(r => (
            <div key={r.ws.id} className="rounded-2xl border border-line bg-white p-4">
              <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
                <span className="text-xs text-ink2">{dateKey(r.date).slice(2).replace(/-/g, '.')}</span>
                <b>{r.ws.title}</b>
                <span className="text-xs text-pine">{r.ws.problemIds.length}문제</span>
                <div className="grow" />
                <span className="text-xs text-ink2">출제 {r.studentIds.size}명</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {r.scores.map(({ student: s, score }) => (
                  <span key={s.id}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-bold ${rateColor(score)}`}>
                    {score !== null ? `${score}점` : '채점 전'} <span className="font-semibold opacity-80">{s.name}</span>
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/* ═══════════ 보고서 (그룹 학생들의 저장 보고서 목록) ═══════════ */

function GroupReports({ students }: { students: Student[] }) {
  const { savedReports, removeSavedReport } = useStore()
  const [q, setQ] = useState('')
  const ids = useMemo(() => new Set(students.map(s => s.id)), [students])
  const nameOf = useMemo(() => new Map(students.map(s => [s.id, s.name])), [students])
  const KIND_LABEL = { daily: '일일 보고지', monthly: '월간 보고서', analysis: '유형분석 보고서' } as const

  const rows = savedReports.filter(r => ids.has(r.studentId))
    .filter(r => !q.trim() || r.name.includes(q.trim()) || (nameOf.get(r.studentId) ?? '').includes(q.trim()))

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="보고서명·학생 검색"
          className="w-56 rounded-lg border border-line px-3 py-2 text-sm" />
        <span className="text-xs text-ink2">보고서 저장은 각 학생의 보고서 탭 [💾 보고서 저장]에서 합니다.</span>
      </div>
      {rows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line bg-white/60 p-12 text-center text-sm text-ink2">
          아직 만들어진 보고서가 없습니다. 새로운 보고서를 만들어보세요.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-line bg-white">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-ink2">
                <th className="px-4 py-2.5">이름</th><th>보고서명</th><th>종류</th><th>기간</th><th>생성일</th><th className="pr-4 text-right">관리</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.id} className="border-b border-line/50 last:border-0">
                  <td className="px-4 py-2.5 font-semibold">{nameOf.get(r.studentId)}</td>
                  <td className="py-2.5 font-bold">{r.name}</td>
                  <td className="py-2.5 text-xs text-ink2">{KIND_LABEL[r.kind]}</td>
                  <td className="py-2.5 text-xs text-ink2">{r.period}</td>
                  <td className="py-2.5 text-xs text-ink2">{dateKey(r.createdAt).slice(2).replace(/-/g, '.')} 생성</td>
                  <td className="py-2.5 pr-4 text-right">
                    <button onClick={() => { if (confirm(`'${r.name}' 보고서를 삭제할까요?`)) removeSavedReport(r.id) }}
                      className="rounded-lg border border-line px-2.5 py-1 text-xs font-semibold text-clay hover:bg-red-50">삭제</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

/* ═══════════ 풀이피드백 (반 전체 베끼기 의심 한눈에 보기) ═══════════ */

function fmtTime2(iso: string): string {
  try { return new Date(iso).toLocaleString('ko-KR', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) }
  catch { return '' }
}

function GroupSolveFeedback({ students }: { students: Student[] }) {
  const { solveFeedbacks, worksheets, problems } = useStore()
  const ids = useMemo(() => new Set(students.map(s => s.id)), [students])
  const nameOf = useMemo(() => new Map(students.map(s => [s.id, s.name])), [students])
  const groupFb = useMemo(() => solveFeedbacks.filter(f => ids.has(f.studentId)), [solveFeedbacks, ids])

  const perStudent = useMemo(() => students.map(s => {
    const fs = groupFb.filter(f => f.studentId === s.id)
    return { s, total: fs.length, suspect: fs.filter(f => !f.hasWork).length, last: fs.length ? [...fs].sort((a, b) => b.at.localeCompare(a.at))[0].at : '' }
  }).filter(x => x.total > 0).sort((a, b) => b.suspect - a.suspect || b.total - a.total), [students, groupFb])

  const suspectItems = useMemo(() => groupFb.filter(f => !f.hasWork).sort((a, b) => b.at.localeCompare(a.at)), [groupFb])
  const studentsWithSuspect = new Set(suspectItems.map(f => f.studentId)).size

  const wsName = (id: string) => worksheets.find(w => w.id === id)?.title ?? '학습지'
  const probNo = (wsId: string, pid: string) => { const w = worksheets.find(x => x.id === wsId); const i = w ? w.problemIds.indexOf(pid) : -1; return i >= 0 ? i + 1 : null }
  const probType = (pid: string) => { const p = probIndex(problems).get(pid); return p ? typeName(p.typeId) : '' }

  if (groupFb.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-line bg-white/60 p-12 text-center text-sm text-ink2">
        아직 이 반의 풀이 피드백이 없습니다. 학생들이 학생앱에서 <b>‘✏️ 풀이 쓰고 AI 피드백 받기’</b>로 풀이를 올리면 반 전체가 한눈에 모입니다.
      </div>
    )
  }

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3 text-sm">
        <span className="font-bold">반 전체 풀이 피드백 <b className="text-pine">{groupFb.length}</b>건</span>
        <span className={`rounded-md px-2.5 py-1 text-xs font-bold ${suspectItems.length ? 'bg-amber-soft text-amber' : 'bg-pine-soft text-pine-dark'}`}>
          {suspectItems.length ? `⚠️ 베끼기 의심 ${suspectItems.length}건 · ${studentsWithSuspect}명` : '✅ 베끼기 의심 없음'}
        </span>
      </div>

      {/* 학생별 요약 (베끼기 의심 많은 순) */}
      <div className="mb-5 overflow-hidden rounded-2xl border border-line">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line bg-paper2 text-left text-xs text-ink2">
              <th className="px-3 py-2">학생</th><th>풀이 피드백</th><th>베끼기 의심</th><th>최근</th>
            </tr>
          </thead>
          <tbody>
            {perStudent.map(x => (
              <tr key={x.s.id} className={`border-b border-line/50 ${x.suspect > 0 ? 'bg-amber-soft/30' : ''}`}>
                <td className="px-3 py-2 font-bold">{x.s.name}</td>
                <td>{x.total}건</td>
                <td className={x.suspect > 0 ? 'font-bold text-amber' : 'text-ink2'}>{x.suspect > 0 ? `⚠️ ${x.suspect}건` : '—'}</td>
                <td className="text-xs text-ink2">{fmtTime2(x.last)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* 베끼기 의심 목록 */}
      {suspectItems.length > 0 && (
        <>
          <div className="mb-2 text-sm font-bold text-amber">⚠️ 베끼기 의심 — 과정 없이 답만 제출</div>
          <div className="grid gap-2">
            {suspectItems.map(f => {
              const no = probNo(f.worksheetId, f.problemId)
              return (
                <div key={f.id} className="rounded-xl border border-amber bg-amber-soft/40 p-3">
                  <div className="mb-1 flex flex-wrap items-center gap-2 text-sm">
                    <b>{nameOf.get(f.studentId) ?? '학생'}</b>
                    <span className="text-ink2">·</span>
                    <span>{wsName(f.worksheetId)}</span>
                    {no != null && <span className="rounded bg-white px-1.5 py-0.5 text-xs font-bold text-ink2">{no}번</span>}
                    <span className="text-xs text-ink2">{probType(f.problemId)}</span>
                    <div className="grow" />
                    <span className="text-xs text-ink2">{fmtTime2(f.at)}</span>
                  </div>
                  <p className="text-xs leading-relaxed text-ink2">{f.feedback}</p>
                </div>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}

/* ═══════════ 실시간 풀이 모니터링 (여러 학생 한 화면 + 첨삭) ═══════════ */

function agoText(at: number, _tick: number): string {
  const s = Math.max(0, Math.round((Date.now() - at) / 1000))
  if (s < 60) return `${s}초 전`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}분 전`
  return `${Math.floor(m / 60)}시간 전`
}

function GroupLiveMonitor({ students }: { students: Student[] }) {
  const ids = useMemo(() => new Set(students.map(s => s.id)), [students])
  const [items, setItems] = useState<LiveSolve[]>([])
  const [tick, setTick] = useState(0)          // n초 전 표기 갱신
  const [target, setTarget] = useState<LiveSolve | null>(null)
  const [replayOpen, setReplayOpen] = useState(false)   // 🎬 풀이 다시보기

  // 3초 간격 폴링 — 반 학생들의 최신 풀이 스냅샷
  //
  // 🔴 첫 조회만 「최근 1시간」을 통째로 받고, 그 뒤로는 **직전 조회 이후 갱신된 행만** 받아
  //    캐시에 덮어쓴다. 전량을 3초마다 받으면 학생 필기 JPEG 전원분이 계속 재전송돼
  //    Supabase 대역폭이 터진다(2026-09-02 실제로 402 로 프로젝트가 잠겼다 — live.ts 주석 참조).
  //    화면에 보이는 것은 캐시라 「n초 전」 표기와 지난 학생 목록은 그대로 유지된다.
  const cacheRef = useRef<Map<string, LiveSolve>>(new Map())
  const sinceRef = useRef<string | undefined>(undefined)
  useEffect(() => {
    let alive = true
    cacheRef.current = new Map()
    sinceRef.current = new Date(Date.now() - 60 * 60 * 1000).toISOString()   // 첫 판: 최근 1시간
    const load = async () => {
      const prevSince = sinceRef.current
      // 서버·클라이언트 시계 차이를 감안해 20초 겹쳐 받는다 (놓치는 것보다 조금 겹치는 게 낫다)
      const nextSince = new Date(Date.now() - 20 * 1000).toISOString()
      const fresh = await fetchLive(prevSince)
      if (!alive) return
      sinceRef.current = nextSince
      for (const v of fresh) cacheRef.current.set(v.studentId, v)
      setItems([...cacheRef.current.values()]
        .filter(v => ids.has(v.studentId)).sort((a, b) => b.at - a.at))
    }
    load()
    const t = setInterval(() => { load(); setTick(x => x + 1) }, 3000)
    return () => { alive = false; clearInterval(t) }
  }, [ids])

  const nameOf = useMemo(() => new Map(students.map(s => [s.id, s.name])), [students])

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3 text-sm">
        <span className="font-bold">실시간 풀이 <b className="text-pine">{items.length}</b>명</span>
        <span className="rounded-md bg-pine-soft px-2 py-1 text-xs font-bold text-pine-dark">3초마다 자동 갱신</span>
        <span className="text-xs text-ink2">풀이를 누르면 확대·빨간펜 첨삭을 보낼 수 있어요</span>
        <div className="grow" />
        <button onClick={() => setReplayOpen(true)}
          className="rounded-lg border border-violet-300 bg-violet-50 px-3 py-1.5 text-xs font-bold text-violet-700 hover:bg-violet-100">
          🎬 풀이 다시보기
        </button>
      </div>

      {items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line bg-white/60 p-12 text-center text-sm text-ink2">
          지금 풀이 중인 학생이 없습니다.<br />
          학생이 학생앱에서 <b>문제 위에 필기</b>하거나 <b>‘✏️ 풀이 쓰기’</b>에 쓰기 시작하면 여기 실시간으로 나타납니다.
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {items.map(v => {
            const fresh = Date.now() - v.at < 10_000
            return (
              <button key={v.studentId} onClick={() => setTarget(v)}
                className={`rounded-2xl border bg-white p-3 text-left transition hover:border-pine ${fresh ? 'border-pine' : 'border-line'}`}>
                <div className="mb-1.5 flex items-center gap-2">
                  <b className="text-sm">{nameOf.get(v.studentId) ?? v.name}</b>
                  {fresh && <span className="flex items-center gap-1 rounded bg-pine-soft px-1.5 py-0.5 text-[10px] font-bold text-pine-dark"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-pine" />쓰는 중</span>}
                  <div className="grow" />
                  <span className="text-[11px] text-ink2">{agoText(v.at, tick)}</span>
                </div>
                <img src={v.img} alt={`${v.name} 풀이`} className="w-full rounded-lg border border-line/60 bg-white" />
                <div className="mt-1 truncate text-[11px] text-ink2">{v.label}</div>
              </button>
            )
          })}
        </div>
      )}

      {target && <AnnotateModal item={target} onClose={() => setTarget(null)} />}
      {replayOpen && <ReplayBrowser students={students} onClose={() => setReplayOpen(false)} />}
    </div>
  )
}

/* ═══════════ 🎬 풀이 다시보기 — 자동 녹화된 풀이 과정을 영상처럼 재생 ═══════════ */
// 학생앱이 풀이 중 필기·답 입력·문제 이동을 자동 기록(lib/replay.ts)한 것을 학생별로 골라 재생한다.

function ReplayBrowser({ students, onClose }: { students: Student[]; onClose: () => void }) {
  const [sel, setSel] = useState<Student | null>(null)
  const [sessions, setSessions] = useState<ReplayMeta[] | null>(null)   // 목록은 메타만 (events 미포함)
  const [play, setPlay] = useState<ReplaySession | null>(null)
  const [opening, setOpening] = useState<string | null>(null)           // 재생 준비 중인 세션 id

  async function pick(st: Student) {
    setSel(st); setSessions(null)
    setSessions(await fetchReplayList(st.id))
  }
  // ▶ 재생을 눌렀을 때만 그 세션의 events를 통째로 가져온다
  async function open(m: ReplayMeta) {
    if (opening) return
    setOpening(m.id)
    const s = await fetchReplay(m.id)
    setOpening(null)
    if (s && (s.events?.length ?? 0) > 0) setPlay(s)
    else alert('녹화를 불러오지 못했어요. 잠시 후 다시 시도해주세요.')
  }

  if (play) return <ReplayPlayer s={play} onClose={() => setPlay(null)} />
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-5" onClick={e => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-black">🎬 풀이 다시보기 {sel && <span className="text-sm font-bold text-ink2">· {sel.name}</span>}</h2>
          <button onClick={onClose} aria-label="닫기" className="text-xl leading-none text-ink2 hover:text-ink">✕</button>
        </div>
        {!sel ? (
          <>
            <p className="mb-3 text-xs text-ink2">학생을 고르면 자동 녹화된 풀이 과정을 볼 수 있어요. (학생이 학습지를 풀면 자동으로 기록됩니다)</p>
            <div className="flex flex-wrap gap-2">
              {students.map(st => (
                <button key={st.id} onClick={() => pick(st)}
                  className="rounded-xl border border-line bg-white px-4 py-2 text-sm font-bold hover:border-pine hover:bg-pine-soft">
                  {st.name}
                </button>
              ))}
            </div>
          </>
        ) : sessions === null ? (
          <p className="py-8 text-center text-sm text-ink2">불러오는 중…</p>
        ) : (
          <>
            <button onClick={() => { setSel(null); setSessions(null) }} className="mb-3 text-xs text-ink2 underline">← 다른 학생</button>
            {sessions.length === 0 ? (
              <p className="py-8 text-center text-sm text-ink2">아직 녹화된 풀이가 없어요. 이 학생이 학습지를 풀면 자동으로 기록됩니다.</p>
            ) : (
              <div className="grid gap-2">
                {sessions.map(m => (
                  <button key={m.id} onClick={() => open(m)} disabled={!!opening}
                    className="flex flex-wrap items-center gap-3 rounded-xl border border-line px-4 py-3 text-left hover:border-pine disabled:opacity-60">
                    <b className="text-sm">{m.title}</b>
                    <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${m.done ? 'bg-pine-soft text-pine-dark' : 'bg-amber-soft text-amber'}`}>
                      {m.done ? '제출 완료' : '풀이 중 기록'}
                    </span>
                    <div className="grow" />
                    <span className="text-xs text-ink2">
                      {new Date(m.startedAt).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                      {' · '}{Math.max(1, Math.round(m.dur / 60000))}분 분량
                    </span>
                    <span className="rounded-lg bg-pine px-3 py-1.5 text-xs font-bold text-paper">
                      {opening === m.id ? '여는 중…' : '▶ 재생'}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}

// 재생기 — 이벤트를 시간순으로 적용해 그 시점의 필기·답·문항을 복원한다
function ReplayPlayer({ s, onClose }: { s: ReplaySession; onClose: () => void }) {
  const { worksheets, problems } = useStore()
  const ws = worksheets.find(w => w.id === s.wsId)
  const plist = useMemo(() => {
    if (!ws) return []
    const m = new Map(problems.map(p => [p.id, p]))
    return ws.problemIds.map(id => m.get(id)).filter((p): p is Problem => !!p)
  }, [ws, problems])

  const dur = s.events.length ? s.events[s.events.length - 1].t + 1500 : 0
  const [ms, setMs] = useState(0)
  const [playing, setPlaying] = useState(true)
  const [speed, setSpeed] = useState(2)
  useEffect(() => {
    if (!playing) return
    const t = setInterval(() => setMs(m => {
      const n = m + 100 * speed
      if (n >= dur) { setPlaying(false); return dur }
      return n
    }), 100)
    return () => clearInterval(t)
  }, [playing, speed, dur])

  const view = useMemo(() => {
    let curQ = 0
    const strokes: Record<number, ReplayStroke[]> = {}
    const ans: Record<number, string> = {}
    for (const e of s.events) {
      if (e.t > ms) break
      // answer는 화면 이동으로 치지 않는다 — ≡ 빠른채점 모달로 다른 문항 답을 넣으면
      // nav 없이 answer만 기록되는데, 그걸 따라가면 재생 화면이 문항 사이를 널뛴다
      if (e.type !== 'answer') curQ = e.q
      if (e.type === 'stroke' && e.stroke) (strokes[e.q] ??= []).push(e.stroke)
      else if (e.type === 'set') strokes[e.q] = [...(e.strokes ?? [])]
      else if (e.type === 'answer') ans[e.q] = e.v ?? ''
    }
    return { curQ, strokes, ans }
  }, [ms, s])

  const p = plist[view.curQ]
  const fmt = (v: number) => { const sec = Math.floor(v / 1000); return `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}` }
  const ansLabel = (v?: string) => !v ? '—'
    : v.startsWith('SELF:') ? `자기채점 ${({ 정답: '○', 오답: '✕', 모름: '?' } as Record<string, string>)[v.slice(5)] ?? ''}`
    : v
  // 점프·'다녀간 문항' 판정도 answer 이벤트는 제외 (빠른채점 입력만 있는 문항은 볼 화면이 없다)
  const jump = (i: number) => { const e = s.events.find(ev => ev.q === i && ev.type !== 'answer'); if (e) { setMs(e.t); setPlaying(true) } }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div className="flex max-h-[94vh] w-full max-w-3xl flex-col rounded-2xl bg-white p-5" onClick={e => e.stopPropagation()}>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-lg font-black">
            🎬 {s.name} <span className="text-sm font-bold text-ink2">· {s.title}</span>
            <span className={`ml-2 rounded px-1.5 py-0.5 text-[10px] font-bold ${s.done ? 'bg-pine-soft text-pine-dark' : 'bg-amber-soft text-amber'}`}>
              {s.done ? '제출 완료' : '풀이 중 기록'}
            </span>
          </h2>
          <button onClick={onClose} aria-label="닫기" className="text-xl leading-none text-ink2 hover:text-ink">✕</button>
        </div>

        {/* 문항 점프 칩 — 그 문항을 처음 만진 시점으로 이동 */}
        <div className="mb-2 flex flex-wrap gap-1">
          {plist.map((_, i) => {
            const touched = s.events.some(ev => ev.q === i && ev.type !== 'answer')
            return (
              <button key={i} onClick={() => jump(i)} disabled={!touched}
                className={`rounded-lg border px-2 py-1 text-xs font-bold ${
                  view.curQ === i ? 'border-pine bg-pine text-paper'
                    : touched ? 'border-line bg-white text-ink2 hover:bg-paper2' : 'border-line/50 bg-white text-ink2/30'}`}>
                {i + 1}
              </button>
            )
          })}
        </div>

        <div className="min-h-0 grow overflow-y-auto rounded-xl border border-line bg-white p-3">
          {p ? (
            <ReplayInk strokes={view.strokes[view.curQ] ?? []}>
              <ProblemContent p={p} />
            </ReplayInk>
          ) : (
            <div className="p-8 text-center text-sm text-ink2">이 문항 정보를 찾을 수 없어요 (학습지가 변경·삭제됐을 수 있어요)</div>
          )}
          <div className="mt-2 text-sm text-ink2">답 입력: <b className="text-ink">{ansLabel(view.ans[view.curQ])}</b></div>
        </div>

        {/* 재생 컨트롤 */}
        <div className="mt-3 flex items-center gap-3">
          <button onClick={() => { if (ms >= dur) setMs(0); setPlaying(v => !v) }}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-pine text-lg text-paper hover:brightness-110">
            {playing ? '⏸' : '▶'}
          </button>
          <input type="range" min={0} max={dur} step={100} value={ms}
            onChange={e => setMs(Number(e.target.value))} className="grow accent-pine" />
          <span className="text-xs font-bold tabular-nums text-ink2">{fmt(ms)} / {fmt(dur)}</span>
          <button onClick={() => setSpeed(sp => sp >= 8 ? 1 : sp * 2)}
            className="rounded-lg border border-line px-2.5 py-1.5 text-xs font-bold text-ink2 hover:bg-paper2">
            {speed}×
          </button>
        </div>
      </div>
    </div>
  )
}

// 읽기 전용 필기 오버레이 — 학생앱 InkCanvas와 같은 정규화 좌표 렌더 (입력 없음)
function ReplayInk({ strokes, children }: { strokes: ReplayStroke[]; children: React.ReactNode }) {
  const boxRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = canvasRef.current, box = boxRef.current
    if (!canvas || !box) return
    const w = box.clientWidth, h = box.clientHeight
    const dpr = window.devicePixelRatio || 1
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) { canvas.width = w * dpr; canvas.height = h * dpr }
    const ctx = canvas.getContext('2d')!
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, w, h)
    for (const st of strokes) {
      ctx.globalCompositeOperation = st.erase ? 'destination-out' : 'source-over'
      ctx.strokeStyle = st.color
      ctx.lineWidth = st.erase ? st.size * 5 : st.size
      ctx.lineCap = 'round'; ctx.lineJoin = 'round'
      ctx.beginPath()
      st.pts.forEach(([x, y], i) => { const px = x * w, py = y * h; if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py) })
      ctx.stroke()
    }
    ctx.globalCompositeOperation = 'source-over'
  })
  return (
    <div ref={boxRef} className="relative">
      {children}
      <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 h-full w-full" />
    </div>
  )
}

// 첨삭 모달 — 학생 풀이 위에 빨간펜 + 메시지 → 학생앱으로 실시간 전송
function AnnotateModal({ item, onClose }: { item: LiveSolve; onClose: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const drawing = useRef(false)
  const marked = useRef(false)
  const [text, setText] = useState('')
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle')

  // 학생 스냅샷을 캔버스 바탕에 깔기 (다시 그리기용으로도 사용)
  function drawBase(img: HTMLImageElement) {
    const c = canvasRef.current; if (!c) return
    c.width = img.naturalWidth * 2; c.height = img.naturalHeight * 2   // 2배 해상도로 선명하게
    const g = c.getContext('2d')!
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height)
    g.drawImage(img, 0, 0, c.width, c.height)
  }
  useEffect(() => {
    const img = new Image()
    img.onload = () => drawBase(img)
    img.src = item.img
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.img])

  function xy(e: React.PointerEvent) {
    const c = canvasRef.current!; const r = c.getBoundingClientRect()
    return { x: (e.clientX - r.left) * (c.width / r.width), y: (e.clientY - r.top) * (c.height / r.height) }
  }
  function down(e: React.PointerEvent) {
    e.preventDefault(); const g = canvasRef.current?.getContext('2d'); if (!g) return
    drawing.current = true; marked.current = true
    g.lineWidth = 5; g.lineCap = 'round'; g.strokeStyle = '#e0342f'
    const { x, y } = xy(e); g.beginPath(); g.moveTo(x, y)
    canvasRef.current!.setPointerCapture(e.pointerId)
  }
  function move(e: React.PointerEvent) {
    if (!drawing.current) return
    const g = canvasRef.current?.getContext('2d'); if (!g) return
    const { x, y } = xy(e); g.lineTo(x, y); g.stroke()
  }
  function up() { drawing.current = false }
  function resetPen() {
    marked.current = false
    const img = new Image(); img.onload = () => drawBase(img); img.src = item.img
  }

  async function send() {
    if (!text.trim() && !marked.current) return
    setState('sending')
    const img = marked.current && canvasRef.current ? canvasRef.current.toDataURL('image/jpeg', 0.6) : undefined
    await pushNote({ studentId: item.studentId, text: text.trim(), img, at: Date.now() })
    setState('sent')
    setTimeout(onClose, 900)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-5" onClick={e => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-black">{item.name} <span className="text-sm font-bold text-ink2">· {item.label}</span></h2>
          <button onClick={onClose} aria-label="닫기" className="text-xl leading-none text-ink2 hover:text-ink">✕</button>
        </div>
        <p className="mb-2 text-xs text-ink2">풀이 위에 <b className="text-clay">빨간펜</b>으로 표시하고 메시지를 쓰면 학생 태블릿에 바로 전달됩니다.</p>
        <canvas ref={canvasRef}
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={up}
          className="w-full touch-none rounded-xl border border-line bg-white" />
        <div className="mt-1 text-right">
          <button onClick={resetPen} className="text-xs text-ink2 underline">빨간펜 지우기</button>
        </div>
        <div className="mt-2 flex gap-2">
          <input value={text} onChange={e => setText(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') send() }}
            placeholder="학생에게 보낼 한마디 (예: 이항할 때 부호 확인!)"
            className="grow rounded-lg border border-line px-3 py-2 text-sm" />
          <button onClick={send} disabled={state !== 'idle'}
            className="shrink-0 rounded-lg bg-clay px-5 py-2 text-sm font-bold text-white hover:brightness-105 disabled:opacity-60">
            {state === 'sending' ? '보내는 중…' : state === 'sent' ? '✓ 전달됨' : '📤 첨삭 보내기'}
          </button>
        </div>
      </div>
    </div>
  )
}
