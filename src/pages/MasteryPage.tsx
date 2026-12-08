import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { useStore } from '../lib/store'
import { countByType } from '../lib/probIndex'
import { useSubject, SUBJECTS, type Subject } from '../lib/subject'
import { CURRICULA } from '../data/curriculum'
import MasteryRunner from '../components/MasteryRunner'
import MasteryPrint, { type PrintKind } from '../components/MasteryPrint'
import BlankTest from '../components/BlankTest'
import { newMastery, type MasteryState } from '../lib/mastery'
import { todaySet } from '../lib/masterySet'
import type { Problem } from '../types'
import MasteryQueue, { typeNameOf, useWrongTypes } from '../components/MasteryQueue'
import HoedokPanel from '../components/HoedokPanel'
import { ENG3, eng3OfName, type Eng3 } from '../lib/engType3'

// 🏫 학교급 단추 — 과목 단추 위(2026-10-28 명수쌤 «중등,고등 상위 단추만들어줘»).
//    학년 글자가 «초»로 시작하면 초등, «중»이면 중등, 나머지(고1·고2·고3·공통수학1·대수…)는 고등.
//    초등 단추는 그 과목에 초등 과정이 있을 때만 보인다(수학) — 빼면 초등 수학 승강제로 갈 길이 끊긴다.
type Level = '초등' | '중등' | '고등'
const LEVELS: Level[] = ['초등', '중등', '고등']
const levelOf = (g: string | undefined): Level => (g?.startsWith('초') ? '초등' : g?.startsWith('중') ? '중등' : '고등')

// 📖 출판사 단추 — 국어·영어만(2026-10-28 명수쌤 «출판사 단추 만들어»).
//    교과서·족보 과정은 book 칸(«비상(박영민)»), 내신 기출(ns-)은 이름 끝 괄호(«(천재·노미숙)»)에서 출판사 이름만 뗀다.
//    출판사가 없는 과정(국어·영어 유형 체계, 시험대비 등)은 «공통»으로 묶는다.
const PUB_SUBJECTS: string[] = ['국어', '영어']
const pubOf = (c: { id: string; label: string; book?: string }): string => {
  const raw = c.book ?? (c.id.startsWith('ns-') ? /\(([^)]+)\)\s*$/.exec(c.label)?.[1] : undefined)
  return (raw && /^[^(·\s]+/.exec(raw)?.[0]) || '공통'
}
import { stateToStart, scopeLoaded, type WrongTypeRow } from '../lib/wrongTypes'
import { filterByEngBook } from '../data/engBooks'
import { readSticky, writeSticky } from './student/common'
import { currentSem, korCourseFor } from '../data/korBooks'
import { schoolBookFor } from '../data/schoolPub'
import { ENGBOOK_COURSES } from '../data/curriculum-engbook'
import { findUnit, tellHost } from '../lib/unitScope'
import { pushWrong } from '../lib/wrongFeed'
import { noteMastery } from '../lib/progFeed'

/**
 * 🪜 유형 마스터 — 유형 하나를 **끝까지** 물고 늘어지는 화면 (2026-09-05 명수쌤 지시)
 *
 *   개념 빈칸 ↔ 기본 ↔ 표준 ↔ 심화 ↔ 최상
 *   틀리면 내려가 다시 이해시키고, 두 번 연속 맞히면 올린다.
 *
 * 🔴 **과목을 가리지 않는다.** 사다리는 `유형 + 문제풀 + 개념카드` 세 가지만 있으면 돌아간다
 *    (2026-09-05 명수쌤: "모든과목 문제은행이 수학처럼 … 최종 유형정복까지").
 *    수학·과학·사회·역사는 문제풀이 있으니 개념카드가 채워지는 대로 그 과정이 열린다.
 *
 * 들어오는 길 둘 — 유형을 직접 고르거나, 학생이 **방금 틀린 문항**에서 넘어온다
 * (`?type=<유형id>&base=<문항id>`). 진행상태는 학생별·유형별로 저장돼 기기를 바꿔도 이어진다.
 */

type TypeRow = { id: string; name: string; course: string; sub: string }

/**
 * 🗺️ 커리큘럼 **밖** 유형의 소속 과정 — public/type-course.json (scripts/build-type-course.mjs 가 만든다)
 *
 * 🔴 왜 필요한가 (2026-09-12 실측)
 *    커리큘럼 트리에 등록된 유형은 6,684개인데, 실제 문항은 그보다 훨씬 넓게 붙어 있다 —
 *    이미지 풀 1,322,593문항 중 **712,189건(53.8%)**, 교재(wb-match) **78,673문항**이
 *    커리큘럼에 없는 유형이다. 그런 문항을 틀리면 정복 큐에는 줄이 서는데
 *    아래 `row` 를 못 찾아 **[정복 시작]이 아무 반응도 없었다**(게다가 상태는 저장돼 '진행중'으로 영영 남음).
 *    사다리 자체는 `유형 + 문제풀` 만 있으면 도니까, 과정만 알아내면 그대로 돌릴 수 있다.
 */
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

/** 커리큘럼 트리 안에서만 찾는다 (색인 fallback 없이) */
function courseOfTypeInCurriculum(typeId: string): string | null {
  for (const c of CURRICULA) for (const u of c.units) for (const m of u.mids)
    for (const s of m.subs) for (const t of s.types) if (t.id === typeId) return c.id
  return null
}

/** 유형이 속한 과정 — 틀린 문항에서 넘어올 때 과정을 알아내려고 쓴다 */
function courseOfType(typeId: string): string | null {
  for (const c of CURRICULA) for (const u of c.units) for (const m of u.mids)
    for (const s of m.subs) for (const t of s.types) if (t.id === typeId) return c.id
  return typeCourse?.[typeId] ?? null
}

// 🔢 2026-11-28 윤자혜 선생님 «다면체의 면의 개수 127문항 — 같은 유형이 너무 많아 시간이 오래 걸린다는데» —
//    학생은 목록의 «127문항»을 다 풀어야 하는 줄 알았다(실제로는 14문제로 마스터). 문제은행 수 대신
//    «얼마나 풀게 되는지»를 보인다. 문제은행 수는 마우스를 올리면 보인다.
function 풀양(st: MasteryState | undefined): string {
  const done = Array.isArray(st?.log) ? st!.log.length : 0
  if (st?.mastered) return `${done}문제로 마스터`
  if (done > 0) return `${done}문제 풀었어요`
  return '보통 10문제 안팎'
}

// 🔙 2026-11-29 윤자혜 선생님 «학생앱에서 승강제를 누르면 승강제 처음 화면으로 안 돌아감» —
//    기기에 기억해 둔 «마지막 유형»으로 다시 여는 것(10/1)은 앱을 «새로 띄웠을 때» 한 번만 한다.
//    앱 안에서 다른 메뉴에 갔다가 [승강제]로 오면 유형 목록(처음 화면)이 나온다.
const stickyRestored = new Set<string>()

export default function MasteryPage({ studentId: studentIdProp = 'me' }: { studentId?: string }) {
  const { problems, ensureCourse, poolLoaded, masteries, saveMastery, allStudents, gradings, wbItems, studentAppConfig, updateStudent } = useStore()
  const [params, setParams] = useSearchParams()
  const nav = useNavigate()
  // 📕 채점 단위 정복 (`?grading=<채점id>[,<채점id>]`) — 그 채점의 **오답 유형만** 줄 세워 바로 사다리로.
  //    들어오면 첫 유형이 자동으로 열리고, 하나를 정복하면 다음 유형으로 넘어간다 (2026-09-19 명수쌤 지시).
  const scopeIds = useMemo(() => (params.get('grading') ?? '').split(',').map((x) => x.trim()).filter(Boolean), [params])
  const scoped = scopeIds.length > 0
  // 쪽 범위(`&p=12-12`) — 학생 쪽 화면·선생님 채점 범위에서 들어오면 그 쪽의 오답만 (리뷰 F7)
  const pageRange = useMemo<[number, number] | undefined>(() => {
    const m = /^(\d+)(?:-(\d+))?$/.exec(params.get('p') ?? '')
    return m ? [Number(m[1]), Number(m[2] ?? m[1])] : undefined
  }, [params])
  // 선생님이 특정 학생의 사다리를 열어 본다 (`?student=<학생id>`) — 학생 대신 확인·시연할 때 (2026-09-08)
  const studentId = params.get('student') ?? studentIdProp
  const viewingName = params.get('student') ? (allStudents.find((s) => s.id === studentId)?.name ?? studentId) : null
  const [subject, setSubject] = useSubject()

  const paramType = params.get('type')
  const paramBase = params.get('base')
  // 🔗 오늘 단원 승강제 (`?unit=<단원id>`, 2026-10-19) — 관리앱 학생앱 [✏️ 문제풀이 · 풀러 가기] 로 들어온다.
  //    그 단원 유형을 커리큘럼 순서대로 하나씩 끝까지(개념→…→최상) 올리고, 정복하면 다음 유형을 바로 연다.
  const unitParam = params.get('unit')
  const unit = useMemo(() => findUnit(unitParam), [unitParam])
  // 🔴 2026-10-01 명수쌤 「승강제 과학을 풀다가 화면이 멈춰서 홈화면 나갔다 들어오면 다시 처음으로 간대」 —
  //    고른 과정·유형이 화면 안에만 있어서, 태블릿이 앱을 내렸다 다시 띄우면 기본값(중1-1 수학 목록)으로 돌아갔다.
  //    학생 화면이면 기기에 기억해 두고 그 자리로 다시 연다(링크로 들어온 유형·과정이 있으면 그것이 먼저).
  const stickyKey = studentIdProp !== 'me' && !scoped && !params.get('student') ? `${studentIdProp}:mastery` : null
  const [stuck] = useState(() =>
    stickyKey && !stickyRestored.has(stickyKey) && !paramType && !params.get('course') && !unitParam ? readSticky<{ course: string; typeId: string | null }>(stickyKey) : undefined)
  useEffect(() => { if (stickyKey) stickyRestored.add(stickyKey) }, [stickyKey])
  // 승강제 화면에서 위 메뉴 [승강제]를 또 누르면(같은 주소로 다시 이동) 유형 목록으로 — 주소의 ?type= 등이 바뀐 이동은 건드리지 않는다
  const routerLoc = useLocation()
  const lastLoc = useRef({ key: routerLoc.key, search: routerLoc.search })
  useEffect(() => {
    const prev = lastLoc.current
    lastLoc.current = { key: routerLoc.key, search: routerLoc.search }
    if (prev.key !== routerLoc.key && prev.search === routerLoc.search && !routerLoc.search) setTypeId(null)
  }, [routerLoc.key, routerLoc.search])
  // 🪜 학생 메뉴 «승강제»로 바로 들어오면(2026-11-27 윤자혜 선생님) 학생 학년·이번 학기 과정부터 연다 — 예전엔 늘 중1-1
  //    과목 단추를 눌러도 그 과목의 학생 학년 과정으로 옮긴다
  const gradeCourseFor = (sub: Subject) => {
    const st = allStudents.find((x) => x.id === studentId)
    const g = /^(초|중|고)(\d)/.exec(st?.grade ?? '')
    if (!g) return undefined
    const want = `${g[1]}${g[2]}-${currentSem()}`
    // 그 학교 시험대비 과정이 있으면 그것부터(내포중 2회고사 등)
    return (st?.school ? CURRICULA.find((c) => (c.subject ?? '수학') === sub && c.grade === want && c.label.includes(st.school!)) : undefined)
      ?? CURRICULA.find((c) => (c.subject ?? '수학') === sub && c.grade === want && !c.book)
      ?? CURRICULA.find((c) => (c.subject ?? '수학') === sub && c.grade === want)
  }
  const gradeCourse = gradeCourseFor(subject)?.id
  const [course, setCourse] = useState(
    () => params.get('course') ?? unit?.course.id ?? (paramType && courseOfType(paramType)) ?? stuck?.course ?? gradeCourse ?? 'm1-1',
  )
  const [q, setQ] = useState('')
  // 🔤 영어 3유형 따로 풀기 — 빈칸 추론·문장 삽입·함축 의미만 골라 본다 (2026-12-01 유튜브 조사 반영)
  const [eng3, setEng3] = useState<Eng3 | null>(null)
  const [typeId, setTypeId] = useState<string | null>(paramType ?? stuck?.typeId ?? null)
  useEffect(() => { if (stickyKey) writeSticky(stickyKey, { course, typeId }) }, [stickyKey, course, typeId])
  // 🔙 2026-11-28 윤자혜 선생님 «되돌아가기를 누르면 전 화면이 아닌 처음 화면으로 돌아가 항목을 다시 찾아야» —
  //    유형을 열어도 브라우저 기록이 안 쌓여 «뒤로»가 앱 첫 화면으로 나갔다. 유형을 열 때 기록을 한 칸 쌓아
  //    «뒤로»가 고른 과정·탭 그대로인 유형 목록(또는 바로 전 유형)으로 오게 한다. 주소는 바꾸지 않는다.
  useEffect(() => {
    const onPop = (e: PopStateEvent) => setTypeId(((e.state as { mtype?: string | null } | null)?.mtype) ?? null)
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  useEffect(() => {
    const st = (window.history.state ?? {}) as { mtype?: string | null }
    const cur = st.mtype ?? null
    if (typeId && cur !== typeId) window.history.pushState({ ...st, mtype: typeId }, '')
    else if (!typeId && cur) window.history.replaceState({ ...st, mtype: null }, '')
  }, [typeId])
  const [mode, setMode] = useState<'풀기' | '인쇄' | '백지'>('풀기')
  // 종이판 두 가지 — 목록의 «종이로» 체크는 예전처럼 승강제 종이판, 풀기 화면 🖨 단추는 문제지(그 유형 전 문항)
  const [printKind, setPrintKind] = useState<PrintKind>('승강제')
  // ✏️ [종이 답 채점]으로 들어오면 채점 칸을 문제지 맨 위에 둔다(학생을 안 골랐으면 안내) (2026-11-29 윤자혜 선생님)
  const [gradeFirst, setGradeFirst] = useState(false)
  // 📝 백지 시험에서 연 종이판은 닫으면 백지 시험으로 돌아간다
  const [printFrom, setPrintFrom] = useState<'풀기' | '백지'>('풀기')

  useEffect(() => { ensureCourse(course) }, [course])   // eslint-disable-line react-hooks/exhaustive-deps

  // 🗺️ 유형→과정 색인은 fetch 라 첫 렌더에 없다. 도착한 뒤 **커리큘럼 밖 유형이면 과정을 다시 맞춘다.**
  //    (안 하면 `?type=` 링크로 들어온 커리큘럼 밖 유형이 기본값 m1-1 풀을 보고 빈 화면이 된다)
  const [, setIdxReady] = useState(0)
  useEffect(() => {
    loadTypeCourse().then((idx) => {
      setIdxReady((n) => n + 1)
      if (typeId && !courseOfTypeInCurriculum(typeId) && idx[typeId]) setCourse(idx[typeId])
    })
  }, [typeId])

  // 과목 스위처에 맞는 과정만 보여 준다 (subject 없는 과정 = 수학)
  const courses = useMemo(
    () => CURRICULA.filter((c) => (c.subject ?? '수학') === subject),
    [subject],
  )
  // 학교급 — 지금 과정의 학년에서 따온다(링크로 들어온 과정도 그 학교급 단추가 켜진다)
  const [level, setLevel] = useState<Level>(() => levelOf(CURRICULA.find((x) => x.id === course)?.grade))
  useEffect(() => { const c = CURRICULA.find((x) => x.id === course); if (c) setLevel(levelOf(c.grade)) }, [course])
  const levelCourses = useMemo(() => courses.filter((c) => levelOf(c.grade) === level), [courses, level])
  // 출판사 — 과목·학교급을 바꾸면 «전체»로 돌아간다
  const pubOn = PUB_SUBJECTS.includes(subject)
  const [pub, setPub] = useState('전체')
  useEffect(() => { setPub('전체') }, [subject, level])
  const pubs = useMemo(() => {
    const m = new Map<string, number>()
    for (const c of levelCourses) m.set(pubOf(c), (m.get(pubOf(c)) ?? 0) + 1)
    return [...m.entries()].sort((a, b) => (a[0] === '공통' ? 1 : b[0] === '공통' ? -1 : a[0].localeCompare(b[0], 'ko')))
  }, [levelCourses])
  const pubCourses = useMemo(() => (pub === '전체' ? levelCourses : levelCourses.filter((c) => pubOf(c) === pub)), [levelCourses, pub])
  const pickPub = (p: string) => {
    setPub(p)
    const list = p === '전체' ? levelCourses : levelCourses.filter((c) => pubOf(c) === p)
    if (list.length && !list.some((c) => c.id === course)) { setCourse(list[0].id); setTypeId(null) }
  }
  // 과목 단추 — 과목만 바꾸면 고른 과정(속값)이 앞 과목에 남아 목록이 엉뚱한 과목을 보여 줬다(10-28 실측: 국어를 눌렀는데 초등 수학 유형).
  //    그래서 그 과목의 «지금 학교급» 첫 과정으로 함께 옮긴다(그 학교급에 없으면 그 과목 첫 과정).
  const pickSubject = (sub: Subject) => {
    const list = CURRICULA.filter((c) => (c.subject ?? '수학') === sub)
    const first = gradeCourseFor(sub) ?? list.find((c) => levelOf(c.grade) === level) ?? list[0]
    setSubject(sub)
    if (first && first.id !== course) { setCourse(first.id); setTypeId(null) }
  }
  const pickLevel = (l: Level) => {
    setLevel(l)
    const first = courses.find((c) => levelOf(c.grade) === l)
    if (first && levelOf(CURRICULA.find((x) => x.id === course)?.grade) !== l) { setCourse(first.id); setTypeId(null) }
  }
  // 🔴 링크로 들어온 과정(예: 국어)이 지금 과목(수학)과 다르면 **과목을 먼저 맞춘다.**
  //    안 그러면 아래 효과가 「그 과목에 없는 과정」이라 보고 첫 과정으로 되돌려 버린다
  //    (2026-09-05 실물에서 발견 — 국어 링크가 초1-1 수학으로 튀었다).
  useEffect(() => {
    const c = CURRICULA.find((x) => x.id === course)
    const want = c?.subject ?? '수학'
    if (want !== subject) setSubject(want)
  }, [course])   // eslint-disable-line react-hooks/exhaustive-deps

  // 고른 과정이 그 과목에 없으면 첫 과정으로 옮긴다.
  // 단 **과목을 바꾸는 중이면 건드리지 않는다** — 위 효과가 과목을 맞추기 전에
  // 이게 먼저 돌면 링크로 연 유형이 풀려 목록으로 튄다(2026-09-05 실물에서 발견).
  useEffect(() => {
    const cur = CURRICULA.find((x) => x.id === course)
    // 커리큘럼 **밖** 과정(색인으로 찾은 h-s1 등)에서 사다리를 여는 중이면 건드리지 않는다 —
    // 안 그러면 과목이 바뀌는 순간 방금 연 유형이 닫혀 자동 시작이 조용히 취소된다 (2026-09-19 리뷰 F5)
    if (!cur && typeId) return
    if ((cur?.subject ?? '수학') !== subject) return      // 아직 과목이 안 맞았다 — 기다린다
    if (courses.length && !courses.some((c) => c.id === course)) {
      setCourse((courses.find((c) => levelOf(c.grade) === level) ?? courses[0]).id); setTypeId(null)
    }
  }, [courses, subject])   // eslint-disable-line react-hooks/exhaustive-deps

  const rows = useMemo<TypeRow[]>(() => {
    const c = CURRICULA.find((x) => x.id === course)
    if (!c) return []
    const out: TypeRow[] = []
    for (const u of c.units) for (const m of u.mids) for (const s of m.subs) for (const t of s.types)
      out.push({ id: t.id, name: t.name, course, sub: s.name })
    return out
  }, [course])

  const shown = useMemo(() => {
    const k = q.trim()
    return (k ? rows.filter((r) => r.name.includes(k) || r.sub.includes(k)) : rows).slice(0, 300)
  }, [rows, q])

  // 📗 영어는 **학생이 쓰는 교과서 문항만** 낸다 — 다른 출판사 본문은 처음 보는 지문이라
  //    내신 대비가 안 된다 (2026-09-12 명수쌤 지시). 교과서 미지정이면 거르지 않는다.
  //    교과서에 매이지 않는 문항(어휘·어법·씨앗)은 book 이 없어 항상 남는다.
  // 🏫 학생 정보에 교과서를 안 적었으면 학교 표에서 찾는다(2026-10-28 명수쌤 «해당 학교를 입력하면 출판사 맞게»)
  const stu = allStudents.find((s) => s.id === studentId)
  const engBook = stu?.engBook ?? schoolBookFor('영어', stu?.school, stu?.grade)
  const engCourse = (CURRICULA.find((c) => c.id === course)?.subject) === '영어'
  // 📗 영어 교과서별 승강제(2026-09-29): 학생 교과서가 정해져 있으면 공통 과정(eng-m1 …) 대신 그 교과서 과정으로 연다
  useEffect(() => {
    if (!engBook || typeId || params.get('course') || unitParam) return
    const b = ENGBOOK_COURSES.find((x) => x.base === course && x.book === engBook)
    if (b) setCourse(b.id)
  }, [engBook, course])   // eslint-disable-line react-hooks/exhaustive-deps
  // 📘 국어 교과서별 과정(2026-09-30): 학생 국어 교과서가 정해져 있으면 공통 국어(kor-m1 …) 대신 그 교과서의 이번 학기 과정으로 연다
  const korBook = stu?.korBook ?? schoolBookFor('국어', stu?.school, stu?.grade)
  useEffect(() => {
    if (!korBook || typeId || params.get('course') || unitParam || !/^kor-[mh]\d$/.test(course)) return
    const k = korCourseFor(course, korBook, currentSem())
    if (k) setCourse(k)
  }, [korBook, course])   // eslint-disable-line react-hooks/exhaustive-deps
  // 🔴 문제 묶음은 **내용이 같으면 같은 배열을 그대로** 쓴다. 다른 과정 문제가 새로 실리거나 자료를 다시 받아
  //    problems 배열이 새로 만들어질 때마다 pool 도 새 배열이 되었고, 러너가 그걸 «층이 바뀌었다»로 받아
  //    **풀던 문제를 새 문제로 바꾸고 입력하던 답을 지웠다**(2026-10-01 「승강제 풀다 처음으로」).
  const poolRef = useRef<{ key: string; arr: Problem[] }>({ key: '', arr: [] })
  const pool = useMemo(() => {
    // 🔴 10/28 지후 학생 «이 유형은 아직 풀 문제가 없습니다» — 영어 교과서 거르기를 과목 가리지 않고 해서 국어 문항(book «비상(박영민)»)이
    //    영어 교과서(NE능률)와 달라 전부 걸러졌다. 영어 과정에서만 거른다.
    const next = typeId ? filterByEngBook(problems.filter((p) => p.typeId === typeId), engCourse ? engBook : undefined) : []
    const key = `${typeId}|${next.map((p) => p.id).join(',')}`
    if (key !== poolRef.current.key) poolRef.current = { key, arr: next }
    return poolRef.current.arr
  }, [problems, typeId, engBook, engCourse])
  // 기준 문항 = 학생이 방금 틀린 그 문제. 없으면 그 유형의 **표준**(중간 난이도).
  // 가장 쉬운 것을 기준으로 잡으면 기본과 표준이 똑같이 「하」가 되어 사다리가 뭉개진다(2026-09-05 실측).
  const base: Problem | null = useMemo(() => {
    if (!pool.length) return null
    const given = paramBase ? pool.find((p) => p.id === paramBase) : undefined
    return given
      ?? [...pool].sort((a, b) => Math.abs(a.diff - 3) - Math.abs(b.diff - 3))[0]
  }, [pool, paramBase])

  // 🔴 커리큘럼에 **이름이 없는 유형**도 문항만 있으면 사다리를 돌린다.
  //    예전엔 여기서 undefined 가 나와 아래 `typeId && base && row` 가 막혔고,
  //    학생이 [정복 시작]을 눌러도 화면이 그대로였다 (2026-09-12 수정).
  //    이름은 모르지만 사다리는 유형·문제풀만 있으면 돈다 — 0층 개념 빈칸도 없으면 안내 후 넘어간다.
  const row = rows.find((r) => r.id === typeId)
    ?? (typeId && pool.length ? { id: typeId, name: `유형 ${typeId}`, course, sub: '' } : undefined)
  const saved = typeId ? masteries[`${studentId}|${typeId}`] : undefined

  // 🪜 정복 대기 큐에서 누름 — 과정을 그 유형의 것으로 맞추고, 시작층(강등이면 한 층 아래)으로 연다 (2026-09-08)
  //    ⚠️ 여기서 바로 저장하지 않는다. 풀 문제가 없는 유형(📭)까지 「진행중」으로 저장돼 줄 맨 위로 올라가,
  //       정복하고 닫을 때마다 그 📭 로 되돌아왔다 (2026-09-19 리뷰 F3). 러너가 뜰 때 onChange 가 저장한다.
  const [startOverride, setStartOverride] = useState<Record<string, MasteryState>>({})
  const pickFromQueue = (r: WrongTypeRow) => {
    const c = typeNameOf(r.typeId)?.course ?? courseOfType(r.typeId)
    if (c) setCourse(c)
    setStartOverride((m) => ({ ...m, [r.typeId]: stateToStart(r, studentId) }))
    setTypeId(r.typeId)
  }

  // 🔁 «이어서» / «처음부터 다시» (2026-11-27 윤자혜 선생님) — 처음부터는 개념(0층)·연속 정답 0 으로 새로 시작.
  //    지난 풀이 기록(log)은 보고서에 남기고, 이미 낸 문항 목록만 비워 같은 문제도 다시 나오게 한다.
  const restartType = (id: string) => {
    const prev = masteries[`${studentId}|${id}`]
    // 🔴 2026-11-29 윤자혜 선생님 «이어서를 눌러도 영상부터» — 예전엔 «강의 본 표시»까지 지워 17분 강의를 다시 끝까지 봐야 넘어갔다.
    //    본 표시는 남기고(건너뛰기 가능), 이번 한 번만 강의 화면부터 보여 준다(lecReplay).
    const fresh = { ...newMastery(studentId, id, 0), log: Array.isArray(prev?.log) ? prev!.log : [], ...(prev?.lecDone ? { lecDone: true } : {}), lecReplay: true }
    setStartOverride((m) => ({ ...m, [id]: fresh }))
    writeSticky(`${studentId}:lec-at:${id}`, 0)   // 처음부터는 강의도 0:00부터
    setTypeId(id)
  }
  const continueType = (id: string) => {
    setStartOverride((m) => { if (!m[id]) return m; const n = { ...m }; delete n[id]; return n })
    setTypeId(id)
  }
  const pickBtns = (id: string, st: MasteryState | undefined, disabled = false) => (st && Array.isArray(st.log) && st.log.length > 0) ? (
    <span className="flex shrink-0 items-center gap-1.5">
      <button type="button" disabled={disabled} onClick={() => continueType(id)}
        className="rounded-lg bg-pine px-2.5 py-1 text-xs font-black text-paper hover:opacity-90 disabled:opacity-40">▶ 이어서</button>
      <button type="button" disabled={disabled} onClick={() => restartType(id)}
        className="rounded-lg border border-pine bg-white px-2.5 py-1 text-xs font-black text-pine-dark hover:bg-pine-soft disabled:opacity-40">🔁 처음부터</button>
    </span>
  ) : null

  // 📕 범위 모드 — 범위가 아닐 때는 계산하지 않는다(아래 전체 큐가 따로 계산한다, 리뷰 F6)
  const scopedRows = useWrongTypes(studentId, 30, scoped ? scopeIds : undefined, { pageRange, skip: !scoped })
  const scopeLoadedNow = scoped && scopeLoaded(scopeIds, gradings.filter((g) => g.studentId === studentId), wbItems)
  // 정답표를 못 불러왔거나 다른 학생 채점이면 영원히 준비가 안 된다 — 8초 뒤엔 있는 것으로 진행 (리뷰 F4)
  const [scopeTimedOut, setScopeTimedOut] = useState(false)
  useEffect(() => {
    if (!scoped || scopeLoadedNow) return
    const t = setTimeout(() => setScopeTimedOut(true), 8000)
    return () => clearTimeout(t)
  }, [scoped, scopeLoadedNow])
  const scopeReady = scopeLoadedNow || scopeTimedOut
  // 풀 문제가 없는 유형(📭)은 이번 범위에서 건너뛴다 — 🎉 판정·자동 다음에서 뺀다 (리뷰 F3)
  const [skipped, setSkipped] = useState<Set<string>>(() => new Set())
  const liveRows = useMemo(() => scopedRows.filter((r) => !skipped.has(r.typeId)), [scopedRows, skipped])
  const autoStarted = useRef(false)
  useEffect(() => {
    if (!scoped || autoStarted.current || typeId || !scopeReady || !liveRows.length) return
    autoStarted.current = true
    pickFromQueue(liveRows[0])
  }, [scoped, scopeReady, liveRows, typeId])   // eslint-disable-line react-hooks/exhaustive-deps
  // 사다리의 마지막 상태 — 닫힐 때 「정복하고 닫았나」를 알아야 다음 유형으로 넘길지 정한다
  const lastState = useRef<MasteryState | null>(null)
  // 🆘 틀린 문제 → 선생님앱 — 유형별로 마지막으로 본 기록 길이. 처음 열 때는 기준만 잡고 보내지 않는다.
  const seenLog = useRef(new Map<string, number>())
  const nextScoped = (after: string | null) => liveRows.find((r) => r.typeId !== after) ?? null
  // 📭 확인 — 색인·풀이 다 실린 뒤에도 문항이 0이면 이 범위에서 빼고 다음 유형으로
  const [idxLoaded, setIdxLoaded] = useState(() => typeCourse !== null)
  useEffect(() => { loadTypeCourse().then(() => setIdxLoaded(true)) }, [])
  useEffect(() => {
    if (!scoped || !typeId || !idxLoaded || pool.length || !poolLoaded.has(course)) return
    if ((courseOfType(typeId) ?? course) !== course) return          // 아직 그 유형의 과정으로 안 옮겼다 — 기다린다
    setSkipped((s) => (s.has(typeId) ? s : new Set(s).add(typeId)))
    const nx = liveRows.find((r) => r.typeId !== typeId)
    if (nx) pickFromQueue(nx); else setTypeId(null)
  }, [scoped, typeId, idxLoaded, pool.length, poolLoaded, course])   // eslint-disable-line react-hooks/exhaustive-deps
  const leaveScope = () => {
    const sp = new URLSearchParams(params); sp.delete('grading'); sp.delete('p')
    const qs = sp.toString()
    nav(`${location.hash.replace(/^#/, '').split('?')[0]}${qs ? `?${qs}` : ''}`, { replace: true })
  }

  // 🔗 오늘 단원 모드 — 그 단원 유형(문항 있는 것만)과 정복 수. 바뀔 때마다 관리앱에 알린다.
  const counts = useMemo(() => countByType(problems), [problems])
  // 🔤 영어 과정이고 3유형(빈칸 추론·문장 삽입·함축 의미) 유형이 있을 때만 — 유형별 문제은행 문항 수
  const eng3Counts = useMemo(() => {
    if (!engCourse) return null
    const n: Record<Eng3, number> = { '빈칸 추론': 0, '문장 삽입': 0, '함축 의미': 0 }
    let any = false
    for (const r of rows) { const k = eng3OfName(r.name); if (k) { any = true; n[k] += counts.get(r.id) ?? 0 } }
    return any ? n : null
  }, [engCourse, rows, counts])
  const eng3On = eng3Counts ? eng3 : null
  const shown3 = eng3On ? shown.filter((r) => eng3OfName(r.name) === eng3On) : shown
  const unitReady = !!unit && poolLoaded.has(unit.course.id)
  // 🎯 시험범위(단원) 유형 순서 — 이 학생이 많이 틀린 유형부터 (2026-12-06 명수쌤 «시험범위 랜덤을 많이 틀리는 유형부터 시작하게»)
  //    «많이 틀림» = 채점 기록(교재·학습지, 기간 제한 없음)의 오답 수 + 승강제 기록의 오답 수. 같으면(기록 없음 포함) 무작위 —
  //    학생·날짜로 섞어서 하루 안에서는 순서가 흔들리지 않는다. 끝낸 유형은 nextUnitType 이 건너뛴다(종전 그대로).
  const unitWrongRows = useWrongTypes(studentId, 3650, undefined, { skip: !unit })
  const unitTypes = useMemo(() => {
    if (!unit) return []
    const ids = unit.typeIds.filter((id) => (counts.get(id) ?? 0) > 0)
    const graded = new Map(unitWrongRows.map((r) => [r.typeId, r.wrong] as const))
    const wrongOf = (id: string) => {
      const st = masteries[`${studentId}|${id}`]
      const ladder = Array.isArray(st?.log) ? st.log.filter((l) => l && !l.correct).length : 0
      return (graded.get(id) ?? 0) + ladder
    }
    const seed = `${studentId}|${new Date().toISOString().slice(0, 10)}|`
    const rnd = (id: string) => { let h = 2166136261; for (const ch of seed + id) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0; return h }
    const w = new Map(ids.map((id) => [id, wrongOf(id)] as const))
    return [...ids].sort((x, y) => (w.get(y)! - w.get(x)!) || (rnd(x) - rnd(y)))
  }, [unit, counts, unitWrongRows, masteries, studentId])
  const unitDone = unitTypes.filter((id) => masteries[`${studentId}|${id}`]?.mastered).length
  const nextUnitType = (after: string | null) =>
    unitTypes.find((id) => id !== after && !masteries[`${studentId}|${id}`]?.mastered) ?? null
  useEffect(() => {
    if (!unit || !unitReady) return
    tellHost({ step: 'drill', unit: unit.id, done: unitDone, total: unitTypes.length, complete: unitTypes.length > 0 && unitDone >= unitTypes.length })
  }, [unit, unitReady, unitDone, unitTypes.length])
  const unitAuto = useRef(false)
  useEffect(() => {
    if (!unit || !unitReady || unitAuto.current || typeId) return
    unitAuto.current = true
    const nx = nextUnitType(null)
    if (nx) setTypeId(nx)
  }, [unit, unitReady, typeId])   // eslint-disable-line react-hooks/exhaustive-deps

  // 🔴 승강제 진행은 이 기기에도 **즉시** 따로 적어 둔다. 기기 전체 백업은 몇 초 묶어서 쓰므로,
  //    답한 직후 태블릿이 멈춰 꺼지면 한 단계 전 상태로 다시 열릴 수 있다. 다시 열 때는 둘 중 마지막으로
  //    푼 기록이 더 늦은 쪽을 쓴다(다른 기기에서 더 풀었으면 그쪽).
  // 📊 선생님앱 실시간 풀이 현황 — 유형을 연 순간 «지금 이 유형»을 알린다(학생 본인 기기만, 선생님이 열어 본 것은 아님)
  const isSelf = studentIdProp !== 'me' && !params.get('student')
  const meStu = allStudents.find((x) => x.id === studentId)
  const progStu = { id: studentId, name: meStu?.name, mgmtId: meStu?.mgmtId }
  const progNow = (st: MasteryState | null | undefined, typeName: string, extraDone = 0) => ({
    kind: '승강제' as const, title: typeName, course, unitName: unit?.name,
    subject: CURRICULA.find((c) => c.id === course)?.subject ?? '수학',
    floor: st?.floor, unitDone: unit ? unitDone + extraDone : undefined, unitTotal: unit ? unitTypes.length : undefined,
    needsTeacher: !!st?.needsTeacher, mastered: !!st?.mastered,
  })
  const openedRow = typeId && base && row ? `${typeId}|${row.name}` : ''
  useEffect(() => {
    if (!isSelf || !openedRow || !row) return
    void noteMastery(progStu, progNow(saved, row.name))
  }, [openedRow])   // eslint-disable-line react-hooks/exhaustive-deps

  const localKey = stickyKey && typeId ? `${stickyKey}-st:${typeId}` : null
  const lastAt = (s?: MasteryState) => (Array.isArray(s?.log) ? s!.log[s!.log.length - 1]?.at : '') ?? ''
  const localRaw = localKey ? readSticky<MasteryState>(localKey) : undefined
  const localSt = localRaw && Array.isArray(localRaw.servedIds) && Array.isArray(localRaw.log) ? localRaw : undefined
  const resumeSt = localSt && (!saved || lastAt(localSt) >= lastAt(saved)) ? localSt : saved

  // 👩‍🏫 선생님 화면 — 어느 학생 기록으로 볼지·종이 답을 넣을지 고른다(2026-11-27 윤자혜 선생님 «종이 답 입력·채점»)
  const teacherPick = studentIdProp === 'me' ? (
    <label className="no-print mt-2 flex flex-wrap items-center gap-2 text-sm">
      <span className="font-bold text-ink">학생</span>
      <select value={params.get('student') ?? ''} className="rounded-lg border border-line px-2 py-1.5"
        onChange={(e) => { const n = new URLSearchParams(params); if (e.target.value) n.set('student', e.target.value); else n.delete('student'); setParams(n, { replace: true }) }}>
        <option value="">— 학생 고르기 —</option>
        {allStudents.filter((x) => x.active).sort((a, b) => (a.school ?? '').localeCompare(b.school ?? '', 'ko') || (a.grade ?? '').localeCompare(b.grade ?? '', 'ko') || a.name.localeCompare(b.name, 'ko'))
          .map((x) => <option key={x.id} value={x.id}>{x.name}{x.grade ? ` · ${x.grade}` : ''}{x.school ? ` · ${x.school}` : ''}</option>)}
      </select>
      {!params.get('student') && <span className="text-xs text-ink2">학생을 고르면 그 학생 승강제 기록이 열리고, 종이로 푼 답도 그 학생 이름으로 채점됩니다.</span>}
    </label>
  ) : null
  // 🪜 시작 단계 기본값 — 상위권 학생은 개념 강의 없이 표준·심화부터(2026-11-28 명수쌤 «상위권 학생들을 위해 선생님이 셋팅»).
  //    처음 여는 유형에만 쓴다. 이미 풀던 유형은 그 자리에서 이어서 한다.
  const pickedStu = params.get('student') ? allStudents.find((x) => x.id === params.get('student')) : undefined
  const startPick = studentIdProp === 'me' && pickedStu ? (
    <div className="no-print mt-2 flex flex-wrap items-center gap-1.5 text-sm">
      <span className="font-bold text-ink">시작 단계</span>
      {([[undefined, '학생이 고름'], [0, '개념'], [1, '기본'], [2, '표준'], [3, '심화'], [4, '최상']] as [number | undefined, string][]).map(([v, label]) => (
        <button key={label} type="button" onClick={() => updateStudent(pickedStu.id, { masteryStart: v })}
          className={`rounded-lg border px-2.5 py-1 text-xs font-bold ${pickedStu.masteryStart === v ? 'border-pine bg-pine text-paper' : 'border-line bg-white text-ink2 hover:bg-paper2'}`}>
          {label}
        </button>
      ))}
      <span className="text-[11px] text-ink2">처음 여는 유형은 이 단계부터 바로 시작합니다(그 유형에 그 단계가 없으면 가장 높은 단계부터). 틀려도 이 단계 밑으로는 내려가지 않고, 강의를 듣고 이 단계로 돌아옵니다.</span>
    </div>
  ) : null
  // 🏁 마무리 단계 — 이 단계에서 2문제 연속 맞히면 그 유형은 끝내고 다음 유형으로(2026-12-06 명수쌤 «학생별로 시작단계랑 마무리단계를 지정»)
  const endPick = studentIdProp === 'me' && pickedStu ? (
    <div className="no-print mt-1.5 flex flex-wrap items-center gap-1.5 text-sm">
      <span className="font-bold text-ink">마무리 단계</span>
      {([[undefined, '끝까지'], [1, '기본'], [2, '표준'], [3, '심화'], [4, '최상']] as [number | undefined, string][]).map(([v, label]) => (
        <button key={label} type="button" onClick={() => updateStudent(pickedStu.id, { masteryEnd: v })}
          className={`rounded-lg border px-2.5 py-1 text-xs font-bold ${pickedStu.masteryEnd === v ? 'border-pine bg-pine text-paper' : 'border-line bg-white text-ink2 hover:bg-paper2'}`}>
          {label}
        </button>
      ))}
      <span className="text-[11px] text-ink2">이 단계에서 두 문제 연속 맞히면 그 유형은 끝내고 다음 유형으로 넘어갑니다.</span>
    </div>
  ) : null

  if (typeId && base && row) {
    if (mode === '인쇄') {
      const paperOn = studentId !== 'me'
      return <div className="mx-auto max-w-[820px]">{teacherPick && <div className="px-6 pt-4">{teacherPick}</div>}<MasteryPrint typeId={typeId} typeName={row.name} base={base} pool={pool} initialKind={printKind} endFloor={allStudents.find((x) => x.id === studentId)?.masteryEnd}
        onClose={() => setMode(printFrom)}
        current={paperOn ? (startOverride[typeId] ?? resumeSt ?? newMastery(studentId, typeId, 0)) : undefined} gradeFirst={gradeFirst}
        onPaperApply={(st, wrong) => {
          // ✏️ 종이 답 채점 결과 — 화면 풀이와 똑같이 저장·오답 알림·실시간 현황에 남긴다(2026-11-27 윤자혜 선생님)
          const me = allStudents.find((x) => x.id === studentId)
          for (const it of wrong) {
            const p = it.p
            void pushWrong({ id: studentId, name: me?.name, mgmtId: me?.mgmtId }, {
              at: new Date().toISOString(), course, typeId, typeName: row.name, floor: it.floor, problemId: p.id,
              imageUrl: p.imageUrl, body: p.body ? String(p.body).slice(0, 800) : undefined,
              choices: Array.isArray(p.choices) ? (p.choices as unknown[]).map(String).slice(0, 5) : undefined,
              answer: p.answer ? String(p.answer).slice(0, 200) : undefined, solution: p.solution ? String(p.solution).slice(0, 1500) : undefined, needsTeacher: !!st.needsTeacher,
            })
          }
          if (isSelf) void noteMastery(progStu, progNow(st, row.name))
          lastState.current = st; saveMastery(studentId, typeId, st)
          if (localKey) writeSticky(localKey, st)
          seenLog.current.set(typeId, st.log.length)
          if (startOverride[typeId]) setStartOverride((m) => { const n = { ...m }; delete n[typeId]; return n })
        }} /></div>
    }
    if (mode === '백지') {
      return <BlankTest key={typeId} typeId={typeId} typeName={row.name} studentId={studentId}
        onClose={() => setMode('풀기')}
        onPrint={() => { setPrintKind('백지'); setPrintFrom('백지'); setGradeFirst(false); setMode('인쇄') }} />
    }
    return (
      <MasteryRunner
        key={typeId}
        typeId={typeId} typeName={row.name} base={base} pool={pool} studentId={studentId} course={course}
        startFloor={allStudents.find((x) => x.id === studentId)?.masteryStart}
        endFloor={allStudents.find((x) => x.id === studentId)?.masteryEnd}
        onPrint={() => { setPrintKind('문제지'); setPrintFrom('풀기'); setGradeFirst(false); setMode('인쇄') }}
        onGrade={studentIdProp === 'me' ? () => { setPrintKind('문제지'); setPrintFrom('풀기'); setGradeFirst(true); setMode('인쇄'); window.scrollTo(0, 0) } : undefined}
        onBlank={() => setMode('백지')}
        initial={startOverride[typeId] ?? resumeSt ?? newMastery(studentId, typeId, 0)}
        onChange={(st: MasteryState) => {
          const logs = Array.isArray(st.log) ? st.log : []
          const prev = seenLog.current.get(typeId)
          seenLog.current.set(typeId, logs.length)
          const last = logs[logs.length - 1]
          if (prev !== undefined && logs.length > prev && last && !last.correct) {
            const p = pool.find((x) => x.id === last.problemId)
            const me = allStudents.find((x) => x.id === studentId)
            void pushWrong({ id: studentId, name: me?.name, mgmtId: me?.mgmtId }, {
              at: last.at, course, typeId, typeName: row.name, floor: last.floor, problemId: last.problemId,
              imageUrl: p?.imageUrl, body: p?.body ? String(p.body).slice(0, 800) : undefined,
              choices: Array.isArray(p?.choices) ? (p!.choices as unknown[]).map(String).slice(0, 5) : undefined,
              answer: p?.answer ? String(p.answer).slice(0, 200) : undefined, solution: p?.solution ? String(p.solution).slice(0, 1500) : undefined, needsTeacher: !!st.needsTeacher,
            })
          }
          if (isSelf && prev !== undefined && logs.length > prev && last) {
            const justMastered = st.mastered && !(lastState.current ?? saved)?.mastered
            void noteMastery(progStu, progNow(st, row.name, justMastered ? 1 : 0),
              { at: last.at, correct: last.correct, floor: last.floor, justMastered })
          }
          lastState.current = st; saveMastery(studentId, typeId, st)
          if (localKey) writeSticky(localKey, st)
          if (startOverride[typeId]) setStartOverride((m) => { const n = { ...m }; delete n[typeId]; return n })
        }}
        skipLabel={unit && nextUnitType(typeId) ? '다음 유형으로 →' : scoped && nextScoped(typeId) ? '다음 오답 유형으로 →' : '목록으로'}
        onSkip={() => {
          if (unit) { lastState.current = null; setTypeId(nextUnitType(typeId)); return }
          // 낼 문항이 0인 유형 — 이번 범위에서 빼고(정복 아님) 다음 오답 유형으로, 없으면 목록으로 (명수쌤 2026-10-02)
          lastState.current = null
          setSkipped((s) => (s.has(typeId) ? s : new Set(s).add(typeId)))
          const nx = scoped ? nextScoped(typeId) : null
          if (nx) pickFromQueue(nx); else setTypeId(null)
        }}
        onClose={() => {
          const mastered = !!lastState.current?.mastered
          lastState.current = null
          // 📕 채점 단위 정복 중이면 — 정복하고 닫은 경우 다음 오답 유형을 바로 연다
          if (scoped && mastered) { const nx = nextScoped(typeId); if (nx) { pickFromQueue(nx); return } }
          // 🔗 오늘 단원 — 정복하고 닫았으면 그 단원의 다음 유형을 바로
          if (unit && mastered) { const nx = nextUnitType(typeId); if (nx) { setTypeId(nx); return } }
          setTypeId(null)
        }}
      />
    )
  }

  // 유형을 골랐는데 그 유형에 문항이 하나도 없다 — 조용히 목록으로 돌아가면
  // 학생은 "버튼이 고장났다"고 느낀다. 이유를 말하고 돌아갈 길을 준다 (2026-09-12).
  // ⚠️ 풀은 비동기로 실린다 — `poolLoaded` 를 안 보면 **로딩 중에 이 안내가 잘못 뜬다.**
  if (typeId && !pool.length && !poolLoaded.has(course)) {
    return <div className="mx-auto max-w-3xl py-16 text-center text-sm text-ink2">문제를 불러오는 중…</div>
  }
  if (typeId && !pool.length) {
    return (
      <div className="mx-auto max-w-3xl">
        <div className="mt-6 rounded-2xl border border-line bg-white p-6 text-center">
          <div className="text-3xl">📭</div>
          <p className="mt-3 font-black text-ink">이 유형은 아직 풀 문제가 없습니다</p>
          <p className="mt-1 text-sm text-ink2">
            교재에서는 틀린 유형이지만 연습할 문항이 아직 들어오지 않았어요. 선생님께 알려 주세요.
            <span className="ml-1 text-xs">(유형 {typeId})</span>
          </p>
          <div className="mt-4 flex justify-center gap-2">
            <button type="button" onClick={() => setTypeId(null)}
              className="rounded-lg border border-line px-4 py-2 text-sm hover:bg-paper2">
              목록으로
            </button>
            {scoped && nextScoped(typeId) && (
              <button type="button" onClick={() => pickFromQueue(nextScoped(typeId)!)}
                className="rounded-lg bg-pine px-4 py-2 text-sm font-bold text-paper">
                다음 오답 유형 →
              </button>
            )}
          </div>
        </div>
      </div>
    )
  }

  if (unit) {
    const all = unitTypes.length
    const pct = all ? Math.round((unitDone / all) * 100) : 0
    const nameOf = (id: string) => rows.find((r) => r.id === id)?.name ?? `유형 ${id}`
    const leaveUnit = () => nav('/student/mastery', { replace: true })
    return (
      <div className="mx-auto max-w-3xl">
        <p className="text-xs font-bold text-pine-dark">🪜 오늘 단원 승강제 · {unit.course.label}</p>
        <h1 className="mt-1 text-lg font-black text-ink">{unit.name}</h1>
        <p className="text-xs text-ink2">{unit.path}</p>
        <TodayQuota masteries={masteries} studentId={studentId} cap={studentAppConfig.masteryDailyCap} />
        <p className="mt-2 text-sm text-ink2">
          유형마다 개념 강의·이론노트 → 개념 빈칸 → 기본 → 표준 → 심화 → 최상. 틀리면 개념 강의부터 다시, 두 문제 연속 맞히면 올라가요.
        </p>
        {!unitReady ? (
          <div className="mt-4 rounded-2xl border border-line bg-white p-6 text-center text-sm text-ink2">문제를 불러오는 중…</div>
        ) : !all ? (
          <div className="mt-4 rounded-2xl border border-line bg-white p-6 text-center">
            <div className="text-3xl">📭</div>
            <p className="mt-2 font-black text-ink">이 단원은 아직 풀 문제가 없어요</p>
            <p className="mt-1 text-sm text-ink2">선생님께 알려 주세요.</p>
          </div>
        ) : (
          <>
            <div className={`mt-4 rounded-2xl border p-4 ${unitDone >= all ? 'border-pine bg-pine-soft/60' : 'border-line bg-white'}`}>
              <div className="flex items-baseline justify-between">
                <b className="text-sm">{unitDone >= all ? '🎉 이 단원 유형을 모두 정복했어요' : `정복 ${unitDone} / ${all}유형`}</b>
                <span className="text-xs text-ink2">{pct}%</span>
              </div>
              <div className="mt-2 h-2 rounded-full bg-line">
                <div className="h-2 rounded-full bg-pine transition-all" style={{ width: `${pct}%` }} />
              </div>
              {unitDone < all && nextUnitType(null) && (
                <button type="button" onClick={() => setTypeId(nextUnitType(null))}
                  className="mt-3 w-full rounded-xl bg-pine py-2.5 text-sm font-black text-paper">
                  ▶ 이어서 풀기 — {nameOf(nextUnitType(null)!)}
                </button>
              )}
            </div>
            <div className="mt-3 divide-y divide-line rounded-xl border border-line bg-paper">
              {unitTypes.map((id) => {
                const st = masteries[`${studentId}|${id}`]
                return (
                  <div key={id} className="flex w-full items-center gap-2 px-4 py-2 text-sm hover:bg-pine-soft">
                    <button type="button" onClick={() => continueType(id)}
                      className="flex min-w-0 flex-1 items-center justify-between gap-2 py-0.5 text-left">
                      <span className="text-ink">{nameOf(id)}</span>
                      <span className="flex shrink-0 items-center gap-2 text-xs text-ink2">
                        {st?.mastered && <span className="rounded bg-pine-soft px-1.5 py-0.5 font-bold text-pine-dark">마스터</span>}
                        {st && !st.mastered && <span className="rounded bg-sky-100 px-1.5 py-0.5 font-bold text-sky-800">진행 중</span>}
                        <span title={`문제은행 ${counts.get(id) ?? 0}문항`}>{풀양(st)}</span>
                      </span>
                    </button>
                    {pickBtns(id, st)}
                  </div>
                )
              })}
            </div>
          </>
        )}
        <button type="button" onClick={leaveUnit}
          className="mt-3 text-xs font-bold text-ink2 underline-offset-2 hover:underline">
          ← 전체 유형 목록 보기
        </button>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="text-lg font-bold text-ink">🪜 승강제 <span className="text-sm font-semibold text-ink2">(유형 마스터)</span>{viewingName ? <span className="ml-2 rounded-full bg-pine-soft px-2.5 py-0.5 text-sm font-black text-pine-dark">{viewingName} 학생 보기</span> : null}</h1>
      {teacherPick}
      {startPick}
      {endPick}
      <TodayQuota masteries={masteries} studentId={studentId} cap={studentAppConfig.masteryDailyCap} />
      {/* 📗 걸러지고 있다는 걸 알려 준다 — 안 그러면 "왜 문제가 몇 개 없지?" 가 된다 */}
      {engBook && engCourse && (
        <p className="mt-1 text-xs font-bold text-pine-dark">
          📗 영어 교과서 <span className="rounded bg-pine-soft px-1.5 py-0.5">{engBook}</span> 문항만 나갑니다
          <span className="ml-1 font-normal text-ink2">(학생 정보에서 바꿀 수 있어요)</span>
        </p>
      )}
      {korBook && (
        <p className="mt-1 text-xs font-bold text-rose-700">
          📘 국어 교과서 <span className="rounded bg-rose-100 px-1.5 py-0.5">{korBook}</span> 과정이 있으면 그 교과서 단원·작품으로 나갑니다
        </p>
      )}
      <p className="mt-1 text-sm text-ink2">
        유형 하나를 개념 강의부터 최상 난이도까지 올려 붙인다.
        같은 단계에서 두 문제 연속 맞히면 올라가고, 심화·최상에서 틀리면 한 단계 내려가며, 표준·기본에서 틀리면 유형 강의를 듣고 다시 올라간다.
      </p>

      {/* 📕 채점 단위 정복 — 이번 채점의 오답 유형만. 전체 목록은 숨긴다(「오답 문제 유형만」이 요구사항) */}
      {scoped ? (
        <div className="mt-4 grid gap-3">
          {!scopeReady ? (
            <div className="rounded-2xl border border-line bg-white p-6 text-center text-sm text-ink2">채점한 문제의 유형을 찾는 중…</div>
          ) : liveRows.length ? (
            <MasteryQueue studentId={studentId} gradingIds={scopeIds} rows={liveRows} onPick={pickFromQueue} onRestart={(r) => restartType(r.typeId)} />
          ) : !scopeLoadedNow && !scopedRows.length ? (
            <div className="rounded-2xl border border-line bg-white p-6 text-center">
              <div className="text-3xl">🔎</div>
              <p className="mt-2 font-black text-ink">채점한 문제의 유형을 찾지 못했어요</p>
              <p className="mt-1 text-sm text-ink2">교재 정답표를 불러오지 못했거나, 다른 학생의 채점일 수 있어요. 선생님께 알려 주세요.</p>
            </div>
          ) : scopedRows.length ? (
            <div className="rounded-2xl border border-line bg-white p-6 text-center">
              <div className="text-3xl">📭</div>
              <p className="mt-2 font-black text-ink">남은 {scopedRows.length}유형은 아직 연습할 문제가 없어요</p>
              <p className="mt-1 text-sm text-ink2">선생님께 알려 주세요. 나머지 오답 유형은 모두 정복했어요.</p>
            </div>
          ) : (
            <div className="rounded-2xl border-2 border-pine bg-pine-soft/60 p-6 text-center">
              <div className="text-3xl">🎉</div>
              <p className="mt-2 font-black text-ink">이번 채점에서 틀린 유형을 모두 정복했어요</p>
              <p className="mt-1 text-sm text-ink2">같은 유형을 나중에 또 틀리면 한 층 아래(심화)부터 다시 줄을 섭니다.</p>
            </div>
          )}
          <button type="button" onClick={leaveScope}
            className="justify-self-start text-xs font-bold text-ink2 underline-offset-2 hover:underline">
            ← 전체 유형 목록 보기
          </button>
        </div>
      ) : (
      <>
      {/* 🪜 교재·학습지 오답이 만든 줄 — 여기서 누르면 바로 사다리 (2026-09-08 명수쌤: 문제집 오답도 승강제 유형정복에) */}
      <div className="mt-4"><MasteryQueue studentId={studentId} onPick={pickFromQueue} onRestart={(r) => restartType(r.typeId)} /></div>
      {/* 📒 문항별 풀이 기록 — 틀린 문항만 모아 다시 풀기 (2026-12-01 유튜브 조사 반영). 승강제 단계는 안 바뀐다 */}
      <HoedokPanel studentId={studentId} title="📒 틀린 문제 목록 · 문항별 풀이 기록" />

      <div className="mt-4 flex flex-wrap gap-2">
        {/* 📚 과목 단추 — 드롭다운 대신 한 번에 누르게(2026-10-28 명수쌤 «과목별 선택 단추를 만들어서 좀 편리하게»). 숫자 = 그 과목 과정 수 */}
        <div className="flex w-full flex-wrap gap-1.5" role="group" aria-label="학교급">
          {LEVELS.filter((l) => l !== '초등' || courses.some((c) => levelOf(c.grade) === '초등')).map((l) => {
            const n = courses.filter((c) => levelOf(c.grade) === l).length
            return (
              <button key={l} type="button" onClick={() => pickLevel(l)} aria-pressed={level === l}
                className={`rounded-lg px-5 py-2 text-sm font-black ${level === l ? 'bg-ink text-paper' : 'border border-line bg-white text-ink2 hover:bg-paper2'}`}>
                {l}<span className="ml-1 text-xs font-normal opacity-70">{n}</span>
              </button>
            )
          })}
        </div>
        <div className="flex w-full flex-wrap gap-1.5" role="group" aria-label="과목">
          {SUBJECTS.map((s) => {
            const n = CURRICULA.filter((c) => (c.subject ?? '수학') === s && levelOf(c.grade) === level).length
            return (
              <button key={s} type="button" onClick={() => pickSubject(s as Subject)} aria-pressed={subject === s}
                className={`rounded-full px-4 py-1.5 text-sm font-bold ${subject === s ? 'bg-pine text-paper' : 'border border-line bg-white text-ink2 hover:bg-pine-soft'}`}>
                {s}{n ? <span className="ml-1 text-xs font-normal opacity-70">{n}</span> : null}
              </button>
            )
          })}
        </div>
        {pubOn && pubs.length > 1 && (
          <div className="flex w-full flex-wrap gap-1.5" role="group" aria-label="출판사">
            {[['전체', levelCourses.length] as [string, number], ...pubs].map(([p, n]) => (
              <button key={p} type="button" onClick={() => pickPub(p)} aria-pressed={pub === p}
                className={`rounded-md px-3 py-1 text-xs font-bold ${pub === p ? 'bg-pine-soft text-pine-dark ring-1 ring-pine' : 'border border-line bg-white text-ink2 hover:bg-paper2'}`}>
                {p}<span className="ml-1 font-normal opacity-70">{n}</span>
              </button>
            ))}
          </div>
        )}
        <select value={course} onChange={(e) => { setCourse(e.target.value); setTypeId(null) }}
          className="rounded-lg border border-line px-3 py-2 text-sm">
          {((pubOn ? pubCourses : levelCourses).length ? (pubOn ? pubCourses : levelCourses) : courses).map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="유형·소단원 검색"
          className="min-w-[10rem] flex-1 rounded-lg border border-line px-3 py-2 text-sm" />
        <label className="flex items-center gap-1.5 text-sm text-ink2">
          <input type="checkbox" checked={mode === '인쇄'}
            onChange={(e) => { setPrintKind('승강제'); setPrintFrom('풀기'); setGradeFirst(false); setMode(e.target.checked ? '인쇄' : '풀기') }} />
          종이로 (인쇄용)
        </label>
      </div>

      {!courses.length && (
        <p className="mt-4 rounded-xl border border-dashed border-line p-6 text-center text-sm text-ink2">
          {subject} 은(는) 아직 문제은행이 없습니다.
        </p>
      )}

      {/* 🔤 영어 3유형 따로 풀기 — 세 유형은 푸는 눈이 달라 섞지 않고 유형마다 따로 사다리를 탄다 (2026-12-01 유튜브 조사 반영) */}
      {eng3Counts && (
        <div className="mt-3 rounded-xl border border-pine/40 bg-pine-soft/30 p-3" data-eng3-bar>
          <div className="flex flex-wrap items-center gap-1.5">
            <b className="text-sm text-pine-dark">🔤 3유형 따로 풀기</b>
            {ENG3.map((k) => (
              <button key={k} type="button" aria-pressed={eng3On === k} onClick={() => setEng3(eng3On === k ? null : k)} data-eng3={k}
                className={`rounded-full px-3.5 py-1.5 text-sm font-bold ${eng3On === k ? 'bg-pine text-paper' : 'border border-line bg-white text-ink2 hover:bg-pine-soft'}`}>
                {k}<span className="ml-1 text-xs font-normal opacity-70">{eng3Counts[k]}문항</span>
              </button>
            ))}
            {eng3On && <button type="button" onClick={() => setEng3(null)} className="text-xs font-bold text-ink2 underline-offset-2 hover:underline">전체 유형 보기</button>}
          </div>
          <p className="mt-1.5 text-xs text-ink2">
            {eng3On === '빈칸 추론' ? '빈칸 추론만 모았어요. 풀기 전에 빈칸 앞에 부정어(cannot 등)가 있나부터 확인합니다.'
              : eng3On === '문장 삽입' ? '문장 삽입만 모았어요. 주어진 문장의 지시어·연결어가 가리키는 앞 문장부터 찾습니다.'
              : eng3On === '함축 의미' ? '함축 의미만 모았어요. 밑줄 친 말을 글의 주제에 맞춰 풀어 씁니다.'
              : '빈칸·문장 삽입·함축 의미는 섞어 풀지 않고 한 유형씩 따로 풉니다. 유형을 하나 고르세요.'}
          </p>
        </div>
      )}

      <div className="mt-3 divide-y divide-line rounded-xl border border-line bg-paper">
        {shown3.map((r) => {
          const n = countByType(problems).get(r.id) ?? 0
          const st = masteries[`${studentId}|${r.id}`]
          return (
            <div key={r.id} className={`flex w-full items-center gap-2 px-4 py-2 text-sm hover:bg-pine-soft ${n === 0 ? 'opacity-40' : ''}`}>
              <button type="button" disabled={n === 0} onClick={() => continueType(r.id)}
                className="flex min-w-0 flex-1 items-center justify-between gap-2 py-0.5 text-left">
                <span>
                  <span className="text-ink">{r.name}</span>
                  <span className="ml-2 text-xs text-ink2">{r.sub}</span>
                </span>
                <span className="flex shrink-0 items-center gap-2 text-xs text-ink2">
                  {st?.mastered && <span className="rounded bg-pine-soft px-1.5 py-0.5 font-bold text-pine-dark">마스터</span>}
                  {st && !st.mastered && <span className="rounded bg-sky-100 px-1.5 py-0.5 font-bold text-sky-800">진행 중</span>}
                  <span title={`문제은행 ${n}문항`}>{n === 0 ? '문제 없음' : 풀양(st)}</span>
                </span>
              </button>
              {pickBtns(r.id, st, n === 0)}
            </div>
          )
        })}
        {!shown3.length && !!courses.length &&
          <p className="px-4 py-6 text-center text-sm text-ink2">해당하는 유형이 없습니다.</p>}
      </div>
      </>
      )}
    </div>
  )
}

/**
 * 🪜 오늘 몫 띠 — 유형을 고르기 «전»에 「오늘 얼마 남았나」를 보여 준다 (2026-10-06 명수쌤 지시)
 *
 * 승강제는 하루 문제 수로 끊는다(= 한 세트). 목록에서 미리 알려 주지 않으면 학생은
 * 유형을 눌러 들어간 뒤에야 「오늘 몫 끝」을 보게 된다.
 */
function TodayQuota({ masteries, studentId, cap }: {
  masteries: Record<string, MasteryState>; studentId: string; cap?: number
}) {
  const s = useMemo(() => todaySet(masteries, studentId, cap), [masteries, studentId, cap])
  const pct = Math.min(100, Math.round((s.done / Math.max(1, s.cap)) * 100))
  return (
    <div className={`mt-3 rounded-xl border p-3 ${s.full ? 'border-pine bg-pine-soft/50' : 'border-line bg-white'}`}>
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <b className="text-sm">{s.full ? '🌙 오늘 몫을 다 풀었어요' : `${s.setNo}세트`}</b>
        <span className="text-xs text-ink2">오늘 {s.done}/{s.cap}문제</span>
        {s.full
          ? <span className="text-xs text-pine-dark">다음에 오면 이 자리에서 이어서 풀어요</span>
          : <span className="text-xs text-ink2">앞으로 {s.left}문제</span>}
      </div>
      <div className="mt-2 h-1.5 rounded-full bg-line">
        <div className={`h-1.5 rounded-full transition-all ${s.full ? 'bg-pine' : 'bg-amber'}`}
          style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}
