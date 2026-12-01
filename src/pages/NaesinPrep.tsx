import { useUrlTab, useUrlParams } from '../lib/urlState'
import { useEffect, useMemo, useRef, useState } from 'react'
import ExamSchedulePanel from '../components/prep/ExamSchedulePanel'
import ExamSetPanel from '../components/prep/ExamSetPanel'
import { Link, useNavigate } from 'react-router-dom'
import SubTabs from '../components/SubTabs'
import { useStore, uid } from '../lib/store'
import { useBrand } from '../lib/brand'
import { useSubject, type Subject } from '../lib/subject'
import { curriculumFor } from '../data/curriculum'
import { DEFAULT_SHEET_OPTIONS, DIFF_LABEL, type Problem } from '../types'
import ProblemContent from '../components/ProblemContent'
import { AssignModal } from './WorksheetList'
import {
  TEXTBOOK_GRADE_FILTERS, RECOMMEND_GRADE_FILTERS, PUBLISHERS,
  naesinCurricula, coursePublisher, otherSubjectFilters, otherSubjectCourses, textbookSets, recommendSets, publisherSets, publishersFor, pickNaesinChain, naesinCount, indexPool, filterUsable,
  type NaesinSet,
} from '../lib/naesin'

/**
 * 🏫 내신 대비 — 매쓰플랫 「내신관」과 **같은 3탭·같은 문구·같은 칸** (2026-09-04 명수쌤 "매쓰플랫과 동일하게")
 *
 * 원본(teacher.mathflat.com/lesson-preparation/school-exam) 2026-09-04 실측 문구를 그대로 쓴다.
 * 다른 점은 딱 하나 — 교과서(출판사별) 문항 원본이 없어서 탭2 세트의 출판사가 「공통」이고,
 * 출판사를 고르면 표가 비면서 "준비 중"이라고 말한다. 있는 척하지 않는다.
 * 세트는 저장해 두지 않고 매번 계산한다. [출제하기]를 누를 때만 학습지로 굳힌다 (lib/naesin.ts).
 */

const TABS = [
  { key: 'hall', label: '내신관' },
  { key: 'textbook', label: '내신 대비 교과서' },
  { key: 'recommend', label: '내신 대비 추천' },
  { key: 'examset', label: '📝 시험대비·수업세트' },   // 2026-10-27 시험대비 세트·수업세트 과정 — 출제·채점 결과·학부모 보고
]

export default function NaesinPrep() {
  const [tab, setTab] = useUrlTab<string>('tab', 'hall')
  return (
    <div>
      {/* 📅 학생이 넣은 시험 일정 — D-day 순, 대비 학습지 유무 (2026-09-17) */}
      <ExamSchedulePanel />
      <SubTabs tabs={TABS} value={tab} onChange={setTab} />
      {tab === 'hall' && <Hall onGo={setTab} />}
      {tab === 'textbook' && <SetTable mode="textbook" />}
      {tab === 'recommend' && <SetTable mode="recommend" />}
      {tab === 'examset' && <ExamSetPanel />}
    </div>
  )
}

// ── 탭1 내신관 — 원본 3구역·문구 그대로 ─────────────────────────────────────

function Hall({ onGo }: { onGo: (tab: string) => void }) {
  const Chip = ({ t, tone }: { t: string; tone: string }) =>
    <span className={`shrink-0 rounded px-1.5 py-0.5 text-[11px] font-bold ${tone}`}>{t}</span>
  const TONE = { 학습지: 'bg-pine-soft text-pine-dark', 교재: 'bg-sky-100 text-sky-800', '내가 만드는': 'bg-rose-100 text-rose-800' } as const
  const Row = ({ tag, label, sub, to, onClick }: { tag: keyof typeof TONE; label: string; sub?: string; to?: string; onClick?: () => void }) => {
    const inner = (
      <div className="flex items-center gap-2 rounded-lg px-2 py-2 hover:bg-paper2/60">
        <Chip t={tag} tone={TONE[tag]} />
        <span className="text-sm font-semibold">{label}</span>
        {sub && <span className="text-xs text-ink2">| {sub}</span>}
        <span className="ml-auto text-ink2">›</span>
      </div>
    )
    return to ? <Link to={to}>{inner}</Link> : <button type="button" onClick={onClick} className="w-full text-left">{inner}</button>
  }

  return (
    <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_1.4fr]">
      <Link to="/prep/essay" className="flex flex-col justify-between rounded-2xl bg-gradient-to-br from-violet-600 to-indigo-700 p-6 text-white">
        <div>
          <p className="text-2xl font-black leading-snug">2학기 중간고사<br />서술형부터 잡자!</p>
          <p className="mt-3 text-sm text-white/80">학생이 쓴 풀이를 사진으로 올리면 채점·첨삭이 붙습니다.</p>
        </div>
        <span className="mt-6 inline-block rounded-lg bg-white/15 px-4 py-2 text-sm font-bold">서술형 AI 채점 · 첨삭 사용하기 ›</span>
      </Link>

      <div className="grid gap-3">
        <section className="rounded-2xl border border-line bg-white p-4">
          <p className="mb-1 text-sm font-black">학교별 기출</p>
          <Row tag="학습지" label="단원별 학습지" to="/make" />
          <Row tag="학습지" label="학교별 기출 족보" sub="시험지 업로드 → 문제은행" to="/prep/worksheet-upload" />
          <Row tag="학습지" label="학교별 기출 학습지" sub="중등, 고1 전체 지원" to="/prep/worksheet" />
          <Row tag="교재" label="학교별 기출 교재" sub="중등, 고1 전체 지원" to="/prep/workbook" />
        </section>

        <section className="rounded-2xl border border-line bg-white p-4">
          <p className="mb-1 text-sm font-black">교과서 종별 대비</p>
          <Row tag="학습지" label="교과서 빈출 기반 학습지" onClick={() => onGo('textbook')} />
          <Row tag="내가 만드는" label="교과서 내신 대비 문제" to="/make" />
        </section>

        <section className="rounded-2xl border border-line bg-white p-4">
          <p className="mb-1 text-sm font-black">시그니처 교재</p>
          <Row tag="교재" label="내신대비 시그니처 교재" to="/prep/workbook" />
          <Row tag="학습지" label="내신 대비 추천 학습지" onClick={() => onGo('recommend')} />
        </section>
      </div>
    </div>
  )
}

// ── 탭2·탭3 공용 표 — 원본과 같은 칸 구성 ───────────────────────────────────

function SetTable({ mode }: { mode: 'textbook' | 'recommend' }) {
  const { problems, ensureCourse, poolLoaded, saveWorksheet, addAssignment, students, klassOrder } = useStore()
  const brand = useBrand()
  const nav = useNavigate()

  // 2026-11-23 윤자혜 «내신대비 교과서에 수학만 있음» — 위 과목 단추가 수학 외이면 그 과목의 교과서(출판사)별 단원 학습지를 보여 준다
  const [subject] = useSubject()
  const other = subject !== '수학'
  const FILTERS = useMemo(() => other ? otherSubjectFilters(subject) : mode === 'textbook' ? TEXTBOOK_GRADE_FILTERS : RECOMMEND_GRADE_FILTERS, [other, subject, mode])
  // 🔙 학년·출판사 칩도 주소에 남긴다 — 미리보기·수정(✎)에 갔다가 뒤로 오면 보던 칩 그대로 (2026-11-23)
  const [giRaw, setGiRaw] = useUrlTab<string>(mode === 'textbook' ? 'gi' : 'rgi', '0')
  const gradeIdx = Math.max(0, Math.min(FILTERS.length - 1, Number(giRaw) || 0))
  const setGradeIdx = (i: number) => setGiRaw(String(i))
  const [publisher, setPublisher] = useUrlTab<string>('pub', '전체')
  const { patch: urlPatch } = useUrlParams()
  const subjectSeen = useRef(subject)
  useEffect(() => { if (subjectSeen.current !== subject) { subjectSeen.current = subject; urlPatch({ gi: null, rgi: null, pub: null }, true) } }, [subject])
  const [q, setQ] = useState('')
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const [assignSet, setAssignSet] = useState<NaesinSet | null>(null)
  const [assignMany, setAssignMany] = useState<NaesinSet[] | null>(null)   // 선택한 세트 일괄 출제
  const [previewSet, setPreviewSet] = useState<NaesinSet | null>(null)    // 저장 없이 보기

  const filter = FILTERS[gradeIdx] ?? FILTERS[0]
  // 🔴 「전체」 칩일 때만 전 과정. 예전엔 `courses.length ? … : 전부` 라서, 아직 못 만드는 칩
  //    (중1·중2·확통·기하 = courses 가 빈 배열)을 눌러도 14과정 세트가 통째로 떴다(2026-09-04 리뷰).
  const courseIds = filter.label === '전체' ? FILTERS.flatMap((f) => f.courses) : filter.courses
  const curricula = useMemo(
    () => other ? (courseIds.length ? courseIds.map(curriculumFor) : otherSubjectCourses(subject)).filter((c) => c.subject === subject) : naesinCurricula(courseIds),
    [courseIds.join(','), other, subject])
  // 출판사 칩 — 수학은 원본 10개 고정, 다른 과목은 이 학년 과정에 실제로 있는 출판사만
  const PUBS = useMemo<string[]>(() => other ? ['전체', ...[...new Set(curricula.map((c) => coursePublisher(c)))].sort((a, b) => a.localeCompare(b, 'ko'))] : [...PUBLISHERS], [other, curricula])
  useEffect(() => { if (!PUBS.includes(publisher)) setPublisher('전체', true) }, [PUBS, publisher])

  useEffect(() => { setChecked(new Set()) }, [gradeIdx, publisher, q, mode])

  const allSets = useMemo(() => {
    let all: NaesinSet[]
    if (mode === 'recommend') all = curricula.flatMap(recommendSets)
    else if (other) all = curricula.filter((c) => publisher === '전체' || coursePublisher(c) === publisher).flatMap(textbookSets)
    else if (publisher === '전체') {
      // 원본의 「전체」= 모든 출판사 행. 목차가 있는 출판사는 그 행으로, 목차가 없는 과정은 「공통」 세트로
      all = curricula.flatMap((c) => {
        const pubs = publishersFor(c.id)
        return pubs.length ? pubs.flatMap((p) => publisherSets(c, p)) : textbookSets(c)
      })
    } else all = curricula.flatMap((c) => publisherSets(c, publisher))      // 목차가 없으면 빈 표 → "준비 중"
    return all
  }, [curricula, mode, publisher, other])
  // 표에 보여줄 것만 검색어로 거른다. **뽑기에는 allSets 를 쓴다** —
  // 검색으로 형제(1·2·3번)가 목록에서 사라지면 체인 제외가 조용히 풀려, 같은 세트인데
  // 검색 유무에 따라 다른 문항이 굳는다(2026-09-04 리뷰).
  const sets = useMemo(() => {
    const needle = q.trim()
    return needle ? allSets.filter((s) => s.title.includes(needle) || s.subtitle.includes(needle)) : allSets
  }, [allSets, q])

  // 이 화면이 다루는 과정의 풀만 걸러 둔다 — 세트마다 전체 풀을 훑지 않게
  const pool = useMemo<Problem[]>(() => {
    const ids = new Set(curricula.flatMap((c) => c.units.flatMap((u) => u.mids.flatMap((m) => m.subs.flatMap((s) => s.types.map((t) => t.id))))))
    return problems.filter((p) => ids.has(p.typeId))
  }, [curricula, problems])
  const index = useMemo(() => indexPool(pool), [pool])
  const counts = useMemo(() => new Map(sets.map((s) => [s.key, naesinCount(s, index)])), [sets, index])
  // 원본처럼 한 페이지씩 — 「전체」는 세트가 천 개를 넘어 한 번에 그리면 느리다
  const PAGE = 30
  const [page, setPage] = useState(0)
  useEffect(() => { setPage(0) }, [gradeIdx, publisher, q, mode])
  const pageSets = sets.slice(page * PAGE, page * PAGE + PAGE)
  const pages = Math.max(1, Math.ceil(sets.length / PAGE))
  // 풀은 **보이는 페이지 + 다음 페이지의 과정만** 싣는다 — 「전체」에서 14과정 35MB를 한꺼번에 받지 않게
  const needed = useMemo(() => new Set([...pageSets, ...sets.slice((page + 1) * PAGE, (page + 2) * PAGE)].map((x) => x.courseId)), [pageSets, sets, page])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { needed.forEach((id) => ensureCourse(id)) }, [needed])
  const loading = [...needed].some((id) => !poolLoaded.has(id))

  /** 세트를 학습지로 굳힌다 — 원본도 목록의 세트는 출제 순간에 학습지가 된다 */
  function materialize(set: NaesinSet): string | null {
    const picked = pickNaesinChain(allSets, set, index)
    if (picked.length === 0) { alert('이 범위의 문제가 문제은행에 아직 없습니다.'); return null }
    const id = uid('ws')
    saveWorksheet({
      id, title: set.title, author: brand, grade: set.semester, subject: (set.subject ?? '수학') as Subject,
      tags: ['내신대비', set.level], theme: 'amber',
      problemIds: picked.map((p) => p.id), conceptIds: [],
      options: { ...DEFAULT_SHEET_OPTIONS, showTypeName: true, autoGrade: true },
      listIds: [], createdAt: new Date().toISOString(), deletedAt: null,
    })
    return id
  }
  /** 🔍 미리보기 — 원본처럼 **저장하지 않고** 본다. 훑어보기만 해도 학습지 목록이 쌓이던 문제를 막는다 */
  const preview = (set: NaesinSet) => setPreviewSet(set)
  /** ✎ 수정 — 원본의 ✎ 처럼 편집기로 간다. 우리 마법사는 과정·유형을 URL로 받아 STEP1을 채운다(저장 없음) */
  const edit = (set: NaesinSet) => nav(`/make?course=${encodeURIComponent(set.courseId)}&types=${encodeURIComponent(set.typeIds.join(','))}`)

  const pill = (on: boolean, empty = false) =>
    `whitespace-nowrap rounded-md border px-2.5 py-1 text-xs font-semibold ${on ? 'border-pine bg-pine text-paper' : 'border-line text-ink2 hover:border-pine'} ${empty ? 'opacity-50' : ''}`
  const cols = mode === 'textbook' ? 8 : 8

  return (
    <div className="mt-4">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm font-black">{mode === 'textbook' ? '내신 대비 교과서란?' : '내신 대비 추천이란?'}</p>
          <p className="mt-0.5 text-xs text-ink2">
            {mode === 'textbook'
              ? '교과서 별 단원정리에 해당되는 문제의 쌍둥이문제로 구성한 학습지입니다.'
              : <>각종 교과서에서 자주 출제되는 유형을 토대로 내신 대비에 최적화된 문제들로 구성한 학습지입니다. <span className="cursor-help underline decoration-dotted" title="학생이 학생앱에서 답을 입력하면 정답을 앱이 바로 채점합니다. 선생님은 결과만 확인하면 됩니다.">자동 채점이란?</span></>}
          </p>
        </div>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="학습지명 검색"
          className="w-56 rounded-lg border border-line bg-white px-3 py-1.5 text-sm" />
      </div>

      {/* 학년 필터 — 원본 문구·순서 그대로. 우리 과정이 안 이어진 칩은 흐리게 */}
      <div className="mb-2 flex flex-wrap gap-1.5">
        {FILTERS.map((f, i) => (
          <button key={f.label} type="button" onClick={() => setGradeIdx(i)}
            className={pill(i === gradeIdx, !other && !filterUsable(f))}>{f.label}</button>
        ))}
      </div>
      {/* 출판사 필터 — 탭2에만. 원본 10개 그대로 */}
      {mode === 'textbook' && (
        <div className="mb-3 flex flex-wrap gap-1.5">
          {PUBS.map((p) => (
            <button key={p} type="button" onClick={() => setPublisher(p)} className={pill(p === publisher, !other && p !== '전체')}>{p}</button>
          ))}
          {loading && <span className="ml-2 self-center text-xs text-ink2">문제 풀 불러오는 중…</span>}
        </div>
      )}
      {mode === 'recommend' && loading && <p className="mb-2 text-xs text-ink2">문제 풀 불러오는 중…</p>}

      {checked.size > 0 && (
        <div className="mb-2 flex items-center gap-3 rounded-xl border border-pine/40 bg-pine-soft/40 px-4 py-2 text-sm">
          <span className="font-bold">{checked.size}개 선택</span>
          <button type="button" onClick={() => {
              const targets = sets.filter((x) => checked.has(x.key) && (counts.get(x.key) ?? 0) > 0)
              const skipped = checked.size - targets.length
              if (targets.length === 0) { alert('고른 학습지에 문항이 없습니다. 문제 풀이 다 오면 다시 시도해 주세요.'); return }
              if (!confirm(`학습지 ${targets.length}개를 한 번에 만듭니다.${skipped > 0 ? `\n(문항이 없는 ${skipped}개는 제외)` : ''} 계속할까요?`)) return
              setAssignMany(targets)
            }}
            className="rounded-lg bg-pine px-3 py-1.5 text-xs font-semibold text-paper hover:bg-pine-dark">출제하기</button>
          <button type="button" onClick={() => setChecked(new Set())} className="text-xs text-ink2 hover:underline">선택 해제</button>
        </div>
      )}
      <div className="overflow-x-auto rounded-2xl border border-line bg-white">
        <table className="w-full min-w-[860px] text-sm">
          <thead>
            <tr className="border-b border-line bg-paper2/60 text-xs text-ink2">
              <th className="w-10 px-3 py-3">
                <input type="checkbox" className="h-4 w-4 accent-pine" title="이 페이지 전체 선택"
                  checked={pageSets.length > 0 && pageSets.every((s) => checked.has(s.key))}
                  onChange={(e) => setChecked((c) => { const nx = new Set(c); pageSets.forEach((s) => { if (e.target.checked) nx.add(s.key); else nx.delete(s.key) }); return nx })} />
              </th>
              <th className="whitespace-nowrap px-3 py-3">학년</th>
              {mode === 'textbook' && <th className="whitespace-nowrap px-3 py-3">출판사</th>}
              <th className="px-3 py-3 text-left">학습지명</th>
              <th className="whitespace-nowrap px-3 py-3">문제수</th>
              {mode === 'recommend' && <th className="whitespace-nowrap px-3 py-3">난이도</th>}
              <th className="whitespace-nowrap px-3 py-3">미리보기</th>
              <th className="whitespace-nowrap px-3 py-3">수정</th>
              <th className="whitespace-nowrap px-3 py-3">출제</th>
            </tr>
          </thead>
          <tbody>
            {sets.length === 0 && (
              <tr><td colSpan={cols} className="px-3 py-10 text-center text-sm text-ink2">
                {other && sets.length === 0 && !loading && allSets.length === 0
                  ? `「${subject}」 ${filter.label === '전체' ? '' : filter.label + ' '}교과서 단원 학습지는 준비 중입니다.`
                  : mode === 'textbook' && publisher !== '전체' && !other
                  ? `「${publisher}」 교과서 문항은 준비 중입니다. 「전체」에서 단원별 세트를 쓰세요.`
                  : !other && !filterUsable(filter)
                    ? `「${filter.label}」 과정은 준비 중입니다.`
                    : '해당하는 학습지가 없습니다.'}
              </td></tr>
            )}
            {pageSets.map((s) => {
              const n = counts.get(s.key) ?? 0
              const can = n > 0
              return (
                <tr key={s.key} className="border-b border-line last:border-b-0 hover:bg-paper2/40">
                  <td className="px-3 py-3 text-center">
                    <input type="checkbox" className="h-4 w-4 accent-pine" checked={checked.has(s.key)}
                      onChange={() => setChecked((c) => { const nx = new Set(c); if (nx.has(s.key)) nx.delete(s.key); else nx.add(s.key); return nx })} />
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-center">
                    <div className="font-semibold">{s.grade}</div>
                    <div className="text-[11px] text-ink2">{s.revision}</div>
                  </td>
                  {mode === 'textbook' && <td className="whitespace-nowrap px-3 py-3 text-center text-ink2">{s.publisher}</td>}
                  <td className="px-3 py-3">
                    <div className="flex items-center gap-2">
                      <button type="button" onClick={() => can && preview(s)} disabled={!can}
                        className="text-left font-bold hover:underline disabled:cursor-default disabled:opacity-50 disabled:no-underline">{s.title}</button>
                      {mode === 'recommend' && (
                        <span className="shrink-0 rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-600">자동 채점</span>
                      )}
                    </div>
                    <div className="mt-0.5 text-xs font-semibold text-blue-500">
                      {s.subtitle}
                      {!can && !loading && <span className="ml-2 font-normal text-ink2">— 문제은행에 아직 없음</span>}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-center">{n}</td>
                  {mode === 'recommend' && <td className="whitespace-nowrap px-3 py-3 text-center">{s.diffLabel}</td>}
                  <td className="px-3 py-3 text-center">
                    <button type="button" onClick={() => preview(s)} disabled={!can} title="미리보기"
                      className="rounded-lg border border-line px-2.5 py-1.5 hover:bg-paper2 disabled:opacity-40">🔍</button>
                  </td>
                  <td className="px-3 py-3 text-center">
                    <button type="button" onClick={() => edit(s)} title="이 범위로 편집기 열기"
                      className="rounded-lg border border-line px-2.5 py-1.5 hover:bg-paper2">✎</button>
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-center">
                    <button type="button" onClick={() => setAssignSet(s)} disabled={!can}
                      className="rounded-lg bg-pine px-3 py-1.5 text-xs font-semibold text-paper hover:bg-pine-dark disabled:opacity-40">출제하기</button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {pages > 1 && (
        <div className="mt-2 flex items-center justify-center gap-3 text-sm">
          <button type="button" disabled={page === 0} onClick={() => setPage((p) => p - 1)} className="rounded-lg border border-line px-3 py-1 disabled:opacity-40">‹</button>
          <span className="text-ink2">{page + 1} / {pages}</span>
          <button type="button" disabled={page >= pages - 1} onClick={() => setPage((p) => p + 1)} className="rounded-lg border border-line px-3 py-1 disabled:opacity-40">›</button>
        </div>
      )}

      {previewSet && (
        <PreviewModal
          set={previewSet}
          problems={pickNaesinChain(allSets, previewSet, index)}
          onClose={() => setPreviewSet(null)}
          onAssign={() => { setAssignSet(previewSet); setPreviewSet(null) }}
          onEdit={() => edit(previewSet)}
        />
      )}
      {assignMany && assignMany.length > 0 && (
        <AssignModal
          title={`학습지 ${assignMany.length}개`}
          students={students.filter((s) => s.active)}
          klassOrder={klassOrder}
          initial={[]}
          onClose={() => setAssignMany(null)}
          onSubmit={(ids, kind, reveal, exam, scheduledAt) => {
            // T14 — 예약 출제 시각을 버리지 않고 넘긴다
            for (const set of assignMany) { const id = materialize(set); if (id) addAssignment(id, ids, kind, reveal, exam, scheduledAt) }
            setAssignMany(null); setChecked(new Set())
            nav('/prep/worksheet')
          }}
        />
      )}
      {assignSet && (
        <AssignModal
          title={`「${assignSet.title}」`}
          students={students.filter((s) => s.active)}
          klassOrder={klassOrder}
          initial={[]}
          onClose={() => setAssignSet(null)}
          onSubmit={(ids, kind, reveal, exam, scheduledAt) => {
            const id = materialize(assignSet)
            if (id) addAssignment(id, ids, kind, reveal, exam, scheduledAt)
            setAssignSet(null)
            if (id) nav(`/worksheet/${id}`)
          }}
        />
      )}
    </div>
  )
}

// ── 🔍 미리보기 — 저장 없이 문항만 본다 (원본의 미리보기와 같은 역할) ─────────────
function PreviewModal({ set, problems, onClose, onAssign, onEdit }: {
  set: NaesinSet; problems: Problem[]; onClose: () => void; onAssign: () => void; onEdit: () => void
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col rounded-2xl bg-white shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 border-b border-line px-5 py-3">
          <div className="min-w-0">
            <p className="truncate text-sm font-black">{set.title}</p>
            <p className="text-xs text-ink2">{set.subtitle} · {problems.length}문제 · 난이도 {set.diffLabel}</p>
          </div>
          <button type="button" onClick={onEdit} className="ml-auto rounded-lg border border-line px-3 py-1.5 text-xs font-semibold hover:bg-paper2">✎ 수정</button>
          <button type="button" onClick={onAssign} className="rounded-lg bg-pine px-3 py-1.5 text-xs font-semibold text-paper hover:bg-pine-dark">출제하기</button>
          <button type="button" onClick={onClose} className="rounded-lg px-2 py-1 text-ink2 hover:bg-paper2">✕</button>
        </div>
        <div className="grid gap-4 overflow-y-auto p-5 sm:grid-cols-2">
          {problems.length === 0 && <p className="col-span-2 py-10 text-center text-sm text-ink2">이 범위의 문제가 문제은행에 아직 없습니다.</p>}
          {problems.map((p, i) => (
            <div key={p.id} className="rounded-xl border border-line p-3">
              <div className="mb-1.5 flex items-center gap-2 text-[11px] text-ink2">
                <span className="font-black text-ink">{i + 1}</span>
                <span className="rounded bg-paper2 px-1.5 py-0.5">{DIFF_LABEL[p.diff]}</span>
                <span>{p.kind}</span>
              </div>
              <ProblemContent p={p} textClass="text-sm" />
            </div>
          ))}
        </div>
        <p className="border-t border-line px-5 py-2 text-[11px] text-ink2">미리보기는 저장되지 않습니다. [출제하기]를 누를 때 학습지가 만들어집니다.</p>
      </div>
    </div>
  )
}
