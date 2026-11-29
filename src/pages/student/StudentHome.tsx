import { useEffect, useMemo, useState } from 'react'
import MasteryQueue, { RecentWrongShortcut } from '../../components/MasteryQueue'
import { RetryCard } from '../../components/RetryRunner'
import { stateToStart } from '../../lib/wrongTypes'
import { Link, useNavigate } from 'react-router-dom'
import type { Grading } from '../../types'
import { useStore } from '../../lib/store'
import { dateKey, todayKey } from '../../lib/dates'
import { typeName } from '../../data/curriculum'
import { resultTypeId, weakTypes, wrongByType } from '../../lib/drill'
import { achievementIndex } from '../../lib/achievement'
import { useStudentSelf } from './StudentShell'
import { isNowBlock, planForBlock, SUBJECT_CLS, todayDayLabel } from '../../lib/timetable'
import { computeMonth, MONTHLY_CAP, won } from '../../lib/points'
import { flattenVoca, loadVoca, MODE_LABEL, vocaReviewQueue, vocaSettingsOf, vocaWorkbookOf, type VocaFlat } from '../../lib/voca'
import { isSentWorkbookName, sentDueCount } from '../../lib/sentences'
import { setRefsFor, useCatBooks } from '../../lib/sentCatalog'
import { dDayLabel, dayLabel, examPhase, examState, examTasks, upcomingExamOf } from '../../lib/exam'
import {
  STEPS, STEP_LABEL, mondayOf, reviewKey, weekProgress, weekReview,
} from '../../lib/schoolReview'
import {
  fmtHM, fmtHMS, latestGradingFor, myWorksheetRows, readDraft, readStudySeconds, statusOf,
  summaryOf, usePreview, PREVIEW_LOCK_TITLE, STATUS_CLASS, type StudentWsStatus,
} from './common'

const DAY_LABEL = ['일', '월', '화', '수', '목', '금', '토']
const PANEL_TABS = ['전체', '숙제', '학습지', '교재', '경시대회'] as const
type PanelTab = typeof PANEL_TABS[number]

// 유형 등급 — 매쓰플랫 성취도 7단계 컬러 체계(lib/achievement.ts)의 등급 인덱스 (0=화이트 … 6=스마일)
const levelOf = achievementIndex
const TOP_LEVEL = 6   // 스마일

// ── 학습 홈 (매쓰플랫 학생앱 학습 홈 구조) ──────────────────────
// 좌: ①오늘의 학습(요일 스트립+⏱타이머) ②이번주 학습정보 4칸 ③스마일 챌린지 ④최근 학습한 챌린지
// 우: 배정물 리스트 패널 — 탭(전체/숙제/학습지/교재) + 카드 목록(독립 스크롤)
export default function StudentHome() {
  const me = useStudentSelf()
  const { assignments, worksheets, gradings, workbooks, wbItems, studentAppConfig, allStudents: students, lecturePlans, ttChecks, toggleTTCheck, pointEntries, reviewChecks, toggleReviewCheck, saveMastery, schoolExams } = useStore()
  // 📅 오늘 시간표 — 선생님이 시간표 페이지에서 자동 생성한 주간 시간표의 오늘 요일 블록
  const ttToday = useMemo(() => {
    const tt = students.find(s => s.id === me.id)?.timetable
    return tt ? (tt.blocks[todayDayLabel()] ?? []) : []
  }, [students, me.id])
  // 관리 > 학생앱 설정 「오늘의 학습」 소비 — 마스터 OFF 또는 이 학생 OFF면 섹션 숨김
  const dailyOn = studentAppConfig.dailyMasterOn !== false && !(studentAppConfig.dailyOffIds ?? []).includes(me.id)
  const nav = useNavigate()
  const pv = usePreview()
  const [panelTab, setPanelTab] = useState<PanelTab>('전체')

  const myGradings = useMemo(() => gradings.filter(g => g.studentId === me.id), [gradings, me.id])

  // 🔤 오늘 영단어 — 학생이 「오늘 할 일」에서 바로 보게 (명수쌤 2026-08-24 "영단어까지 다 배포").
  //    🎚️ 2026-09-14: 책·하루 분량·시험 종류는 선생님이 학생마다 정한다(voca.ts vocaSettingsOf).
  //    🔁 2026-09-14: 전에 틀린 단어(오답 복습)가 남았으면 **그것부터** 알려 준다.
  //       대기열을 셀 때 예전 DAY 기록을 단어 번호로 바꾸려면 단어 파일(26~190KB)이 필요해 받아 온다.
  const vs = useMemo(() => vocaSettingsOf(me), [me])
  const [vflat, setVflat] = useState<VocaFlat | null>(null)
  useEffect(() => {
    let alive = true
    loadVoca(vs.book.file).then(d => { if (alive) setVflat(flattenVoca(vs.book.file, d)) }).catch(() => {})
    return () => { alive = false }
  }, [vs.book.file])
  const voca = useMemo(() => {
    const s = vs
    const wb = vocaWorkbookOf(workbooks, me.id, s.book)
    const mineG = gradings.filter(g => g.studentId === me.id)
    const todays = wb ? mineG.filter(g => g.workbookId === wb.id && dateKey(g.date) === todayKey()) : []
    const res = todays.flatMap(g => g.results)
    const has = (pre: string) => res.some(r => r.itemId?.startsWith(pre))
    const doneModes = s.modes.filter(m => (m === 'word' ? has('vw-') || has('voca-') : has('vm-')))
    const q = vflat && wb ? vocaReviewQueue(mineG, wb.id, vflat, todayKey(), s.perDay) : null
    const reviewLeft = q ? s.modes.filter(m => q[m].length > 0 && !q.doneToday[m]) : []
    return {
      s, started: todays.length > 0,
      reviewCount: q ? reviewLeft.reduce((a, m) => a + q[m].length, 0) : 0,
      allDone: doneModes.length === s.modes.length && reviewLeft.length === 0,
      left: s.modes.filter(m => !doneModes.includes(m)),
      right: res.filter(r => r.correct).length, total: res.length,
    }
  }, [workbooks, gradings, me, vs, vflat])

  // 🧠 영어 문장 외우기 — 선생님이 내준(또는 이름으로 배정된) 묶음이 있을 때만 카드를 띄운다 (2026-11-29)
  //    (중등은 학생 교과서로 저절로 생긴 묶음까지 — 창고 목록을 받아 와서 센다)
  const catBooks = useCatBooks()
  const sentRefs = useMemo(() => setRefsFor(me, catBooks), [me, catBooks])
  const sentDue = useMemo(() => sentDueCount(myGradings,
    workbooks.filter(w => w.studentId === me.id && isSentWorkbookName(w.name)).map(w => w.id), todayKey()), [myGradings, workbooks, me.id])


  // 이번주(월~일 — 매쓰플랫 동일) 날짜들
  const week = useMemo(() => {
    const now = new Date()
    const mon = new Date(now)
    mon.setDate(now.getDate() - (now.getDay() + 6) % 7)
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(mon)
      d.setDate(mon.getDate() + i)
      return d
    })
  }, [])
  const today = todayKey()
  const learnedDays = useMemo(() => new Set(myGradings.map(g => dateKey(g.date))), [myGradings])
  // 🏫 학교 복습 — 그날 학교에서 배운 과목(수학 제외)을 문제풀이→오답작성 두 칸으로.
  //    못 끝낸 것은 그 주 토·일로 넘어간다(밀림). 규칙은 lib/schoolReview.ts 가 정본.
  const school = useMemo(() => {
    const me2 = students.find(s => s.id === me.id)
    if (!me2?.schoolTimetable) return null
    const items = weekReview(me2, mondayOf(today), reviewChecks, today)
    if (!items.length) return null
    return {
      items,
      todayItems: items.filter(i => i.date === today),
      late: items.filter(i => i.late),
      prog: weekProgress(items),
    }
  }, [students, me.id, reviewChecks, today])


  // ⏱ 학습 타이머 — StudentShell이 localStorage에 누적한 오늘 학습시간(초), 1초마다 갱신
  const [nowSec, setNowSec] = useState(() => readStudySeconds(me.id, today))
  useEffect(() => {
    const t = setInterval(() => setNowSec(readStudySeconds(me.id, todayKey())), 1000)
    return () => clearInterval(t)
  }, [me.id])

  // 이번주 학습정보 4칸 — 총 학습시간 · 푼 문제 수 · 등급이 올라간 유형 · 최고 등급을 달성한 유형
  const weekStat = useMemo(() => {
    const keys = week.map(dateKey)
    const keySet = new Set(keys)
    const weekStart = keys[0]
    let solved = 0
    for (const g of myGradings) {
      if (keySet.has(dateKey(g.date))) solved += g.results.length
    }
    // 유형 등급 변화: 이번주 이전까지의 등급 vs 현재 등급
    const itemMap = new Map(wbItems.map(i => [i.id, i]))
    const agg = (pred: (g: Grading) => boolean) => {
      const m = new Map<string, { wrong: number; total: number }>()
      for (const g of myGradings) {
        if (!pred(g)) continue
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
    }
    const before = agg(g => dateKey(g.date) < weekStart)
    const now = agg(() => true)
    let up = 0, top = 0
    for (const [t, stat] of now) {
      const lv = levelOf(stat), prev = levelOf(before.get(t))
      if (lv > prev) up++
      if (lv === TOP_LEVEL && prev < TOP_LEVEL) top++
    }
    const timeSec = keys.reduce((acc, k) => acc + readStudySeconds(me.id, k), 0)
    return { solved, up, top, timeSec }
  }, [myGradings, week, wbItems, me.id, nowSec])

  // 스마일 챌린지 — 취약 유형 TOP2 칩 (오답이 있는 유형)
  const weak = useMemo(
    () => weakTypes(wrongByType(me.id, gradings, wbItems)).slice(0, 2),
    [me.id, gradings, wbItems],
  )

  // 최근 학습한 챌린지 — 챌린지 태그 학습지의 내 채점 최신 3건
  const recentChallenges = useMemo(() => {
    const out: { id: string; title: string; date: string; score: number }[] = []
    for (const g of myGradings) {
      if (g.source !== '학습지' || !g.worksheetId) continue
      const ws = worksheets.find(w => w.id === g.worksheetId)
      if (!ws || !ws.tags.includes('챌린지')) continue
      out.push({ id: g.id, title: ws.title, date: g.date, score: summaryOf(ws, g).score })
    }
    return out.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 3)
  }, [myGradings, worksheets])

  // ── 우측 배정물 패널 카드 ──
  interface PanelCard {
    key: string; icon: string; label: string; st: StudentWsStatus; title: string
    sub?: string; score?: number; date: string; solveId?: string; homework?: boolean; contest?: boolean
  }
  const panelCards = useMemo<PanelCard[]>(() => {
    const cards: PanelCard[] = []
    for (const { ws, date, kinds } of myWorksheetRows(assignments, worksheets, me.id)) {
      const g = latestGradingFor(gradings, me.id, ws.id)
      const st = statusOf(ws.id, g)
      const done = st === '학습완료' && !!g
      cards.push({
        key: `ws-${ws.id}`, icon: '📄', label: `학습지・${ws.grade}`, st, title: ws.title,
        sub: `${ws.problemIds.length}문제`, score: done ? summaryOf(ws, g!).score : undefined,
        date, solveId: done ? undefined : ws.id, homework: kinds.includes('숙제'),
        contest: ws.tags.includes('경시대회') || ws.tags.includes('KMM'),
      })
    }
    // 🧠 «영어문장 · …» 은 문장 외우기 기록 묶음 — 교재 카드로 띄우지 않는다(위 «영어 문장 외우기» 카드가 따로 있다)
    for (const wb of workbooks.filter(w => w.studentId === me.id && !isSentWorkbookName(w.name))) {
      const items = wbItems.filter(i => i.workbookId === wb.id)
      const gradedIds = new Set<string>()
      let first = ''
      for (const g of gradings) {
        if (g.studentId !== me.id || g.workbookId !== wb.id) continue
        if (!first || g.date < first) first = g.date
        for (const r of g.results) if (r.itemId) gradedIds.add(r.itemId)
      }
      const graded = items.filter(i => gradedIds.has(i.id)).length
      const st: StudentWsStatus = items.length > 0 && graded >= items.length ? '학습완료' : graded > 0 ? '풀이중' : '학습가능'
      cards.push({
        key: `wb-${wb.id}`, icon: '📖', label: `교재・${wb.grade}`, st, title: wb.name,
        sub: items.length > 0 ? `${items.length}문항` : undefined, date: first,
      })
    }
    return cards.sort((a, b) => b.date.localeCompare(a.date))
  }, [assignments, worksheets, gradings, workbooks, wbItems, me.id])

  const shownCards = useMemo(() => {
    if (panelTab === '숙제') return panelCards.filter(c => c.homework)
    if (panelTab === '학습지') return panelCards.filter(c => c.icon === '📄')
    if (panelTab === '교재') return panelCards.filter(c => c.icon === '📖')
    if (panelTab === '경시대회') return panelCards.filter(c => c.contest)
    return panelCards
  }, [panelCards, panelTab])

  const fmt = (d: Date) => `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`
  const goChallenge = () => pv.on ? pv.go('challenge') : nav('/student/challenge')

  return (
    <div>
      <h1 className="mb-5 text-xl font-black">{me.name} 학생, 안녕하세요! 👋</h1>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_330px] lg:items-start">
        {/* ── 좌측 본문 ── */}
        <div className="grid min-w-0 gap-5">
          {/* 🔁 지난 시간 틀린 문제 다시 풀기 — 수업 시작하면 이것부터 (2026-11-29 명수쌤, lib/masteryRetry.ts) */}
          <RetryCard studentId={me.id} />
          {/* 💰 이번 달 저금통 — 공부한 만큼 쌓이고, 월말에 현금으로 받는다 */}
          <PiggyBank studentId={me.id} timetable={students.find(s => s.id === me.id)?.timetable}
            ttChecks={ttChecks} gradings={gradings} pointEntries={pointEntries} today={today} />

          {/* 🏫 학교 시험 — 학생이 직접 넣은 일정으로 D-day 와 오늘 할 대비 과제 (lib/exam.ts) */}
          <ExamCard studentId={me.id} exams={schoolExams} today={today} />

          {/* 📅 오늘 시간표 — 선생님이 짜준 주간 시간표의 오늘 블록 */}
          {ttToday.length > 0 && (
            <section className="rounded-2xl border border-line bg-white p-6">
              <div className="mb-3 flex flex-wrap items-baseline gap-2">
                <h2 className="font-black">📅 오늘 시간표 <span className="text-xs font-semibold text-ink2">({todayDayLabel()}요일)</span></h2>
                <span className="rounded-full bg-pine-soft px-2.5 py-1 text-xs font-black text-pine-dark">
                  {ttToday.filter((_, i) => ttChecks[`${me.id}|${today}|${i}`]).length} / {ttToday.length} 완료
                </span>
                <span className="text-xs text-ink2">끝낸 시간은 체크해 주세요 — 진도표에 바로 반영돼요</span>
              </div>
              <div className="grid gap-1.5">
                {ttToday.map((b, i) => {
                  const now = isNowBlock(b)
                  const plan = planForBlock(b, today, lecturePlans, me.id)
                  const doneKey = `${me.id}|${today}|${i}`
                  const done = !!ttChecks[doneKey]
                  return (
                    <label key={i}
                      className={`flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2 text-sm ${
                        done ? 'border-pine/40 bg-pine-soft/25' : now ? 'border-pine bg-pine-soft/50' : 'border-line/60'}`}>
                      <input type="checkbox" checked={done} disabled={pv.on}
                        onChange={() => toggleTTCheck(me.id, today, i, b.workbookId)}
                        className="size-4 shrink-0 accent-pine" />
                      <span className={`w-24 shrink-0 font-black tabular-nums ${done ? 'text-ink2 line-through' : ''}`}>{b.start}~{b.end}</span>
                      <span className={`shrink-0 rounded px-1.5 py-0.5 text-[11px] font-bold ${SUBJECT_CLS[b.subject] ?? SUBJECT_CLS.기타}`}>{b.subject}</span>
                      <span className={`min-w-0 truncate font-semibold ${done ? 'text-ink2 line-through' : ''}`}>{b.kind === '인강' ? '🎧 ' : '📗 '}{b.title}</span>
                      {b.makeup && (
                        <span className="shrink-0 rounded bg-amber-soft px-1.5 py-0.5 text-[11px] font-bold text-amber">🔁 보충</span>
                      )}
                      {plan && (
                        <span className={`shrink-0 rounded px-1.5 py-0.5 text-[11px] font-bold ${plan.behind ? 'bg-red-100 text-red-800' : 'bg-paper2 text-ink2'}`}>
                          {plan.behind ? '⚠ ' : '📖 '}{plan.text}
                        </span>
                      )}
                      {done
                        ? <span className="ml-auto shrink-0 text-xs font-black text-pine">✓ 완료</span>
                        : now && <span className="ml-auto shrink-0 rounded-full bg-pine px-2 py-0.5 text-[10px] font-black text-paper">지금</span>}
                    </label>
                  )
                })}
              </div>
            </section>
          )}

          {/* 🏫 오늘 학교 복습 — 그날 배운 과목을 문제풀이 → 오답작성까지 */}
          {school && (
            <section className="rounded-2xl border border-line bg-white p-6">
              <div className="mb-3 flex flex-wrap items-baseline gap-2">
                <h2 className="font-black">🏫 오늘 학교 복습</h2>
                <span className="rounded-full bg-paper2/80 px-2.5 py-1 text-xs font-semibold text-ink2">
                  이번주 {school.prog.done} / {school.prog.total}칸 · {school.prog.pct}%
                </span>
                <span className="text-xs text-ink2">노트 정리 → 문제 풀기 → 오답 쓰기, 셋 다 하면 끝이에요 (수학은 따로 해요)</span>
              </div>

              {school.todayItems.length === 0 && school.late.length === 0 && (
                <p className="text-sm text-ink2">오늘은 복습할 과목이 없어요. 잘하고 있어요 👍</p>
              )}

              {school.todayItems.length > 0 && (
                <div className="grid gap-1.5">
                  {school.todayItems.map(r => (
                    <ReviewRow key={r.subject} r={r} meId={me.id} pv={pv.on}
                      onToggle={toggleReviewCheck} />
                  ))}
                </div>
              )}

              {school.late.length > 0 && (
                <div className="mt-3 rounded-xl border border-amber/50 bg-amber-soft/40 p-3">
                  <b className="text-sm text-amber">⏰ 아직 못 끝낸 것 {school.late.length}과목</b>
                  <p className="mb-2 text-xs text-ink2">이번 주 안에(토·일까지) 마무리하면 돼요.</p>
                  <div className="grid gap-1.5">
                    {school.late.map(r => (
                      <ReviewRow key={`${r.date}-${r.subject}`} r={r} meId={me.id} pv={pv.on}
                        onToggle={toggleReviewCheck} showDate />
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}

          {/* 🪜 정복할 유형 — 교재·학습지에서 틀린 유형이 저절로 줄을 선다. 누르면 사다리로 (2026-09-08) */}
          {/* 📕 방금 채점한 오답 — 선생님이 채점판에 오답을 넣거나 학생이 자가채점하면 바로 뜬다 (2026-09-19) */}
          <RecentWrongShortcut studentId={me.id} disabled={pv.on} disabledTitle={PREVIEW_LOCK_TITLE}
            onGo={(ids) => { if (!pv.on) nav(`/student/mastery?grading=${ids.join(',')}`) }} />

          <MasteryQueue studentId={me.id} compact limit={5} disabled={pv.on} disabledTitle={PREVIEW_LOCK_TITLE}
            onPick={(r) => { if (pv.on) return; saveMastery(me.id, r.typeId, stateToStart(r, me.id)); nav(`/student/mastery?type=${r.typeId}`) }} />

          {/* 🔤 오늘 영단어 — 선생님이 정한 책·하루 분량·시험 종류로 매일 이어서 본다 */}
          <section className="rounded-2xl border border-line bg-white p-6">
            <div className="mb-3 flex flex-wrap items-baseline gap-2">
              <h2 className="font-black">🔤 오늘 영단어</h2>
              <span className="rounded-full bg-paper2/80 px-2.5 py-1 text-xs font-semibold text-ink2">
                {voca.s.book.name}
              </span>
              {voca.allDone
                ? <span className="rounded-full bg-pine-soft px-2.5 py-1 text-xs font-black text-pine-dark">
                    오늘 단어 끝냈어요 — {voca.right} / {voca.total}
                  </span>
                : voca.reviewCount > 0
                  ? <span className="rounded-full bg-amber-soft px-2.5 py-1 text-xs font-black text-amber">
                      🔁 전에 틀린 단어 {voca.reviewCount}개부터 다시 봐요
                    </span>
                  : voca.started
                    ? <span className="rounded-full bg-amber-soft px-2.5 py-1 text-xs font-black text-amber">
                        {voca.left.map(m => MODE_LABEL[m].split(' ')[0]).join('·')}이 남았어요
                      </span>
                    : <span className="text-xs text-ink2">
                        하루 {voca.s.perDay}개 · {voca.s.modes.map(m => MODE_LABEL[m].split(' ')[0]).join(' + ')}
                      </span>}
            </div>
            <Link to="/student/voca"
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-black ${
                voca.allDone ? 'border border-line bg-white text-ink2 hover:border-pine' : 'bg-pine text-paper'}`}>
              {voca.allDone ? '↻ 다시 보기'
                : voca.reviewCount > 0 ? '오답 복습부터 하기 →'
                  : voca.started ? '이어서 보기 →' : `오늘 단어 ${voca.s.perDay}개 시험 보기 →`}
            </Link>
          </section>

          {/* 🧠 영어 문장 외우기 — 서술형 대비 (게임형: 빈칸 → 배열 → 통째로 쓰기) */}
          {sentRefs.length > 0 && (
            <section className="rounded-2xl border border-line bg-white p-6">
              <div className="mb-3 flex flex-wrap items-baseline gap-2">
                <h2 className="font-black">🧠 영어 문장 외우기</h2>
                <span className="rounded-full bg-paper2/80 px-2.5 py-1 text-xs font-semibold text-ink2">
                  {sentRefs.length === 1 ? sentRefs[0].title : `묶음 ${sentRefs.length}개`}
                </span>
                {sentDue > 0
                  ? <span className="rounded-full bg-amber-soft px-2.5 py-1 text-xs font-black text-amber">🔁 오늘 복습 {sentDue}문장</span>
                  : <span className="text-xs text-ink2">스테이지를 깨고 최종 암기 확인으로 정복 🏆</span>}
              </div>
              {pv.on
                ? <button onClick={() => pv.go('sentences')} className="inline-flex items-center gap-2 rounded-xl bg-pine px-4 py-2 text-sm font-black text-paper">
                    {sentDue > 0 ? '복습부터 하기 →' : '문장 외우러 가기 →'}
                  </button>
                : <Link to="/student/sentences" className="inline-flex items-center gap-2 rounded-xl bg-pine px-4 py-2 text-sm font-black text-paper">
                    {sentDue > 0 ? '복습부터 하기 →' : '문장 외우러 가기 →'}
                  </Link>}
            </section>
          )}

          {/* ① 오늘의 학습 — 선생님 설정(dailyMasterOn·dailyOffIds)이 OFF면 숨김 */}
          {dailyOn && (
          <section className="rounded-2xl border border-line bg-white p-6">
            <div className="mb-4 flex flex-wrap items-baseline gap-3">
              <h2 className="font-black">오늘의 학습</h2>
              <span className="rounded-full bg-paper2/80 px-2.5 py-1 text-xs font-semibold text-ink2">
                📅 이번주 {fmt(week[0])} - {fmt(week[6])}
              </span>
              <span className="rounded-full bg-pine-soft px-2.5 py-1 text-xs font-black tabular-nums text-pine-dark"
                title="접속 중 누적 학습시간">
                ⏱ {fmtHMS(nowSec)}
              </span>
              <div className="grow" />
              <span className="text-xs text-ink2">연속 달성을 놓치지 않게 노력해봐요!</span>
            </div>
            <div className="grid grid-cols-7 gap-2">
              {week.map(d => {
                const k = dateKey(d)
                const learned = learnedDays.has(k)
                const isToday = k === today
                return (
                  <div key={k} className="flex flex-col items-center">
                    <span className={`text-[10px] leading-none text-pine ${isToday ? '' : 'invisible'}`}>▼</span>
                    <div className={`mt-0.5 flex w-full flex-col items-center gap-1 rounded-xl border py-3 ${
                      isToday ? 'border-pine bg-pine-soft/60' : 'border-line/60 bg-paper2/40'}`}>
                      <span className={`text-[11px] font-semibold ${isToday ? 'font-black text-pine' : 'text-ink2'}`}>
                        {isToday ? '오늘' : `${DAY_LABEL[d.getDay()]}요일`}
                      </span>
                      <span className={`text-sm font-black ${isToday ? 'text-pine-dark' : ''}`}>{d.getDate()}</span>
                      <span className={`text-lg leading-none ${learned ? '' : 'opacity-20 grayscale'}`}>🔥</span>
                    </div>
                  </div>
                )
              })}
            </div>
          </section>
          )}

          {/* ② 이번주 학습정보 — 4칸 (매쓰플랫 동일 구성) */}
          <section className="rounded-2xl border border-line bg-white p-6">
            <h2 className="mb-4 font-black">이번주 학습정보</h2>
            <div className="grid grid-cols-2 gap-3 text-center sm:grid-cols-4">
              <div className="rounded-xl bg-paper2/70 px-2 py-5">
                <div className="text-2xl font-black tabular-nums text-pine-dark">
                  {weekStat.timeSec > 0 ? fmtHM(weekStat.timeSec) : '—'}
                </div>
                <div className="mt-1 text-xs text-ink2">총 학습시간 (시간:분)</div>
              </div>
              <div className="rounded-xl bg-paper2/70 px-2 py-5">
                <div className="text-2xl font-black text-pine-dark">{weekStat.solved}<span className="text-sm font-bold"> 문제</span></div>
                <div className="mt-1 text-xs text-ink2">푼 문제 수</div>
              </div>
              <div className="rounded-xl bg-paper2/70 px-2 py-5">
                <div className="text-2xl font-black text-pine-dark">{weekStat.up}<span className="text-sm font-bold"> 개</span></div>
                <div className="mt-1 text-xs text-ink2">🟢 등급이 올라간 유형</div>
              </div>
              <div className="rounded-xl bg-paper2/70 px-2 py-5">
                <div className="text-2xl font-black text-pine-dark">{weekStat.top}<span className="text-sm font-bold"> 개</span></div>
                <div className="mt-1 text-xs text-ink2">🟠 최고 등급을 달성한 유형</div>
              </div>
            </div>
          </section>

          {/* ③ 스마일 챌린지 — 취약 유형 칩 + 챌린지 유도 */}
          <section className="rounded-2xl border border-line bg-white p-6">
            <div className="mb-3 flex items-baseline">
              <h2 className="font-black">스마일 챌린지 😊</h2>
              <div className="grow" />
              {pv.on ? (
                <button onClick={() => pv.go('challenge')} className="text-sm font-semibold text-pine hover:underline">챌린지 메뉴로 이동하기 →</button>
              ) : (
                <Link to="/student/challenge" className="text-sm font-semibold text-pine hover:underline">챌린지 메뉴로 이동하기 →</Link>
              )}
            </div>
            {weak.length === 0 ? (
              <p className="text-sm text-ink2">추천할 수 있는 유형칩이 없어요. 챌린지 메뉴에서 학습을 진행해주세요.</p>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm text-ink2">이 유형이 약해요 — 챌린지로 탈출해봐요!</span>
                {weak.map(w => (
                  <span key={w.typeId}
                    className="rounded-full border border-clay/50 bg-red-50/60 px-3 py-1.5 text-xs font-bold text-clay">
                    {typeName(w.typeId)} <span className="font-semibold opacity-70">오답 {w.wrong}/{w.total}</span>
                  </span>
                ))}
              </div>
            )}
          </section>

          {/* ④ 최근 학습한 챌린지 */}
          <section className="rounded-2xl border border-line bg-white p-6">
            <h2 className="mb-3 font-black">최근 학습한 챌린지</h2>
            {recentChallenges.length === 0 ? (
              <div className="rounded-xl border border-dashed border-line py-8 text-center text-sm text-ink2">
                유형을 학습한 기록이 없어요.<br />챌린지 메뉴에서 학습을 진행해주세요.
                <div className="mt-3">
                  <button onClick={goChallenge}
                    className="rounded-lg bg-pine px-4 py-2 text-sm font-bold text-paper hover:brightness-110">
                    챌린지 메뉴로 이동하기
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid gap-2">
                {recentChallenges.map(c => (
                  <div key={c.id} className="flex items-center gap-3 rounded-xl border border-line/70 px-4 py-3">
                    <span className="text-base">🎯</span>
                    <div className="min-w-0">
                      <div className="truncate font-bold">{c.title}</div>
                      <div className="text-xs text-ink2">{dateKey(c.date).slice(2).replace(/-/g, '.')}</div>
                    </div>
                    <div className="grow" />
                    <span className="shrink-0 text-sm font-black text-pine-dark">{c.score}점</span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* ── 우측 배정물 리스트 패널 (탭 + 독립 스크롤) ── */}
        <aside className="rounded-2xl border border-line bg-white p-4 lg:sticky lg:top-20">
          <div className="mb-3 flex gap-1 text-sm">
            {PANEL_TABS.map(t => (
              <button key={t} onClick={() => setPanelTab(t)}
                className={`rounded-full px-3 py-1.5 font-bold transition ${
                  panelTab === t ? 'bg-pine text-paper' : 'text-ink2 hover:text-ink'}`}>
                {t}
              </button>
            ))}
          </div>
          <div className="grid gap-2 lg:max-h-[calc(100vh-12rem)] lg:overflow-y-auto">
            {shownCards.length === 0 ? (
              <div className="rounded-xl border border-dashed border-line py-10 text-center text-sm text-ink2">
                {panelTab === '숙제'
                  ? <>출제된 숙제가 없어요.<br />선생님에게 요청해주세요.</>
                  : panelTab === '경시대회'
                    ? <>출제된 시험지가 없어요.<br />선생님에게 요청해주세요.</>
                    : panelTab === '교재'
                      ? '배정된 교재가 없어요.'
                      : '출제된 학습지가 없어요.'}
              </div>
            ) : shownCards.map(c => (
              <div key={c.key} className="rounded-xl border border-line/70 p-3">
                <div className="mb-1 flex items-center gap-1.5 text-[11px] text-ink2">
                  <span>{c.icon}</span>
                  <span className="font-semibold">{c.label}</span>
                  <div className="grow" />
                  <span className={`rounded px-1.5 py-0.5 font-bold ${STATUS_CLASS[c.st]}`}>{c.st}</span>
                </div>
                <div className="text-sm font-bold leading-snug">{c.title}</div>
                <div className="mt-1 flex items-center gap-2 text-xs text-ink2">
                  {c.sub && <span>{c.sub}</span>}
                  {c.score != null && <><span>ㅣ</span><span className="font-black text-pine-dark">점수 {c.score}점</span></>}
                  <div className="grow" />
                  {c.solveId && (
                    <button onClick={() => nav(`/student/solve/${c.solveId}`)} disabled={pv.on}
                      title={pv.on ? PREVIEW_LOCK_TITLE : undefined}
                      className="rounded-lg bg-pine px-3 py-1.5 font-bold text-paper hover:brightness-110 disabled:opacity-40">
                      {readDraft(c.solveId) ? '이어서 풀기' : '풀기'}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </aside>
      </div>
    </div>
  )
}

// 💰 이번 달 저금통 — 공부한 만큼 쌓이는 금액(1포인트=1원)과 최근 내역. 월말에 현금으로 정산받는다.
function PiggyBank({ studentId, timetable, ttChecks, gradings, pointEntries, today }: {
  studentId: string
  timetable: import('../../types').StudentTimetable | undefined
  ttChecks: Record<string, true>
  gradings: Grading[]
  pointEntries: import('../../types').PointEntry[]
  today: string
}) {
  const month = today.slice(0, 7)
  const mp = useMemo(
    () => computeMonth(studentId, month, today, timetable, ttChecks, gradings, pointEntries),
    [studentId, month, today, timetable, ttChecks, gradings, pointEntries])

  // 정산일(말일)까지 남은 날
  const [y, m] = month.split('-').map(Number)
  const lastDay = new Date(y, m, 0).getDate()
  const dLeft = lastDay - Number(today.slice(8, 10))
  const pct = Math.min(100, Math.round((mp.academyAmount / MONTHLY_CAP) * 100))

  return (
    <section className="rounded-2xl border border-line bg-white p-6">
      <div className="mb-3 flex flex-wrap items-baseline gap-2">
        <h2 className="font-black">💰 이번 달 저금통</h2>
        <span className="text-xs text-ink2">{m}월 · 정산까지 {dLeft > 0 ? `${dLeft}일` : '오늘!'}</span>
        <div className="grow" />
        <span className="text-2xl font-black tabular-nums text-pine-dark">{won(mp.total)}</span>
      </div>

      <div className="h-2.5 overflow-hidden rounded-full bg-paper2">
        <div className="h-full rounded-full bg-gradient-to-r from-pine to-pine-dark transition-all" style={{ width: `${pct}%` }} />
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink2">
        <span>학원 적립 <b className="text-ink">{won(mp.academyAmount)}</b> / 한도 {won(MONTHLY_CAP)}</span>
        {mp.capped && <span className="rounded bg-amber-soft px-1.5 py-0.5 font-bold text-amber">한도 달성! 🎉</span>}
        {mp.parentAmount > 0 && <span>· 부모님 용돈 <b className="text-ink">{won(mp.parentAmount)}</b> 💝</span>}
      </div>

      {mp.parent.length > 0 && (
        <div className="mt-3 grid gap-1">
          {mp.parent.slice(0, 3).map(e => (
            <div key={e.id} className="rounded-xl bg-amber-soft/40 px-3 py-2 text-sm">
              💝 부모님이 <b>{won(e.amount)}</b> 보태주셨어요{e.reason ? ` — “${e.reason}”` : ''}
            </div>
          ))}
        </div>
      )}

      {mp.days.length === 0 ? (
        <p className="mt-3 text-sm text-ink2">이번 달 적립 내역이 아직 없어요. 시간표를 완료하면 쌓이기 시작해요!</p>
      ) : (
        <div className="mt-3 grid gap-1.5">
          {mp.days.slice(0, 5).map(d => (
            <div key={d.date} className="rounded-xl border border-line/60 px-3 py-2">
              <div className="flex items-center gap-2 text-sm">
                <span className="font-bold">{Number(d.date.slice(5, 7))}/{Number(d.date.slice(8, 10))}</span>
                <div className="grow" />
                <span className={`font-black tabular-nums ${d.net > 0 ? 'text-pine-dark' : 'text-ink2'}`}>+{won(d.net)}</span>
              </div>
              <div className="mt-0.5 flex flex-wrap gap-x-2 gap-y-0.5 text-[11px] text-ink2">
                {d.items.map((it, i) => (
                  <span key={i} className={it.amount < 0 ? 'text-red-600' : ''}>
                    {it.label} {it.amount > 0 ? '+' : ''}{it.amount.toLocaleString('ko-KR')}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}


/* 🏫 복습 한 줄 — 과목 이름 + [문제풀이][오답작성] 두 칸 */
function ReviewRow({ r, meId, pv, onToggle, showDate }: {
  r: { date: string; day: string; subject: string; note: boolean; solve: boolean; wrong: boolean; done: boolean }
  meId: string
  pv: boolean
  onToggle: (key: string) => void
  showDate?: boolean
}) {
  return (
    <div className={`flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-sm ${
      r.done ? 'border-pine/40 bg-pine-soft/25' : 'border-line/70'}`}>
      {showDate && <span className="w-10 shrink-0 text-xs font-bold text-ink2">{r.day}요일</span>}
      <b className={`w-20 shrink-0 ${r.done ? 'text-ink2 line-through' : ''}`}>{r.subject}</b>
      {STEPS.map(step => {
        const on = r[step]
        return (
          <button key={step} disabled={pv}
            onClick={() => onToggle(reviewKey(meId, r.date, r.subject, step))}
            className={`rounded-full px-3 py-1.5 text-xs font-bold disabled:opacity-50 ${
              on ? 'bg-pine text-paper' : 'border border-line text-ink2'}`}>
            {on ? '✓ ' : ''}{STEP_LABEL[step]}
          </button>
        )
      })}
      {r.done && <span className="ml-auto text-xs font-black text-pine">끝!</span>}
    </div>
  )
}

// ── 🏫 학교 시험 카드 — 일정이 없으면 넣으라고, 있으면 D-day · 날짜별 과목 · 지금 시기의 과목별 할 일 ──
//    명수쌤 2026-09-17: "학생들 시험일정을 올리면 거기에 맞게 준비할 수 있도록 · 학생들이 입력하게 해줘"
function ExamCard({ studentId, exams, today }: { studentId: string; exams: import('../../types').SchoolExam[]; today: string }) {
  const exam = upcomingExamOf(exams, studentId, today)
  if (!exam) {
    return (
      <section className="rounded-2xl border border-line bg-white p-5">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="font-black">🏫 학교 시험</h2>
          <span className="text-sm text-ink2">시험 날짜와 과목을 넣어 두면 D-day에 맞춰 할 일을 알려 줘요.</span>
          <div className="grow" />
          <Link to="/student/exams" className="rounded-xl bg-pine px-4 py-2 text-sm font-black text-paper">시험 일정 입력하기 →</Link>
        </div>
      </section>
    )
  }
  const { dDay, state } = examState(exam, today)
  const phase = examPhase(exam, today)
  const tasks = examTasks(exam, today)
  return (
    <section className={`rounded-2xl border p-5 ${state === 'during' ? 'border-clay/50 bg-red-50/40' : dDay <= 7 ? 'border-amber/50 bg-amber-soft/30' : 'border-line bg-white'}`}>
      <div className="mb-2 flex flex-wrap items-baseline gap-2">
        <h2 className="font-black">🏫 {exam.name}</h2>
        <span className={`rounded-full px-2.5 py-1 text-sm font-black ${state === 'during' ? 'bg-clay text-white' : dDay <= 7 ? 'bg-amber text-white' : 'bg-pine-soft text-pine-dark'}`}>{dDayLabel(dDay)}</span>
        <span className="text-xs text-ink2">{exam.days.map(dayLabel).join(' → ')}</span>
        <div className="grow" />
        <Link to="/student/exams" className="text-xs font-bold text-pine hover:underline">일정 보기·고치기 →</Link>
      </div>
      <div className="rounded-xl bg-white/70 p-3">
        <div className="text-xs font-black">지금은 「{phase.label}」 시기 — {phase.hint}</div>
        <ul className="mt-1.5 grid gap-1 text-sm sm:grid-cols-2">
          {tasks.slice(0, 6).map((t, i) => (
            <li key={i} className="flex min-w-0 items-center gap-2">
              <b className="w-14 shrink-0 truncate">{t.subject}</b>
              <span className="min-w-0 grow truncate" title={t.text}>{t.text}</span>
              {t.link && <Link to={t.link} className="shrink-0 text-xs font-bold text-pine hover:underline">{t.linkLabel} →</Link>}
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
