import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { carryResultAt } from './wrongTypes'
import { withBlockHistory } from './points'
import { todayKey } from './dates'
import { applyAssignmentCmds, type AssignmentCmd } from './assignmentCmds'
import type { ReactNode, SetStateAction } from 'react'
import type {
  AcademyProfile, Assignment, Branch, BugReport, Counsel, DailyConfig, DailyNote, DiffMatrix, Grading, LecturePlan, MyBook, MyList, PointEntry, PointSettlement, Problem, SavedReport, SheetTemplate, SolveFeedback, StudentOpinion, Student, Teacher, StudentAppConfig, UploadRec, Workbook, WBItem, Worksheet, SchoolExam,
} from '../types'
import { DEFAULT_DIFF_MATRIX, DEFAULT_SHEET_OPTIONS, DEFAULT_STUDENT_APP_CONFIG, isScheduledLater } from '../types'
import { SEED_PROBLEMS } from '../data/problems'
import type { MasteryState } from './mastery'
import { addRetryResult, retryKey, staleRetryKeys, type Retries, type RetryItem } from './masteryRetry'
import { loadWbMatch, deriveWBItems, courseOfGrade, type MatchData } from '../data/wbMatch'
import { loadPool, poolFailed } from '../data/pool'
import { coursesForWorksheet, defaultCurriculumForGrade, stripCountTag } from '../data/curriculum'
import { problemCoursesOf } from '../data/problemCourses'
import { useAuthEmail } from './auth'
import { isStudentEmail, matchStudentByEmail } from './role'
import { cloud, loadAll, loadChanged, loadStudentsOnly, noteId, type CloudData, type CloudPatch, type LoadFail, type RowChange } from './backend'
import { ALL, setBranch, useBranchScope } from './branch'
import { applyRowPatch, type RowPatch } from './rowMerge'

const LS_KEY = 'gsg-hakseupji-v1'

// 'YYYY-MM-DD' → 요일 라벨 ('월'~'일') — 시간표 블록 조회용
const TT_DAY_LABELS = ['월', '화', '수', '목', '금', '토', '일']
function TT_DAY_OF(date: string): string {
  const d = new Date(date + 'T00:00:00')
  return TT_DAY_LABELS[(d.getDay() + 6) % 7]
}

interface Persisted {
  customProblems: Problem[]
  worksheets: Worksheet[]
  favorites: string[]        // 즐겨찾는 문제 id
  myLists: MyList[]
  diffMatrix: DiffMatrix
  workbooks: Workbook[]
  wbItems: WBItem[]
  students: Student[]
  gradings: Grading[]
  dailyNotes: DailyNote[]
  assignments: Assignment[]
  dailyConfigs: Record<string, DailyConfig>
  dailyBooks: Record<string, string>
  counsels: Counsel[]
  studentAppConfig: StudentAppConfig
  klassOrder: string[]
  academyProfile: AcademyProfile
  savedReports: SavedReport[]
  myBooks: MyBook[]
  uploads: UploadRec[]
  sheetTemplates: SheetTemplate[]
  lecturePlans: LecturePlan[]
  solveFeedbacks: SolveFeedback[]
  bugReports: BugReport[]
  teachers: Teacher[]
  branches: Branch[]
  lectureLog: Record<string, string>   // 강의 출제(a|…)·시청(w|…) 기록
  ttChecks: Record<string, true>
  reviewChecks: Record<string, true>
  /** ✅ 선생님 하루 루틴 체크 — 키 `강사키|날짜|항목id`, 호출 기록 `강사키|날짜|call|학생id` (lib/routine.ts) */
  routineChecks: Record<string, true>
  studentOpinions: Record<string, StudentOpinion>
  /** 🏫 학교 시험 일정 — 학생이 직접 입력(settings 'schoolExams', lib/exam.ts) */
  schoolExams: SchoolExam[]
  /** 🪜 유형 마스터 진행상태 — 키는 `학생id|유형id`. 기기를 바꿔도 이어서 올라간다 */
  masteries: Record<string, MasteryState>
  /** 🔁 지난 시간 틀린 문제 다시 풀기 — 키는 `학생id|날짜` (lib/masteryRetry.ts) */
  masteryRetries: Retries
  /** 🏫 학교별 교과서 — `학교명` → 과목 → 교과서(출판사·저자). 국어·영어는 학교마다 다르다 */
  schoolBooks: Record<string, Record<string, string>>
  pointEntries: PointEntry[]
  pointSettlements: PointSettlement[]
}

const EMPTY: Persisted = {
  customProblems: [], worksheets: [], favorites: [], myLists: [],
  diffMatrix: DEFAULT_DIFF_MATRIX,
  workbooks: [], wbItems: [], students: [], gradings: [], dailyNotes: [],
  assignments: [], dailyConfigs: {}, dailyBooks: {}, counsels: [],
  studentAppConfig: DEFAULT_STUDENT_APP_CONFIG,
  klassOrder: [],
  academyProfile: {},
  savedReports: [],
  myBooks: [],
  uploads: [],
  sheetTemplates: [],
  lecturePlans: [],
  solveFeedbacks: [],
  bugReports: [],
  teachers: [],
  branches: [],
  lectureLog: {},
  ttChecks: {},
  reviewChecks: {},
  routineChecks: {},
  studentOpinions: {},
  schoolExams: [],
  masteries: {},
  masteryRetries: {},
  schoolBooks: {},
  pointEntries: [],
  pointSettlements: [],
}

interface Store extends Persisted {
  problems: Problem[]
  synced: boolean
  /** 클라우드 읽기에 실패한 표 — 있으면 그 표는 **갱신하지 않은 것**이지 비어 있는 게 아니다. */
  loadFail: LoadFail | null
  poolLoaded: Set<string>
  ensureCourse: (courseId: string) => void   // 매쓰플랫 문제 풀 과정별 지연 로드
  addProblem: (p: Problem) => void
  updateProblem: (id: string, patch: Partial<Problem>) => void   // 나의 DB 문항 고치기(서술형 묶기 등)
  removeProblem: (id: string) => void
  saveWorksheet: (w: Worksheet) => void
  updateWorksheet: (id: string, patch: Partial<Worksheet>) => void
  trashWorksheet: (id: string) => void
  restoreWorksheet: (id: string) => void
  purgeWorksheet: (id: string) => void
  duplicateWorksheet: (id: string) => string | null
  toggleFavorite: (problemId: string) => void
  addList: (name: string) => string
  renameList: (id: string, name: string) => void
  removeList: (id: string) => void
  setWorksheetLists: (wsId: string, listIds: string[]) => void
  setDiffMatrix: (m: DiffMatrix) => void
  addWorkbook: (w: Omit<Workbook, 'id'>) => string
  removeWorkbook: (id: string) => void
  setWBItems: (workbookId: string, items: WBItem[]) => void
  addStudent: (s: Omit<Student, 'id' | 'active'>) => string
  setStudentActive: (id: string, active: boolean) => void
  updateStudent: (id: string, patch: Partial<Student>) => void
  importBulk: (students: Student[], gradings: Grading[]) => void   // 매쓰플랫 이관 (id 지정 upsert)
  // 🔴 반환값 = 클라우드까지 올라갔는가. 화면이 「저장됨」이라고 말하려면 이 값을 봐야 한다.
  //    (못 올라가도 outbox 가 계속 재시도하므로 데이터는 잃지 않는다 — lib/outbox.ts)
  saveGrading: (g: Omit<Grading, 'id'>) => Promise<boolean>
  upsertGrading: (g: Grading) => Promise<boolean>   // 같은 id면 교체 — 실시간 자동 저장용
  /** patch 를 주면 바꾼 칸만 서버 최신 행에 병합(정밀점검 T9) — 화면에도 그 칸만 얹는다 */
  saveDailyNote: (n: DailyNote, patch?: RowPatch) => void
  setLecturePlan: (p: LecturePlan) => void          // 진도표 저장/갱신 (학생×교재 1개)
  removeLecturePlan: (id: string) => void
  addStudentOpinion: (o: StudentOpinion) => void            // S13 학생 의견 — 서버로(바꾼 칸만 병합)
  markOpinionRead: (id: string, read: boolean) => void
  saveSolveFeedback: (f: SolveFeedback) => void      // 학생 풀이 AI 피드백 저장 (학생×학습지×문항 최신 1개)
  saveBugReport: (r: BugReport) => void              // 🛠 AI 점검 오류 보고 접수/갱신 (최근 200건 유지)
  // ── 지점(Branch) — 당진·내포처럼 나눠 운영하는 단위. 자세한 설계는 types.ts Branch 주석 ──
  allStudents: Student[]        // 🔴 지점 스코프 **미적용** 원본. 학생앱 본인매칭·계정 중복검사 전용
  branchScope: string           // 지금 보고 있는 지점 id ('all' = 전체)
  multiBranch: boolean          // 지점이 2개 이상 — false면 지점 UI가 화면에 없다
  setBranchScope: (v: string) => void
  addBranch: (b: Omit<Branch, 'id'>) => string
  updateBranch: (id: string, patch: Partial<Branch>) => void
  removeBranch: (id: string) => void
  setBranches: (next: Branch[]) => void                        // 순서 변경(배열 자체가 표시 순서)
  addTeacher: (t: Omit<Teacher, 'id' | 'active'>) => string   // 강사 등록
  updateTeacher: (id: string, patch: Partial<Teacher>) => void
  removeTeacher: (id: string) => void
  addAssignment: (worksheetId: string, studentIds: string[], kind?: Assignment['kind'], reveal?: Assignment['reveal'], exam?: Assignment['exam'], scheduledAt?: string) => void
  syncAssignments: (worksheetId: string, studentIds: string[], kind?: Assignment['kind'], reveal?: Assignment['reveal'], exam?: Assignment['exam'], scheduledAt?: string) => void
  removeAssignment: (worksheetId: string, studentId: string, kind?: Assignment['kind']) => void
  setDailyConfig: (studentId: string, cfg: DailyConfig) => void
  // 기본과제 학생별 수학 과정 지정 — 학년표와 진도가 다른 학생용(빈 문자열이면 학년 규칙)
  setDailyBook: (studentId: string, courseId: string) => void
  // 🗓 주간 상담 — 한 학생 한 주에 한 장(같은 id면 덮어쓴다)
  saveCounsel: (c: Counsel) => void
  // 시간표 블록 완료 체크 (학생앱) — 연결된 교재가 있으면 그날 진도표 세션 done도 같이 갱신
  /** 강의 출제·시청 기록 한 칸 쓰기(값이 null 이면 지움). 키 꼴은 lib/lectureLog.ts */
  setLectureLog: (entries: Record<string, string | null>) => void
  toggleTTCheck: (studentId: string, date: string, blockIdx: number, workbookId?: string) => void
  // 🏫 학교 복습 체크 (문제풀이·오답작성) — 키는 lib/schoolReview.ts reviewKey()
  toggleReviewCheck: (key: string) => void
  // ✅ 선생님 루틴 체크 켜기/끄기 (같은 값이면 저장 안 함 — 호출 때마다 부르는 곳이 있다)
  setRoutineCheck: (key: string, on: boolean) => void
  // 🏫 학교 시험 일정 — 같은 id면 교체(학생·선생님 모두 부른다)
  saveSchoolExam: (e: SchoolExam) => void
  removeSchoolExam: (id: string) => void
  saveMastery: (studentId: string, typeId: string, st: MasteryState) => void
  /** 🔁 지난 시간 틀린 문제 다시 풀기 — 결과 한 개를 그날 기록에 더한다(묵은 기록은 같이 지운다) */
  saveRetryResult: (studentId: string, day: string, fromDay: string, item: RetryItem) => void
  setSchoolBook: (school: string, subject: string, book: string) => void
  // 포인트 — 수동 가감(선생님)·학부모 용돈 등록, 월말 정산 저장
  addPointEntry: (e: Omit<PointEntry, 'id'>) => void
  removePointEntry: (id: string) => void
  savePointSettlement: (s: PointSettlement) => void
  setStudentAppConfig: (cfg: StudentAppConfig) => void   // 학생앱 공개 설정 (선생님용 UI는 2단계)
  setKlassOrder: (order: string[]) => void               // 반 표시 순서
  setAcademyProfile: (p: AcademyProfile) => void         // 마이페이지 내 정보
  addSavedReport: (r: Omit<SavedReport, 'id' | 'createdAt'>) => void   // 보고서 저장 목록
  removeSavedReport: (id: string) => void
  addMyBook: (b: Omit<MyBook, 'id' | 'createdAt'>) => string           // 내 교재
  removeMyBook: (id: string) => void
  addUpload: (u: Omit<UploadRec, 'id' | 'uploadedAt' | 'status'>) => string  // 파일 업로드 대기
  setUploadStatus: (id: string, status: UploadRec['status']) => void
  removeUpload: (id: string) => void
  addSheetTemplate: (t: Omit<SheetTemplate, 'id' | 'createdAt'>) => void     // STEP3 디자인 템플릿
  removeSheetTemplate: (id: string) => void
}

const Ctx = createContext<Store | null>(null)

// 교과서 wb-match 과정키 → 문제 풀 과정키(pool-*.json). 22개정 고등은 풀 명칭이 다름(대수=h-alg 등).
// 초등 e*·중등 m*는 풀 과정키 동일.
// 🔴 2026-08-15: 15개정 고등 4과정(h-hs1/h-s1/h-s2/h-calc15)은 여기 매핑이 없어서 **풀 없음 →
//    채점은 되는데 오답학습지가 안 만들어졌다.** 매쓰플랫 전 과정 수확으로 풀을 만들어 연결했다.
//    (그 전까지 「문제 없음 0개」의 가장 큰 원인이 이 네 과정이었다 — 부족 유형 1,404개)
const POOL_OF_WBCOURSE: Record<string, string> = {
  'h-dae': 'h-alg', 'h-mi1': 'h-calc1', 'h-prob': 'h-stat', 'h-mi2': 'h-calc2',
  'h-hs1': 'h-hs1', 'h-s1': 'h-s1', 'h-s2': 'h-s2', 'h-calc15': 'h-calc15',
}
function poolCourseOfWb(c?: string): string | undefined {
  if (!c) return undefined
  if (c.startsWith('m') || c.startsWith('e')) return c  // 중등·초등: 풀 과정키 동일
  if (c === 'h-cm1' || c === 'h-cm2' || c === 'h-geo') return c
  return POOL_OF_WBCOURSE[c]                             // 나머지 고등은 매핑, 없으면 undefined
}

function normWorksheet(w: Worksheet): Worksheet {
  const title = /^\[챌린지\]/.test(w.title ?? '') ? stripCountTag(w.title) : w.title   // 옛 챌린지 제목의 «(11문항)» 꼬리표 제거
  return { ...w, title, options: { ...DEFAULT_SHEET_OPTIONS, ...w.options }, listIds: w.listIds ?? [], conceptIds: w.conceptIds ?? [] }
}

/**
 * 🔴 2026-11-30 정밀점검 5번 — 선생님 기기 백업 13.5MB(그중 채점 12.1MB·13,544건).
 *    한 사이트 저장 한도(5~10MB)를 넘어 백업이 늘 실패하고, 실패해도 1분마다 다시 13MB 를 JSON 으로 만들었다.
 *    클라우드 모드에선 채점 원본이 Supabase(줄마다 upsert)이므로 **기기 백업에만** 최근 기록을 남긴다
 *    (60일 → 쿼터에 막히면 14일). 화면 상태(state)는 그대로이고, 클라우드를 다시 받으면 전부 돌아온다.
 *    ⚠️ 풀이 사진(dataURL)은 일부러 빼지 않는다 — 사진 빠진 사본을 읽은 기기에서 그 채점을 고치면
 *       upsert 가 클라우드 원본 사진을 지울 수 있다(기록 단위로 «덜어낸 사본» 표시가 생기기 전까지 보류).
 */
export const GRADING_KEEP_DAYS = 60
export const GRADING_KEEP_DAYS_TIGHT = 14
export function recentGradingsForDevice<T extends { date?: string }>(gradings: T[], days: number, now: number = Date.now()): T[] {
  const cut = new Date(now - days * 864e5).toISOString().slice(0, 10)
  return gradings.filter((g) => !g.date || String(g.date).slice(0, 10) >= cut)   // 날짜 없는 옛 기록은 남긴다(보수적으로)
}

function load(): Persisted {
  try {
    const raw = localStorage.getItem(LS_KEY)
    if (raw) {
      const p = JSON.parse(raw) as Partial<Persisted>
      return { ...EMPTY, ...p, worksheets: (p.worksheets ?? []).map(normWorksheet) }
    }
  } catch { /* 손상된 저장분은 무시 */ }
  return EMPTY
}

// CloudData → Persisted (정렬·정규화)
/**
 * 클라우드 응답 → 앱 상태.
 *
 * 🔴 `prev` 를 반드시 넘겨라 (2026-08-21, 김준우 채점내역 유실).
 *    읽기에 실패한 표(r.__failed)는 **덮어쓰지 않고 이전 값을 그대로 둔다.**
 *    예전에는 실패가 빈 배열로 내려와 그대로 덮어써서, 멀쩡히 저장된 채점이
 *    화면에서도 localStorage 에서도 사라졌다. 「또 없어졌다」의 구조적 원인이다.
 */
function fromCloud(r: CloudData & { __failed?: LoadFail }, prev?: Persisted): Persisted {
  const f = r.__failed ?? {}
  const keep = <K extends keyof Persisted>(k: K, next: Persisted[K], failed?: true): Persisted[K] =>
    (failed && prev ? prev[k] : next)
  return {
    customProblems: keep('customProblems', r.customProblems, f.customProblems),
    worksheets: keep('worksheets', r.worksheets.map(normWorksheet).sort((a, b) => b.createdAt.localeCompare(a.createdAt)), f.worksheets),
    favorites: keep('favorites', r.favorites, f.settings),
    myLists: keep('myLists', r.myLists, f.myLists),
    diffMatrix: keep('diffMatrix', r.diffMatrix ?? DEFAULT_DIFF_MATRIX, f.settings),
    workbooks: keep('workbooks', r.workbooks, f.workbooks),
    wbItems: keep('wbItems', r.wbItems, f.wbItems),
    students: keep('students', r.students, f.students),
    gradings: keep('gradings', r.gradings.sort((a, b) => b.date.localeCompare(a.date)), f.gradings),
    dailyNotes: keep('dailyNotes', r.dailyNotes, f.dailyNotes),
    assignments: keep('assignments', r.assignments ?? [], f.settings),
    dailyConfigs: keep('dailyConfigs', r.dailyConfigs ?? {}, f.settings),
    dailyBooks: keep('dailyBooks', r.dailyBooks ?? {}, f.settings),
    counsels: keep('counsels', r.counsels ?? [], f.settings),
    studentAppConfig: keep('studentAppConfig', { ...DEFAULT_STUDENT_APP_CONFIG, ...(r.studentAppConfig ?? {}) }, f.settings),
    klassOrder: keep('klassOrder', r.klassOrder ?? [], f.settings),
    academyProfile: keep('academyProfile', r.academyProfile ?? {}, f.settings),
    savedReports: keep('savedReports', r.savedReports ?? [], f.settings),
    myBooks: keep('myBooks', r.myBooks ?? [], f.settings),
    uploads: keep('uploads', r.uploads ?? [], f.settings),
    sheetTemplates: keep('sheetTemplates', r.sheetTemplates ?? [], f.settings),
    lecturePlans: keep('lecturePlans', r.lecturePlans ?? [], f.settings),
    solveFeedbacks: keep('solveFeedbacks', r.solveFeedbacks ?? [], f.settings),
    bugReports: keep('bugReports', r.bugReports ?? [], f.settings),
    teachers: keep('teachers', r.teachers ?? [], f.settings),
    branches: keep('branches', r.branches ?? [], f.settings),
    lectureLog: keep('lectureLog', r.lectureLog ?? {}, f.settings),
    ttChecks: keep('ttChecks', r.ttChecks ?? {}, f.settings),
    reviewChecks: keep('reviewChecks', r.reviewChecks ?? {}, f.settings),
    routineChecks: keep('routineChecks', r.routineChecks ?? {}, f.settings),
    studentOpinions: keep('studentOpinions', r.studentOpinions ?? {}, f.settings),
    schoolExams: keep('schoolExams', r.schoolExams ?? [], f.settings),
    masteries: keep('masteries', r.masteries ?? {}, f.settings),
    masteryRetries: keep('masteryRetries', r.masteryRetries ?? {}, f.settings),
    schoolBooks: keep('schoolBooks', r.schoolBooks ?? {}, f.settings),
    pointEntries: keep('pointEntries', r.pointEntries ?? [], f.settings),
    pointSettlements: keep('pointSettlements', r.pointSettlements ?? [], f.settings),
  }
}
/**
 * 바뀐 줄만 끼워 넣는다 (2026-10-01 — backend.loadChanged 머리말).
 * 🔴 안 바뀐 칸은 **같은 참조를 그대로** 둔다. 참조가 바뀌면 그 칸을 쓰는 화면이 전부 다시 계산된다
 *    (예전엔 다시 받을 때마다 모든 칸이 새 배열이라 태블릿 화면 전체가 매번 다시 그려졌다).
 *    내용이 같은 줄(내가 방금 쓴 것이 되돌아온 알림 등)도 바꾸지 않는다.
 */
export function applyPatch(prev: Persisted, p: CloudPatch): Persisted {
  const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b)
  let next: Persisted | null = null
  const put = <K extends keyof Persisted>(k: K, v: Persisted[K]) => { (next ??= { ...prev })[k] = v }

  for (const [field, ch] of Object.entries(p.rows) as [keyof Persisted, { up: unknown[]; gone: string[] }][]) {
    if (!ch || !(field in prev)) continue
    const idOf = field === 'dailyNotes' ? (x: any) => noteId(x) : (x: any) => x?.id as string
    const cur = prev[field] as unknown as any[]
    const at = new Map<string, number>()
    cur.forEach((x, i) => at.set(idOf(x), i))
    let arr: any[] | null = null
    const drop = new Set(ch.gone.filter(id => at.has(id)))
    for (const d0 of ch.up) {
      const d = field === 'worksheets' ? normWorksheet(d0 as Worksheet) : d0
      const id = idOf(d)
      if (!id) continue
      const i = at.get(id)
      if (i == null) { (arr ??= cur.slice()).push(d); continue }
      if (same(cur[i], d)) continue
      ;(arr ??= cur.slice())[i] = d
    }
    if (drop.size) arr = (arr ?? cur).filter(x => !drop.has(idOf(x)))
    if (!arr) continue
    if (field === 'worksheets') arr.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    if (field === 'gradings') arr.sort((a, b) => b.date.localeCompare(a.date))
    put(field, arr as never)
  }

  for (const [k, v0] of Object.entries(p.settings) as [keyof Persisted, unknown][]) {
    if (!(k in prev)) continue
    const v = k === 'diffMatrix' ? (v0 ?? DEFAULT_DIFF_MATRIX)
      : k === 'studentAppConfig' ? { ...DEFAULT_STUDENT_APP_CONFIG, ...((v0 as object | null) ?? {}) }
      : k === 'academyProfile' ? (v0 ?? {})
      : v0
    if (!same(prev[k], v)) put(k, v as never)
  }
  return next ?? prev
}

/**
 * 매칭 교재의 정답이 실제 책과 다를 때, 선생님이 직접 넣은 정답으로 덮어쓴다.
 * (2026-07-28 명수쌤 지시 — 개정판이 달라 정답이 안 맞는 교재가 있었다)
 *
 * 짝은 (교재·쪽·문항번호)로 맞춘다. 덮어쓸 때도 **파생 문항의 id를 그대로 둔다** —
 * 채점 기록이 문항 id로 저장돼 있어서 id가 바뀌면 이미 채점한 것이 전부 날아간다.
 * 짝이 없는 수동 문항은 그대로 뒤에 붙인다(매칭표가 없는 교재의 기존 동작).
 */
const wbKey = (i: WBItem) => `${i.workbookId}|${i.page}|${i.label ?? i.no}`
function mergeWbItems(manual: WBItem[], derived: WBItem[]): WBItem[] {
  if (!manual.length) return derived
  if (!derived.length) return manual
  const fix = new Map(manual.map(i => [wbKey(i), i]))
  const used = new Set<string>()
  const merged = derived.map(d => {
    const m = fix.get(wbKey(d))
    if (!m) return d
    used.add(wbKey(d))
    return { ...d, answer: m.answer, kind: m.kind }   // 정답·형태만 교체, 유형·난이도·id는 유지
  })
  return [...merged, ...manual.filter(i => !used.has(wbKey(i)))]
}

function toCloud(s: Persisted): CloudData {
  return {
    customProblems: s.customProblems, worksheets: s.worksheets, myLists: s.myLists,
    workbooks: s.workbooks, wbItems: s.wbItems, students: s.students, gradings: s.gradings,
    dailyNotes: s.dailyNotes, favorites: s.favorites, diffMatrix: s.diffMatrix,
    assignments: s.assignments, dailyConfigs: s.dailyConfigs, dailyBooks: s.dailyBooks, counsels: s.counsels,
    studentAppConfig: s.studentAppConfig,
    klassOrder: s.klassOrder, academyProfile: s.academyProfile,
    savedReports: s.savedReports,
    myBooks: s.myBooks, uploads: s.uploads, sheetTemplates: s.sheetTemplates,
    lecturePlans: s.lecturePlans, solveFeedbacks: s.solveFeedbacks, teachers: s.teachers, branches: s.branches,
    bugReports: s.bugReports,
    lectureLog: s.lectureLog, ttChecks: s.ttChecks, reviewChecks: s.reviewChecks, routineChecks: s.routineChecks, studentOpinions: s.studentOpinions, schoolExams: s.schoolExams, masteries: s.masteries, masteryRetries: s.masteryRetries, schoolBooks: s.schoolBooks,
    pointEntries: s.pointEntries, pointSettlements: s.pointSettlements,
  }
}

/** 앱을 열 때 미리 불러올 문제은행 과정. studentEmail 이 있으면 «그 학생에게 필요한 것만».
 *  학생 목록이 아직 없어 본인을 못 찾으면 null(아무것도 안 불러오고, 도착하면 다시 돈다). */
export function autoPoolCourses(
  st: Pick<Persisted, 'students' | 'worksheets' | 'workbooks' | 'assignments'>,
  studentEmail: string | null,
): Set<string> | null {
  const wanted = new Set<string>()
  if (studentEmail) {
    const me = matchStudentByEmail(st.students, studentEmail)
    if (!me) return null
    for (const c of coursesForWorksheet(me.grade, '수학')) wanted.add(c)
    const mine = new Set(st.assignments.filter(a => a.studentId === me.id).map(a => a.worksheetId))
    // 과목이 없는 옛 학습지는 수학이다 (subject 없으면 같은 학년의 영어·국어까지 붙이지 않게)
    for (const w of st.worksheets) if (!w.deletedAt && mine.has(w.id)) for (const c of [...coursesForWorksheet(w.grade, w.subject ?? '수학'), ...problemCoursesOf(w.problemIds)]) wanted.add(c)
    for (const w of st.workbooks) if (w.studentId === me.id) wanted.add(poolCourseOfWb(w.course) ?? defaultCurriculumForGrade(w.grade))
    return wanted
  }
  for (const s of st.students) if (s.active) wanted.add(defaultCurriculumForGrade(s.grade))
  for (const w of st.worksheets) if (!w.deletedAt) wanted.add(defaultCurriculumForGrade(w.grade))
  // 📒 족보닷컴 학습지 — 학생에게 나간 것만 그 과정 파일을 미리 부른다(과정 하나가 수 MB라 전부 부르면 무겁다)
  const given = new Set(st.assignments.map(a => a.worksheetId))
  for (const w of st.worksheets) if (!w.deletedAt && given.has(w.id)) for (const c of problemCoursesOf(w.problemIds)) wanted.add(c)
  for (const w of st.workbooks) wanted.add(poolCourseOfWb(w.course) ?? defaultCurriculumForGrade(w.grade))
  return wanted
}

/** 설정 한 칸을 «바뀐 줄·칸만» 저장한다 (2026-12-03 — 통째 저장이라 동시에 쓰면 한쪽이 사라지던 것).
 *  · 줄마다 id 가 있는 목록 → 바뀐 줄·지운 줄만 서버 최신 목록에 병합
 *  · 칸 이름으로 된 객체 → 바뀐 칸·지운 칸만 병합
 *  · 그 밖(순서 목록·낱값)은 예전처럼 통째로 */
function saveDiff(key: string, prev: unknown, next: unknown): Promise<boolean> {
  const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b)
  const idArr = (v: unknown): v is { id: string }[] => Array.isArray(v) && v.every(x => x && typeof x === 'object' && typeof (x as { id?: unknown }).id === 'string')
  if (idArr(next) && (prev == null || idArr(prev))) {
    const before = new Map((prev ?? []).map(x => [x.id, x]))
    const set: Record<string, unknown> = {}
    for (const x of next) if (!before.has(x.id) || !same(before.get(x.id), x)) set[x.id] = x
    const now = new Set(next.map(x => x.id))
    const del = [...before.keys()].filter(id => !now.has(id))
    if (!Object.keys(set).length && !del.length) return Promise.resolve(true)
    // 새 줄이 맨 앞에 붙는 목록(저장 보고서 등)은 서버에서도 앞에 붙인다
    const front = next.length > 0 && !before.has(next[0].id)
    return cloud.mergeSettingKeys(key, { __arr: front ? 'front' : true, ...set }, del)
  }
  const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
  if (obj(next) && (prev == null || obj(prev))) {
    const b = prev ?? {}
    const set: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(next)) if (!(k in b) || !same(b[k], v)) set[k] = v
    const del = Object.keys(b).filter(k => !(k in next))
    if (!Object.keys(set).length && !del.length) return Promise.resolve(true)
    return cloud.mergeSettingKeys(key, set, del)
  }
  return cloud.setSetting(key, next)
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<Persisted>(load)
  const [synced, setSynced] = useState(!cloud.on)
  const stateRef = useRef(state)
  stateRef.current = state

  // 시중교재 매칭: matchKey가 붙은 교재의 문항(conceptId 포함)을 과정 파일에서 런타임 파생 (Supabase엔 저장 안 함)
  const [matchDataByCourse, setMatchDataByCourse] = useState<Record<string, MatchData>>({})
  const neededCourses = useMemo(() => {
    const set = new Set<string>()
    for (const w of state.workbooks) {
      if (!w.matchKey) continue
      const c = w.course ?? courseOfGrade(w.grade)   // 교과서는 명시적 course, 시중교재는 grade→과정
      if (c) set.add(c)
    }
    return [...set]
  }, [state.workbooks])
  useEffect(() => {
    for (const c of neededCourses) {
      if (matchDataByCourse[c]) continue
      loadWbMatch(c)
        .then(d => setMatchDataByCourse(prev => prev[c] ? prev : { ...prev, [c]: d }))
        .catch(e => console.warn('wb-match', c, e.message))
    }
  }, [neededCourses, matchDataByCourse])
  const derivedWbItems = useMemo(() => {
    return state.workbooks.filter(w => w.matchKey).flatMap(w => {
      const c = w.course ?? courseOfGrade(w.grade)
      const data = c ? matchDataByCourse[c] : undefined
      return data ? deriveWBItems(w.id, w.matchKey!, data) : []
    })
  }, [state.workbooks, matchDataByCourse])

  // ── 매쓰플랫 문제 풀: 과정별 정적 파일 지연 로드 ────────────────────
  const [pools, setPools] = useState<Record<string, Problem[]>>({})
  /** 이 과정 풀을 **받아봤나**(문항이 0개여도 true). 화면의 「불러오는 중」 판정은 이걸 쓴다 */
  const poolLoaded = useMemo(() => new Set(Object.keys(pools)), [pools])
  const poolReqRef = useRef<Set<string>>(new Set())
  // 🔴 과정 풀이 도착할 때마다 setPools 를 따로 부르면 안 된다.
  //    아래 poolProblems 는 **누적된 전체**를 다시 훑어 중복을 제거하는데, 과정 25개를 따로 넣으면
  //    그 계산이 25번 돈다(1+2+…+25 = 325 과정분 = 필요한 일의 13배). problems 배열도 그때마다 새로 만들어진다.
  //    실측(2026-09-02, 맥북·재원생 72명): 앱을 열면 **6.9초짜리 완전 멈춤이 3번, 총 23.1초** 메인 스레드가 막혔다.
  //    → 정원 선생님 신고 「수업준비를 누르면 렉걸린것처럼 화면이 멈춰요」·「자료가 하나도 없어요」의 원인.
  //      (멈춰 있는 동안 목록이 비어 보인다. 자료가 없는 게 아니라 아직 못 그린 것이다.)
  //    도착분을 300ms 창으로 모아 **한 번에** 넣는다. 최종 데이터는 똑같다.
  const poolPendingRef = useRef<Record<string, Problem[]>>({})
  const poolFlushRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const poolFirstPendingRef = useRef<number | null>(null)
  const poolRetryRef = useRef<Record<string, number>>({})
  function ensureCourse(courseId: string) {
    if (!courseId || poolReqRef.current.has(courseId)) return
    poolReqRef.current.add(courseId)
    loadPool(courseId).then(arr => {
      // 12/02 점검: 받기에 실패했으면(끊김) 잠시 뒤 다시 받는다 — 예전엔 새로고침 전까지 «풀 문제가 없습니다»에 갇혔다
      if (poolFailed.has(courseId)) {
        poolReqRef.current.delete(courseId)
        const n = (poolRetryRef.current[courseId] = (poolRetryRef.current[courseId] ?? 0) + 1)
        if (n <= 6) { setTimeout(() => ensureCourse(courseId), 2500 * n); if (!arr.length) return }
      }
      // 🔴 빈 결과(파일 없음·네트워크 실패)도 **기록**한다. 예전엔 그냥 return 해서
      //    pools 에 그 과정이 영영 안 생겼고, 화면은 「불러오는 중…」에 갇힌 채
      //    출제·미리보기가 잠겼다(2026-09-04 내신관 리뷰). 재요청은 poolReqRef 가 막으므로 새로고침 말곤 길이 없었다.
      if (!arr.length) { setPools(prev => (prev[courseId] ? prev : { ...prev, [courseId]: [] })); return }
      poolPendingRef.current[courseId] = arr
      // 도착이 이어지는 동안은 기다렸다가 **한 번에** 넣는다(디바운스 600ms).
      // 다만 계속 밀리면 안 되니 첫 도착으로부터 4초가 지나면 그때는 바로 넣는다.
      // 합치는 계산 자체는 누적식이라 싸졌지만, 넣을 때마다 problems 배열이 새로 만들어지고
      // 화면들이 다시 그려지는 비용은 남는다 — 그 횟수를 줄이는 것이 목적이다.
      // 실측: 3번 나눠 넣으면 4.9초짜리 멈춤이 3번(총 14.7초).
      if (poolFirstPendingRef.current == null) poolFirstPendingRef.current = Date.now()
      const overdue = Date.now() - poolFirstPendingRef.current >= 4000
      if (poolFlushRef.current) {
        if (!overdue) clearTimeout(poolFlushRef.current)   // 아직 여유 → 뒤로 미룬다
        else return                                        // 이미 곧 들어간다
      }
      poolFlushRef.current = setTimeout(() => {
        poolFlushRef.current = null
        poolFirstPendingRef.current = null
        const add = poolPendingRef.current
        poolPendingRef.current = {}
        setPools(prev => {
          let changed = false
          const next = { ...prev }
          for (const [k, v] of Object.entries(add)) if (!next[k]) { next[k] = v; changed = true }
          return changed ? next : prev
        })
      }, overdue ? 0 : 600)
    })
  }
  // 사용 흔적이 있는 과정 자동 로드 (학생 학년·학습지·교재)
  // 🔴 2026-09-27 명수쌤 「학습지앱이 반응이 좀 느려」 — 학생 태블릿도 선생님과 똑같이 «전체 학생·전체 학습지·전체 교재»
  //    기준으로 과정 25개쯤(문제은행 66만 문항, 브라우저 메모리 약 1GB)을 불러오고 있었다.
  //    학생 기기는 «본인 학년 기본 과정 + 본인에게 나간 학습지 + 본인 교재» 만 불러온다.
  //    (풀기·결과·챌린지 화면은 필요한 과정을 각자 ensureCourse 로 따로 불러온다)
  const authEmail = useAuthEmail()
  const 학생기기 = !!authEmail && isStudentEmail(authEmail)
  useEffect(() => {
    const wanted = autoPoolCourses(state, 학생기기 ? authEmail : null)
    if (wanted) wanted.forEach(c => ensureCourse(c))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.students, state.worksheets, state.workbooks, state.assignments, 학생기기, authEmail])
  // 🔴 과정 파일 사이에 **같은 문항이 겹친다** (실측 2026-08-25: mf1131040 이
  //    pool-m2-1.json 과 pool-m2-2.json 양쪽에 있다). 그냥 flat 하면 문제은행에
  //    같은 문항이 두 벌 들어가고, 그러면 유형별 문항 목록이 [A, A, B, …] 가 된다.
  //    → 「유형별 2번째 문제」(기본과제 2회차)가 1번째와 **같은 문제**로 나갔다.
  //      중2 15문항 중 14개, 고1 15문항 중 9개가 어제 것과 똑같이 나간 사고의 원인.
  //    id 기준으로 한 벌만 남긴다. 뽑기·오답드릴 등 문제은행을 쓰는 모든 곳이 같이 낫는다.
  //    🔴 **누적식으로 합친다.** 예전에는 과정이 하나 도착할 때마다 「지금까지 받은 전부」를 처음부터
  //       다시 훑어 중복을 제거했다. 과정이 20여 개면 같은 문항을 20번 다시 검사하는 셈이라
  //       메인 스레드가 통째로 멈춘다(실측: 총 23.1초, 한 번에 6.9초).
  //       이미 합친 과정은 건너뛰고 **새로 온 과정만** 뒤에 붙인다 — 결과 배열은 완전히 같다.
  //    (정밀점검 S10, 12/01) 반쪽으로 받았던 과정을 다시 받아 갈아 끼우면 배열이 바뀐다 → 그 과정만 다시 훑어
  //    새 문항을 뒤에 붙인다(반쪽 결과의 문항은 새 결과에도 있으니 빠지는 것은 없다).
  const mergedPoolRef = useRef<{ courses: Map<string, Problem[]>; seen: Set<string>; out: Problem[] }>(
    { courses: new Map(), seen: new Set(), out: [] })
  const poolProblems = useMemo(() => {
    const m = mergedPoolRef.current
    let added = false
    for (const [course, arr] of Object.entries(pools)) {
      if (m.courses.get(course) === arr) continue
      m.courses.set(course, arr); added = true
      for (const p of arr) {
        if (m.seen.has(p.id)) continue
        m.seen.add(p.id); m.out.push(p)
      }
    }
    // 소비 측이 갱신을 알아채려면 참조가 바뀌어야 한다(내용은 그대로).
    return added ? m.out.slice() : m.out
  }, [pools])

  // 🔴 problems 는 20만 개 규모다. store 객체 안에서 매 렌더마다 새로 spread 하면
  //    그 자체가 수백 ms 씩 메인 스레드를 먹는다(위 실측 23.1초의 일부).
  //    입력이 안 바뀌면 같은 배열을 재사용한다 — 참조가 유지되니 소비 측 재계산도 같이 준다.
  const problems = useMemo(
    () => [...SEED_PROBLEMS, ...state.customProblems.filter(p => !p.id.startsWith('mf')), ...poolProblems],
    [state.customProblems, poolProblems])

  // 1회 마이그레이션: studentId 없는 옛 교재를 채점 기록으로 학생에게 귀속
  // (교재가 학생별로 안 나뉘어 채점판에 모든 학생 교재가 섞여 나오던 문제 해결)
  const migratedRef = useRef(false)
  useEffect(() => {
    if (!synced || migratedRef.current) return
    const orphans = state.workbooks.filter(w => !w.studentId)
    if (orphans.length === 0) { migratedRef.current = true; return }
    const updates: Workbook[] = []
    for (const wb of orphans) {
      const counts = new Map<string, number>()
      for (const g of state.gradings) if (g.workbookId === wb.id) counts.set(g.studentId, (counts.get(g.studentId) ?? 0) + 1)
      if (counts.size === 0) continue   // 미채점 교재 → 귀속 불가, 그대로 둠(채점판엔 안 보임)
      const owner = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0]
      updates.push({ ...wb, studentId: owner })
    }
    migratedRef.current = true
    if (updates.length) {
      setState(s => ({ ...s, workbooks: s.workbooks.map(w => updates.find(u => u.id === w.id) ?? w) }))
      for (const u of updates) cloud.upsert(cloud.T.workbooks, u.id, u)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [synced, state.workbooks, state.gradings])

  // 클라우드 모드면 원본은 Supabase → 대량 문제(customProblems)를 localStorage에 미러링하지 않음
  // (수천 문제 이미지 URL이 localStorage 5MB 쿼터를 초과해 렌더가 깨지던 문제 방지)
  // 🔴 2026-10-01 「중간에 먹통」: 상태가 바뀔 **때마다** 전체(모든 학생 채점·풀이 사진 포함)를
  //    JSON 으로 풀어 기기에 저장했다. 수업 중엔 몇 초마다 수 MB 를 두 번씩(쿼터 초과 → 다시) 풀어 쓰느라
  //    태블릿이 그때마다 멈췄다. → 바뀐 뒤 4초 조용해지면 한 번만 쓴다. 쿼터에 막히면 1분은 다시 안 해 본다.
  //    탭을 떠날 때(pagehide·숨김)는 미루지 않고 바로 쓴다. 클라우드가 원본이고 못 올린 쓰기는
  //    outbox 가 따로 지키므로, 이 백업이 몇 초 늦어도 잃는 것은 없다.
  const snapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const snapBlockedUntil = useRef(0)
  const writeSnapshot = useRef(() => {})
  writeSnapshot.current = () => {
    if (snapTimerRef.current) { clearTimeout(snapTimerRef.current); snapTimerRef.current = null }
    if (Date.now() < snapBlockedUntil.current) return
    const st = stateRef.current
    const snapshot = cloud.on ? { ...st, customProblems: [], gradings: recentGradingsForDevice(st.gradings, GRADING_KEEP_DAYS) } : st
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(snapshot))
    } catch {
      // 🔴 쿼터 초과 (2026-08-26: 오류 보고 7건이 전부 저장 공간 9MB대였다).
      //    그냥 넘기면 이 기기 백업이 통째로 멈춘 채로 굴러가고, 인터넷이 끊긴 날
      //    화면이 비어 보인다. **가장 무거운 표(교재 문항)를 덜어 한 번 더 시도**한다 —
      //    wbItems 는 클라우드에서 다시 받으면 되는 파생 데이터라 버려도 안전하다.
      try {
        localStorage.setItem(LS_KEY, JSON.stringify({ ...snapshot, wbItems: [],
          ...(cloud.on ? { gradings: recentGradingsForDevice(st.gradings, GRADING_KEEP_DAYS_TIGHT) } : {}) }))
      } catch { snapBlockedUntil.current = Date.now() + 60_000 /* 그래도 안 되면 포기 — 클라우드가 원본이다 */ }
    }
  }
  const firstSnap = useRef(true)
  useEffect(() => {
    if (firstSnap.current) { firstSnap.current = false; return }   // 방금 읽어 온 그대로다
    if (snapTimerRef.current) clearTimeout(snapTimerRef.current)
    snapTimerRef.current = setTimeout(() => writeSnapshot.current(), cloud.on ? 4000 : 300)
  }, [state])
  useEffect(() => {
    const now = () => { if (snapTimerRef.current) writeSnapshot.current() }
    const onHide = () => { if (document.visibilityState === 'hidden') now() }
    window.addEventListener('pagehide', now)
    document.addEventListener('visibilitychange', onHide)
    return () => { window.removeEventListener('pagehide', now); document.removeEventListener('visibilitychange', onHide) }
  }, [])

  // 🔴 읽기에 실패한 표 — 화면에 띄워 선생님이 «없어진 게 아니라 못 읽은 것»임을 알게 한다.
  //    조용히 넘기면 선생님이 다시 채점하게 되고, 그게 진짜 유실을 만든다.
  const [loadFail, setLoadFail] = useState<LoadFail | null>(null)

  // 학생 기기면 «나» — 다른 학생의 채점 알림은 이 기기에서 다시 받지 않는다(학생 화면은 본인 채점만 쓴다)
  const myStudentIdRef = useRef<string | null>(null)
  myStudentIdRef.current = 학생기기 && authEmail ? (matchStudentByEmail(state.students, authEmail)?.id ?? null) : null
  const studentEmailRef = useRef<string | null>(null)
  studentEmailRef.current = 학생기기 ? authEmail : null
  /** 🔴 2026-10-01 「먹통이 될 때 화면이 하얗게」 — 학생 태블릿이 반 전체 학생의 풀이 사진(workImg, JPEG dataURL)을
   *  메모리에 들고 있었다. 학생 화면은 본인 채점만 쓰므로 **다른 학생 채점의 사진은 버린다.**
   *  (이 기기는 남의 채점을 쓰지 않으니 클라우드 원본은 그대로다.) 선생님 기기는 건드리지 않는다. */
  const slimForStudent = (st: Persisted): Persisted => {
    const email = studentEmailRef.current
    if (!email) return st
    const meId = matchStudentByEmail(st.students, email)?.id
    if (!meId) return st
    let changed = false
    const gradings = st.gradings.map(g => {
      if (g.studentId === meId || !g.results?.some(r => r.workImg)) return g
      changed = true
      return { ...g, results: g.results.map(r => (r.workImg ? { ...r, workImg: undefined } : r)) }
    })
    return changed ? { ...st, gradings } : st
  }
  const slimRef = useRef(slimForStudent)
  slimRef.current = slimForStudent

  // 클라우드 동기화: 최초 로드 + 실시간 구독
  useEffect(() => {
    if (!cloud.on) return
    let alive = true
    // 🔴 2026-10-01 「학습지앱이 중간에 먹통」 — 바뀐 줄만 다시 받는다 (backend.loadChanged 머리말).
    //    ① 실시간 알림 → (표, id) 를 모아 2초 뒤 그 줄만 읽어 끼운다.
    //    ② 표 전체 다시 받기는 연결이 끊겼다 이어졌을 때 · 오래 잠들었다 깼을 때 · 부분 읽기가 실패했을 때만,
    //       그리고 그 사이는 최소 15초. (예전: 누가 무엇을 저장하든 전 기기가 10초마다 전체를 다시 받았다.
    //       2026-09-02 Supabase egress 초과 402 잠김도 이 재로드가 원인 중 하나였다.)
    //    ③ 구독을 **먼저** 붙이고 첫 로드를 한다 — 첫 로드와 구독 사이 틈에 바뀐 것을 놓치지 않게.
    //       첫 로드 중에 온 알림은 모아 뒀다가 로드가 끝난 뒤 그 줄만 다시 읽는다.
    const BURST_MS = 2_000       // 연달아 오는 알림을 한 번으로 합치는 창
    const FULL_GAP_MS = 15_000   // 전체 다시 받기끼리 최소 간격
    const MAX_ROWS = 300         // 한 번에 이보다 많이 바뀌었으면(일괄 이관 등) 전체 다시 받기가 낫다
    const SLEEP_MS = 5 * 60_000  // 이만큼 숨어 있다 돌아오면 전체 다시 받기(알림을 놓쳤을 수 있다)
    const dirty = new Map<string, Set<string>>()
    let needFull = false
    let ready = false            // 첫 로드가 끝났나 — 그 전엔 알림을 모으기만 한다
    let timer: ReturnType<typeof setTimeout> | null = null
    let running = false
    let queued = false
    let lastFullAt = Date.now()
    let hiddenAt = 0

    // 학생 기기면 «나»의 id — 전체 받기 때 채점은 본인 것만 받는다. 못 찾으면 null(예전처럼 전부)
    const myIdForLoad = async (): Promise<string | null> => {
      const email = studentEmailRef.current
      if (!email) return null
      const known = matchStudentByEmail(stateRef.current.students, email)?.id
      if (known) return known
      const list = await loadStudentsOnly()
      return list ? (matchStudentByEmail(list, email)?.id ?? null) : null
    }
    const schedule = () => {
      if (timer || !alive || !ready) return
      const wait = needFull ? Math.max(BURST_MS, FULL_GAP_MS - (Date.now() - lastFullAt)) : BURST_MS
      timer = setTimeout(run, wait)
    }
    const run = async () => {
      timer = null
      if (!alive) return
      if (running) { queued = true; return }   // 앞 요청이 아직이면 끝난 뒤 한 번만 더
      running = true
      try {
        if (needFull) {
          needFull = false; dirty.clear(); lastFullAt = Date.now()
          const r = await loadAll({ gradingsOf: await myIdForLoad() })
          if (!r || !alive) return
          setState(prev => slimRef.current(fromCloud(r, prev)))
          setLoadFail(Object.keys(r.__failed).length ? r.__failed : null)
          if (Object.keys(r.__failed).length) needFull = true   // 못 읽은 표는 15초 뒤 다시 (예전엔 다음 알림 때 다시 읽혔다)
          return
        }
        if (!dirty.size) return
        const batch = new Map(dirty); dirty.clear()
        const p = await loadChanged(batch)
        if (!alive) return
        if (!p) { needFull = true; return }      // 부분 읽기 실패 → 전체 다시 받기로
        setState(prev => slimRef.current(applyPatch(prev, p)))
      } finally {
        running = false
        if (alive && (queued || needFull || dirty.size)) { queued = false; schedule() }
      }
    }
    // 학생 기기: 반 전체가 같이 쓰는 큰 설정 행(승강제 진행·체크표·피드백 등)은 1분에 한 번만 다시 받는다.
    // 학생 본인 칸은 이 기기가 쓴 것이라 이미 최신이고, 남의 칸은 학생 화면에 안 쓰인다.
    // (승강제를 반 전체가 풀면 한 문제마다 이 행이 바뀌어, 그때마다 전 기기가 큰 행을 다시 받게 된다)
    const SLOW_FOR_STUDENT = new Set(['masteries', 'masteryRetries', 'lectureLog', 'ttChecks', 'reviewChecks', 'routineChecks', 'solveFeedbacks', 'studentOpinions',
      'bugReports', 'pointEntries', 'pointSettlements', 'counsels', 'savedReports', 'uploads'])
    const SLOW_MS = 60_000
    const slow = new Set<string>()
    let slowTimer: ReturnType<typeof setTimeout> | null = null
    const onChange = (c: RowChange) => {
      if (!c.id) { needFull = true; schedule(); return }
      // 학생 기기: 다른 학생 채점 줄은 받지 않는다 — 수업 중 알림의 대부분이 이것이다
      const me = myStudentIdRef.current
      if (me && c.table === cloud.T.gradings && c.studentId && c.studentId !== me) return
      if (me && c.table === cloud.T.settings && SLOW_FOR_STUDENT.has(c.id)) {
        slow.add(c.id)
        slowTimer ??= setTimeout(() => {
          slowTimer = null
          if (!alive) return
          let ids = dirty.get(cloud.T.settings)
          if (!ids) dirty.set(cloud.T.settings, ids = new Set())
          for (const id of slow) ids.add(id)
          slow.clear()
          schedule()
        }, SLOW_MS)
        return
      }
      let ids = dirty.get(c.table)
      if (!ids) dirty.set(c.table, ids = new Set())
      ids.add(c.id)
      let n = 0
      for (const s of dirty.values()) n += s.size
      if (n > MAX_ROWS) needFull = true
      schedule()
    }
    const onResync = () => { needFull = true; schedule() }
    const onVis = () => {
      if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return }
      if (hiddenAt && Date.now() - hiddenAt >= SLEEP_MS) onResync()
      hiddenAt = 0
    }
    document.addEventListener('visibilitychange', onVis)
    // 안전망 — 실시간 알림을 혹시 놓쳐도 오래 어긋나 있지 않게, 화면이 켜져 있을 때 가끔 전체를 맞춘다.
    // (예전: 수업 중 10초마다 전체. 지금: 선생님 기기 5분 · 학생 기기 15분)
    const safety = setInterval(() => {
      if (!ready || document.visibilityState !== 'visible') return
      const every = myStudentIdRef.current ? 15 * 60_000 : 5 * 60_000
      if (Date.now() - lastFullAt >= every) onResync()
    }, 60_000)

    let joinedResolve: () => void = () => {}
    const joined = new Promise<void>(res => { joinedResolve = res })
    const unsub = cloud.subscribe(onChange, onResync, () => joinedResolve())

    ;(async () => {
      // 구독이 붙기를 잠깐(최대 2.5초) 기다린 뒤 첫 로드 — 안 붙어도 로드는 한다
      await Promise.race([joined, new Promise(res => setTimeout(res, 2_500))])
      if (!alive) return
      lastFullAt = Date.now()
      const remote = await loadAll({ gradingsOf: await myIdForLoad() })
      if (remote && alive) {
        const has = remote.customProblems.length || remote.worksheets.length || remote.students.length ||
          remote.workbooks.length || remote.wbItems.length || remote.gradings.length ||
          remote.dailyNotes.length || remote.myLists.length || remote.favorites.length || remote.diffMatrix
        // 🔴 fromCloud 에 **직전 상태를 넘긴다** — 읽기에 실패한 표는 덮어쓰지 않는다.
        //    (2026-08-21 김준우 채점내역 유실: 실패가 빈 배열로 내려와 그대로 덮어썼다)
        if (has) setState(prev => slimRef.current(fromCloud(remote, prev)))
        else if (!Object.keys(remote.__failed).length) {
          // 🔴 「비었다」와 「못 읽었다」는 다르다. 하나라도 실패했으면 시드하지 않는다 —
          //    그대로 두면 로컬 상태를 빈 클라우드에 덮어쓰는 반대 방향 사고가 난다.
          await cloud.seedIfEmpty(toCloud(stateRef.current))
        }
        if (Object.keys(remote.__failed).length) { setLoadFail(remote.__failed); needFull = true }
      }
      if (alive) {
        setSynced(true)
        ready = true
        if (dirty.size || needFull) schedule()
      }
    })()
    return () => {
      alive = false; unsub()
      if (timer) { clearTimeout(timer); timer = null }
      if (slowTimer) { clearTimeout(slowTimer); slowTimer = null }
      clearInterval(safety)
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [])

  // 🔴 2026-11-28 점검: 저장 함수들은 stateRef.current(화면이 다시 그려질 때만 갱신)에서 새 목록을 만들어 통째로 쓴다.
  //    한 번 누를 때 같은 표를 여러 번 저장하면(시험 일정 «같은 학교 학생에게 함께 넣기», 오늘의 학습 «N명에게 적용»,
  //    학생 정보+재원/퇴원, 반 담당 강사 바꾸기) 각 호출이 같은 옛 목록에서 출발해 **마지막 호출만 남았다**(로컬·클라우드 둘 다).
  //    → 갱신 함수를 stateRef 에도 바로 적용해 다음 호출이 방금 바꾼 값 위에서 시작하게 한다.
  //    React 쪽은 그대로 함수형 setState 라 그 사이 들어온 클라우드 갱신(직접 setState)을 덮지 않는다.
  //    (이 파일의 set(s => …) 갱신 함수는 전부 부수효과 없는 순수 함수 — 두 번 불려도 같다)
  const set = (u: SetStateAction<Persisted>) => {
    if (typeof u === 'function') stateRef.current = u(stateRef.current)
    else stateRef.current = u
    setState(u)
  }

  // ── 지점 스코프 필터 ────────────────────────────────────────────────
  // 🔴 store.students 를 **여기서 통째로 덮는다**. 화면 20여 곳을 각각 고치는 대신
  //    파생 한 줄로 거는 이유는, 새 화면이 생겨도 자동으로 지점을 따르게 하기 위해서다.
  //    전원이 필요한 곳(학생앱 본인매칭·출결번호 중복검사)만 allStudents 를 쓴다.
  const rawScope = useBranchScope()
  // 저장된 id가 삭제된 지점이면 조용히 전체로 떨어뜨린다 (학생 0명 화면 방지)
  const branchScope = state.branches.some(b => b.id === rawScope) ? rawScope : ALL
  const multiBranch = state.branches.length >= 2
  const scopedStudents = useMemo(
    () => (!multiBranch || branchScope === ALL)
      ? state.students
      // 미배정(!branchId)은 어느 지점에서도 보인다 — branch.ts 규칙 ③
      : state.students.filter(s => !s.branchId || s.branchId === branchScope),
    [state.students, multiBranch, branchScope])

  const mergedWbItems = useMemo(() => mergeWbItems(state.wbItems, derivedWbItems), [state.wbItems, derivedWbItems])

  // ⏰ 예약 출제 시각이 되면 다시 그린다 (2026-11-10) — 학생이 화면을 켜 둔 채면 예약 시각이 지나도
  //    새로고침 전까지 안 나타났다(필터가 그릴 때의 시각만 봤다). 가장 가까운 예약 시각에 한 번 깨운다.
  //    선생님 목록의 «출제 예약됨» 표시도 같은 때에 사라진다.
  const [예약깨움, set예약깨움] = useState(0)
  useEffect(() => {
    const now = Date.now()
    let next = Infinity
    for (const a of state.assignments) {
      if (!a.scheduledAt) continue
      const t = new Date(a.scheduledAt).getTime()
      if (t > now && t < next) next = t
    }
    if (!isFinite(next)) return
    const h = setTimeout(() => set예약깨움(x => x + 1), Math.min(next - now + 1000, 2 ** 31 - 1))
    return () => clearTimeout(h)
  }, [state.assignments, 예약깨움])   // 깨운 뒤 그다음 예약을 다시 건다

  const store: Store = {
    ...state,
    // ⏰ 예약 출제 — 학생 기기는 예약 시각 전 배정을 아예 못 본다(선생님 기기는 그대로 «출제 예약됨»).
    assignments: 학생기기 ? state.assignments.filter(a => !isScheduledLater(a)) : state.assignments,
    synced,
    loadFail,
    students: scopedStudents,
    allStudents: state.students,
    branchScope, multiBranch,
    setBranchScope: setBranch,
    ensureCourse,
    wbItems: mergedWbItems,   // 수동 등록분이 매칭 교재 파생분을 덮어씀 (memo — 렌더마다 새 배열이면 아래 화면들 memo 가 전부 무효)
    // 자체 시드 + 직접 등록분(mf 정적분 제외 — 풀 파일이 대체) + 과정별 매쓰플랫 풀 (위에서 memo)
    problems,
    poolLoaded,

    addProblem: p => { set(s => ({ ...s, customProblems: [...s.customProblems, p] })); cloud.upsert(cloud.T.problems, p.id, p) },
    updateProblem: (id, patch) => {
      const cur = stateRef.current.customProblems.find(p => p.id === id); if (!cur) return
      const next = { ...cur, ...patch }
      set(s => ({ ...s, customProblems: s.customProblems.map(p => (p.id === id ? next : p)) })); cloud.upsert(cloud.T.problems, id, next)
    },
    removeProblem: id => { set(s => ({ ...s, customProblems: s.customProblems.filter(p => p.id !== id) })); cloud.del(cloud.T.problems, id) },

    saveWorksheet: w => { set(s => ({ ...s, worksheets: [w, ...s.worksheets] })); cloud.upsert(cloud.T.worksheets, w.id, w) },
    updateWorksheet: (id, patch) => {
      const cur = stateRef.current.worksheets.find(w => w.id === id)
      if (cur) { const next = { ...cur, ...patch }; set(s => ({ ...s, worksheets: s.worksheets.map(w => w.id === id ? next : w) })); cloud.upsert(cloud.T.worksheets, id, next) }
    },
    trashWorksheet: id => {
      const cur = stateRef.current.worksheets.find(w => w.id === id); if (!cur) return
      const next = { ...cur, deletedAt: new Date().toISOString() }
      set(s => ({ ...s, worksheets: s.worksheets.map(w => w.id === id ? next : w) })); cloud.upsert(cloud.T.worksheets, id, next)
    },
    restoreWorksheet: id => {
      const cur = stateRef.current.worksheets.find(w => w.id === id); if (!cur) return
      const next = { ...cur, deletedAt: null }
      set(s => ({ ...s, worksheets: s.worksheets.map(w => w.id === id ? next : w) })); cloud.upsert(cloud.T.worksheets, id, next)
    },
    purgeWorksheet: id => { set(s => ({ ...s, worksheets: s.worksheets.filter(w => w.id !== id) })); cloud.del(cloud.T.worksheets, id) },
    duplicateWorksheet: id => {
      const src = stateRef.current.worksheets.find(w => w.id === id)
      if (!src) return null
      const nid = uid('ws')
      const copy: Worksheet = { ...src, id: nid, title: `${src.title} (복제)`, createdAt: new Date().toISOString(), deletedAt: null }
      set(s => ({ ...s, worksheets: [copy, ...s.worksheets] })); cloud.upsert(cloud.T.worksheets, nid, copy)
      return nid
    },

    toggleFavorite: pid => {
      const cur = stateRef.current.favorites
      const next = cur.includes(pid) ? cur.filter(f => f !== pid) : [...cur, pid]
      set(s => ({ ...s, favorites: next })); cloud.setSetting('favorites', next)
    },
    addList: name => {
      const id = uid('list'); const l = { id, name, createdAt: new Date().toISOString() }
      set(s => ({ ...s, myLists: [...s.myLists, l] })); cloud.upsert(cloud.T.lists, id, l)
      return id
    },
    renameList: (id, name) => {
      const cur = stateRef.current.myLists.find(l => l.id === id); if (!cur) return
      const next = { ...cur, name }
      set(s => ({ ...s, myLists: s.myLists.map(l => l.id === id ? next : l) })); cloud.upsert(cloud.T.lists, id, next)
    },
    removeList: id => {
      const affected = stateRef.current.worksheets.filter(w => w.listIds.includes(id))
      set(s => ({
        ...s,
        myLists: s.myLists.filter(l => l.id !== id),
        worksheets: s.worksheets.map(w => ({ ...w, listIds: w.listIds.filter(x => x !== id) })),
      }))
      cloud.del(cloud.T.lists, id)
      for (const w of affected) cloud.upsert(cloud.T.worksheets, w.id, { ...w, listIds: w.listIds.filter(x => x !== id) })
    },
    setWorksheetLists: (wsId, listIds) => {
      const cur = stateRef.current.worksheets.find(w => w.id === wsId); if (!cur) return
      const next = { ...cur, listIds }
      set(s => ({ ...s, worksheets: s.worksheets.map(w => w.id === wsId ? next : w) })); cloud.upsert(cloud.T.worksheets, wsId, next)
    },
    setDiffMatrix: m => { { const __p = stateRef.current.diffMatrix; set(s => ({ ...s, diffMatrix: m })); saveDiff('diffMatrix', __p, m) } },

    addWorkbook: w => {
      const id = uid('wb'); const wb = { ...w, id }
      set(s => ({ ...s, workbooks: [...s.workbooks, wb] })); cloud.upsert(cloud.T.workbooks, id, wb)
      return id
    },
    removeWorkbook: id => {
      const its = stateRef.current.wbItems.filter(i => i.workbookId === id)
      const grs = stateRef.current.gradings.filter(g => g.workbookId === id)
      set(s => ({
        ...s,
        workbooks: s.workbooks.filter(w => w.id !== id),
        wbItems: s.wbItems.filter(i => i.workbookId !== id),
        gradings: s.gradings.filter(g => g.workbookId !== id),
      }))
      cloud.del(cloud.T.workbooks, id)
      for (const i of its) cloud.del(cloud.T.wbItems, i.id)
      for (const g of grs) cloud.del(cloud.T.gradings, g.id)
    },
    setWBItems: (workbookId, items) => {
      const old = stateRef.current.wbItems.filter(i => i.workbookId === workbookId)
      const keep = new Set(items.map(i => i.id))
      set(s => ({ ...s, wbItems: [...s.wbItems.filter(i => i.workbookId !== workbookId), ...items] }))
      for (const i of old) if (!keep.has(i.id)) cloud.del(cloud.T.wbItems, i.id)
      for (const i of items) cloud.upsert(cloud.T.wbItems, i.id, i)
    },
    addStudent: st => {
      const id = uid('st'); const stu = { ...st, id, active: true }
      set(s => ({ ...s, students: [...s.students, stu] })); cloud.upsert(cloud.T.students, id, stu)
      return id
    },
    setStudentActive: (id, active) => {
      const cur = stateRef.current.students.find(x => x.id === id); if (!cur) return
      const next = { ...cur, active }
      set(s => ({ ...s, students: s.students.map(x => x.id === id ? next : x) })); cloud.upsert(cloud.T.students, id, next)
    },
    updateStudent: (id, patch) => {
      const cur = stateRef.current.students.find(x => x.id === id); if (!cur) return
      const next = { ...cur, ...patch }
      // 정밀점검 T15 — 시간표를 바꾸면 바뀌기 전 요일별 칸 수를 남겨 지난 날 포인트가 다시 계산되지 않게
      if (patch.timetable) next.timetable = withBlockHistory(cur.timetable, patch.timetable, todayKey())
      set(s => ({ ...s, students: s.students.map(x => x.id === id ? next : x) })); cloud.upsert(cloud.T.students, id, next)
    },
    importBulk: (students, gradings) => {
      // 매쓰플랫 이관: 학생은 id로 병합(기존 상세필드 보존), 채점기록은 id로 교체(재실행 중복 방지)
      const cur = stateRef.current
      const smap = new Map(cur.students.map(x => [x.id, x]))
      const mergedStudents = students.map(st => ({ ...smap.get(st.id), ...st }))
      set(s => {
        const sm = new Map(s.students.map(x => [x.id, x]))
        for (const st of mergedStudents) sm.set(st.id, st)
        const gm = new Map(s.gradings.map(x => [x.id, x]))
        for (const g of gradings) gm.set(g.id, g)
        return { ...s, students: [...sm.values()], gradings: [...gm.values()] }
      })
      cloud.upsertMany(cloud.T.students, mergedStudents.map(st => ({ id: st.id, data: st })))
      cloud.upsertMany(cloud.T.gradings, gradings.map(g => ({ id: g.id, data: g })))
    },
    // 🔴 배정 3형제(add/sync/remove)는 setSetting(통짜 배열, 마지막 쓰기가 이김) 금지 —
    //    자동 오답학습지가 학생 제출마다 학생 기기에서 배정을 만들어, 반 전체 제출이면
    //    여러 기기가 같은 순간에 쓴다. 통짜로 쓰면 한쪽 배정이 통째로 사라진다
    //    (2026-08-15 강리원 실사고). 명령(cmd)을 넘기면 서버 최신에 병합돼 저장된다.
    addAssignment: (worksheetId, studentIds, kind = '수업', reveal, exam, scheduledAt) => {
      const now = scheduledAt || new Date().toISOString()   // 예약이면 출제일 = 예약 시각
      const fresh: Assignment[] = studentIds
        .filter(sid => !stateRef.current.assignments.some(a => a.worksheetId === worksheetId && a.studentId === sid && a.kind === kind))
        .map(sid => ({ id: uid('as'), worksheetId, studentId: sid, date: now, kind, reveal, exam, ...(scheduledAt ? { scheduledAt } : {}) }))
      if (fresh.length === 0) return
      set(s => ({ ...s, assignments: [...s.assignments, ...fresh] }))
      cloud.assignmentOps([{ type: 'add', items: fresh }])
    },
    // 출제 다이얼로그 「선택 완료」 — 이 학습지를 받는 학생을 통째로 맞춘다.
    // 🔴 add/remove 를 연달아 부르면 안 된다. stateRef 는 렌더 뒤에야 갱신돼서
    //    두 번째 호출이 첫 번째의 결과를 지운다 (2026-08-07 실측). 한 번에 계산한다.
    syncAssignments: (worksheetId, studentIds, kind = '수업', reveal, exam, scheduledAt) => {
      const at = new Date().toISOString()
      const now = scheduledAt || at
      const has = new Set(stateRef.current.assignments.filter(a => a.worksheetId === worksheetId && a.kind === kind && studentIds.includes(a.studentId)).map(a => a.studentId))
      const fresh: Assignment[] = studentIds.filter(sid => !has.has(sid))
        .map(sid => ({ id: uid('as'), worksheetId, studentId: sid, date: now, kind, reveal, exam, ...(scheduledAt ? { scheduledAt } : {}) }))
      // 공개 설정·시험 규칙은 이 학습지 전체에 같게, 예약 시각은 아직 안 열린 배정만 (T14 — 로컬·서버 같은 규칙)
      const cmd: AssignmentCmd = { type: 'sync', worksheetId, studentIds, kind, reveal, exam, scheduledAt, items: fresh, at }
      set(s => ({ ...s, assignments: applyAssignmentCmds(s.assignments, [cmd]) }))
      cloud.assignmentOps([cmd])
    },
    removeAssignment: (worksheetId, studentId, kind) => {
      // kind 지정 시 그 종류만 제거 (숙제 취소가 수업 출제까지 지우던 버그 방지)
      set(s => ({ ...s, assignments: s.assignments.filter(a =>
        !(a.worksheetId === worksheetId && a.studentId === studentId && (kind ? a.kind === kind : true))) }))
      cloud.assignmentOps([{ type: 'remove', worksheetId, studentId, kind }])
    },
    setSchoolBook: (school, subject, book) => {
      const cur = stateRef.current.schoolBooks
      const one = { ...(cur[school] ?? {}) }
      if (book.trim()) one[subject] = book.trim(); else delete one[subject]
      const next = { ...cur, [school]: one }
      if (!Object.keys(one).length) delete next[school]
      { const __p = stateRef.current.schoolBooks; set(s => ({ ...s, schoolBooks: next })); saveDiff('schoolBooks', __p, next) }
    },
    saveMastery: (studentId, typeId, st) => {
      const k = `${studentId}|${typeId}`
      const next = { ...stateRef.current.masteries, [k]: st }
      set(s => ({ ...s, masteries: next })); cloud.mergeSettingKeys('masteries', { [k]: st })
    },
    saveRetryResult: (studentId, day, fromDay, item) => {
      const cur = stateRef.current.masteryRetries
      const k = retryKey(studentId, day)
      const one = addRetryResult(cur[k], studentId, day, fromDay, item)
      const stale = staleRetryKeys(cur, studentId, day).filter(x => x !== k)
      const next = { ...cur, [k]: one }
      for (const x of stale) delete next[x]
      set(s => ({ ...s, masteryRetries: next })); cloud.mergeSettingKeys('masteryRetries', { [k]: one }, stale)
    },
    saveSchoolExam: e => {
      const next = [...stateRef.current.schoolExams.filter(x => x.id !== e.id), e]
        .sort((a, b) => (a.days[0]?.date ?? '').localeCompare(b.days[0]?.date ?? ''))
      { const __p = stateRef.current.schoolExams; set(s => ({ ...s, schoolExams: next })); saveDiff('schoolExams', __p, next) }
    },
    removeSchoolExam: id => {
      const next = stateRef.current.schoolExams.filter(x => x.id !== id)
      { const __p = stateRef.current.schoolExams; set(s => ({ ...s, schoolExams: next })); saveDiff('schoolExams', __p, next) }
    },
    addStudentOpinion: o => {
      set(s => ({ ...s, studentOpinions: { ...s.studentOpinions, [o.id]: o } }))
      cloud.mergeSettingKeys('studentOpinions', { [o.id]: o })
    },
    markOpinionRead: (id, read) => {
      const cur = stateRef.current.studentOpinions[id]; if (!cur) return
      const next: StudentOpinion = { ...cur }
      if (read) next.readAt = new Date().toISOString(); else delete next.readAt
      set(s => ({ ...s, studentOpinions: { ...s.studentOpinions, [id]: next } }))
      cloud.mergeSettingKeys('studentOpinions', { [id]: next })
    },
    setRoutineCheck: (key, on) => {
      const cur = stateRef.current.routineChecks
      if (!!cur[key] === on) return
      const next = { ...cur }
      if (on) next[key] = true; else delete next[key]
      set(s => ({ ...s, routineChecks: next })); cloud.mergeSettingKeys('routineChecks', on ? { [key]: true } : {}, on ? [] : [key])
    },
    toggleReviewCheck: key => {
      const cur = stateRef.current.reviewChecks
      const next = { ...cur }
      const on = !next[key]
      if (on) next[key] = true; else delete next[key]
      set(s => ({ ...s, reviewChecks: next })); cloud.mergeSettingKeys('reviewChecks', on ? { [key]: true } : {}, on ? [] : [key])
    },
    setLectureLog: entries => {
      const next = { ...stateRef.current.lectureLog }
      const add: Record<string, string> = {}, del: string[] = []
      for (const [k, v] of Object.entries(entries)) {
        if (v == null) { delete next[k]; del.push(k) } else { next[k] = v; add[k] = v }
      }
      set(s => ({ ...s, lectureLog: next })); cloud.mergeSettingKeys('lectureLog', add, del)
    },
    toggleTTCheck: (studentId, date, blockIdx, workbookId) => {
      const key = `${studentId}|${date}|${blockIdx}`
      const cur = stateRef.current.ttChecks
      const on = !cur[key]
      const next = { ...cur }
      if (on) next[key] = true
      else delete next[key]
      set(s => ({ ...s, ttChecks: next })); cloud.mergeSettingKeys('ttChecks', on ? { [key]: true } : {}, on ? [] : [key])

      // 진도표 반영 — 연결 교재의 그날 세션 done. 그날 세션이 없으면 밀린(과거 미완) 세션을 완료 처리.
      if (!workbookId) return
      const plan = stateRef.current.lecturePlans.find(p => p.studentId === studentId && p.workbookId === workbookId)
      if (!plan) return
      let idx = plan.sessions.findIndex(s2 => s2.date === date)
      if (idx < 0) {
        // 밀린 진도: 지난 미완료 중 가장 최근 것 (체크 해제 시엔 방금 완료 처리한 것 = 지난 완료 중 최신)
        const cands = plan.sessions
          .map((s2, i) => ({ s2, i }))
          .filter(({ s2 }) => s2.date < date && (on ? !s2.done : !!s2.done))
          .sort((a, b) => b.s2.date.localeCompare(a.s2.date))
        if (cands.length === 0) return
        idx = cands[0].i
      }
      // 같은 교재 블록이 하루 여러 개면 남은 체크가 있는 동안은 done 유지
      if (!on) {
        const tt = stateRef.current.students.find(s2 => s2.id === studentId)?.timetable
        const day = TT_DAY_OF(date)
        const others = (tt?.blocks?.[day] ?? []).some((b, i) =>
          i !== blockIdx && b.workbookId === workbookId && next[`${studentId}|${date}|${i}`])
        if (others) return
      }
      const updated = {
        ...plan,
        sessions: plan.sessions.map((s2, i) => (i === idx ? { ...s2, done: on } : s2)),
        updatedAt: new Date().toISOString(),
      }
      const plans = [...stateRef.current.lecturePlans.filter(p => p.id !== plan.id), updated]
      { const __p = stateRef.current.lecturePlans; set(s => ({ ...s, lecturePlans: plans })); saveDiff('lecturePlans', __p, plans) }
    },
    addPointEntry: e => {
      const rec: PointEntry = { ...e, id: uid('pt') }
      const next = [...stateRef.current.pointEntries, rec]
      { const __p = stateRef.current.pointEntries; set(s => ({ ...s, pointEntries: next })); saveDiff('pointEntries', __p, next) }
    },
    removePointEntry: id => {
      const next = stateRef.current.pointEntries.filter(x => x.id !== id)
      { const __p = stateRef.current.pointEntries; set(s => ({ ...s, pointEntries: next })); saveDiff('pointEntries', __p, next) }
    },
    savePointSettlement: st => {
      const next = [...stateRef.current.pointSettlements.filter(x => x.id !== st.id), st]
      { const __p = stateRef.current.pointSettlements; set(s => ({ ...s, pointSettlements: next })); saveDiff('pointSettlements', __p, next) }
    },
    setDailyConfig: (studentId, cfg) => {
      const next = { ...stateRef.current.dailyConfigs, [studentId]: cfg }
      { const __p = stateRef.current.dailyConfigs; set(s => ({ ...s, dailyConfigs: next })); saveDiff('dailyConfigs', __p, next) }
    },
    setDailyBook: (studentId, courseId) => {
      // 🔴 학년표(RAIL)가 안 맞는 학생이 있다 (2026-08-24 명수쌤: "유정무는 대수야,
      //    원현정은 미적분1이고"). 학년으로 정한 교재를 학생 단위로 덮어쓴다.
      //    빈 문자열이면 지정을 지우고 학년 규칙으로 돌아간다.
      const next = { ...stateRef.current.dailyBooks }
      if (courseId) next[studentId] = courseId; else delete next[studentId]
      { const __p = stateRef.current.dailyBooks; set(s => ({ ...s, dailyBooks: next })); saveDiff('dailyBooks', __p, next) }
    },
    saveCounsel: c => {
      const next = [...stateRef.current.counsels.filter(x => x.id !== c.id), c]
        .sort((a, b) => b.week.localeCompare(a.week))
      { const __p = stateRef.current.counsels; set(s => ({ ...s, counsels: next })); saveDiff('counsels', __p, next) }
    },
    setStudentAppConfig: cfg => {
      { const __p = stateRef.current.studentAppConfig; set(s => ({ ...s, studentAppConfig: cfg })); saveDiff('studentAppConfig', __p, cfg) }
    },
    setKlassOrder: order => {
      set(s => ({ ...s, klassOrder: order })); cloud.setSetting('klassOrder', order)
    },
    setAcademyProfile: p => {
      { const __p = stateRef.current.academyProfile; set(s => ({ ...s, academyProfile: p })); saveDiff('academyProfile', __p, p) }
    },
    addSavedReport: r => {
      const rec: SavedReport = { ...r, id: uid('rp'), createdAt: new Date().toISOString() }
      const next = [rec, ...stateRef.current.savedReports]
      { const __p = stateRef.current.savedReports; set(s => ({ ...s, savedReports: next })); saveDiff('savedReports', __p, next) }
    },
    removeSavedReport: id => {
      const next = stateRef.current.savedReports.filter(x => x.id !== id)
      { const __p = stateRef.current.savedReports; set(s => ({ ...s, savedReports: next })); saveDiff('savedReports', __p, next) }
    },
    addMyBook: b => {
      const rec: MyBook = { ...b, id: uid('bk'), createdAt: new Date().toISOString() }
      const next = [rec, ...stateRef.current.myBooks]
      { const __p = stateRef.current.myBooks; set(s => ({ ...s, myBooks: next })); saveDiff('myBooks', __p, next) }
      return rec.id
    },
    removeMyBook: id => {
      const next = stateRef.current.myBooks.filter(x => x.id !== id)
      { const __p = stateRef.current.myBooks; set(s => ({ ...s, myBooks: next })); saveDiff('myBooks', __p, next) }
    },
    addUpload: u => {
      const rec: UploadRec = { ...u, id: uid('up'), uploadedAt: new Date().toISOString(), status: '변환 대기' }
      const next = [rec, ...stateRef.current.uploads]
      { const __p = stateRef.current.uploads; set(s => ({ ...s, uploads: next })); saveDiff('uploads', __p, next) }
      return rec.id
    },
    setUploadStatus: (id, status) => {
      const next = stateRef.current.uploads.map(x => x.id === id ? { ...x, status } : x)
      { const __p = stateRef.current.uploads; set(s => ({ ...s, uploads: next })); saveDiff('uploads', __p, next) }
    },
    removeUpload: id => {
      const next = stateRef.current.uploads.filter(x => x.id !== id)
      { const __p = stateRef.current.uploads; set(s => ({ ...s, uploads: next })); saveDiff('uploads', __p, next) }
    },
    addSheetTemplate: t => {
      const rec: SheetTemplate = { ...t, id: uid('tpl'), createdAt: new Date().toISOString() }
      const next = [...stateRef.current.sheetTemplates, rec]
      { const __p = stateRef.current.sheetTemplates; set(s => ({ ...s, sheetTemplates: next })); saveDiff('sheetTemplates', __p, next) }
    },
    removeSheetTemplate: id => {
      const next = stateRef.current.sheetTemplates.filter(x => x.id !== id)
      { const __p = stateRef.current.sheetTemplates; set(s => ({ ...s, sheetTemplates: next })); saveDiff('sheetTemplates', __p, next) }
    },
    saveGrading: g => {
      const rec = carryResultAt({ ...g, id: uid('gr') }, stateRef.current.gradings)
      set(s => ({ ...s, gradings: [rec, ...s.gradings] }))
      return cloud.upsert(cloud.T.gradings, rec.id, rec)
    },
    upsertGrading: g0 => {
      // ⏱ 문항별 「그 표시가 처음 생긴 시각」을 박는다 — 이어서 채점해도 정복한 유형이 되살아나지 않게 (2026-09-19 리뷰 F1)
      const g = carryResultAt(g0, stateRef.current.gradings)
      const exists = stateRef.current.gradings.some(x => x.id === g.id)
      set(s => ({ ...s, gradings: exists ? s.gradings.map(x => x.id === g.id ? g : x) : [g, ...s.gradings] }))
      return cloud.upsert(cloud.T.gradings, g.id, g)
    },
    saveDailyNote: (n, patch) => {
      const same = (x: DailyNote) => x.studentId === n.studentId && x.date === n.date
      const next = (cur: DailyNote | undefined): DailyNote => patch ? applyRowPatch(cur ?? n, patch) as unknown as DailyNote : n
      set(s => ({ ...s, dailyNotes: [...s.dailyNotes.filter(x => !same(x)), next(s.dailyNotes.find(same))] }))
      if (patch) void cloud.mergeRow(cloud.T.dailyNotes, noteId(n), patch)
      else cloud.upsert(cloud.T.dailyNotes, noteId(n), n)
    },
    setLecturePlan: p => {
      const next = [...stateRef.current.lecturePlans.filter(x => x.id !== p.id), p]
      { const __p = stateRef.current.lecturePlans; set(s => ({ ...s, lecturePlans: next })); saveDiff('lecturePlans', __p, next) }
    },
    removeLecturePlan: id => {
      const next = stateRef.current.lecturePlans.filter(x => x.id !== id)
      { const __p = stateRef.current.lecturePlans; set(s => ({ ...s, lecturePlans: next })); saveDiff('lecturePlans', __p, next) }
    },
    saveBugReport: r => {
      // 보고는 쌓이기만 하면 못 본다 — 클라우드 한곳에 모아 선생님 화면에서 확인·처리한다
      const next = [...stateRef.current.bugReports.filter(x => x.id !== r.id), r].slice(-200)
      { const __p = stateRef.current.bugReports; set(s => ({ ...s, bugReports: next })); saveDiff('bugReports', __p, next) }
    },
    saveSolveFeedback: f => {
      const next = [...stateRef.current.solveFeedbacks.filter(x => x.id !== f.id), f]
      { const __p = stateRef.current.solveFeedbacks; set(s => ({ ...s, solveFeedbacks: next })); saveDiff('solveFeedbacks', __p, next) }
    },
    addBranch: b => {
      const id = uid('br')
      const next = [...stateRef.current.branches, { ...b, id }]
      { const __p = stateRef.current.branches; set(s => ({ ...s, branches: next })); saveDiff('branches', __p, next) }
      return id
    },
    updateBranch: (id, patch) => {
      const next = stateRef.current.branches.map(b => b.id === id ? { ...b, ...patch } : b)
      { const __p = stateRef.current.branches; set(s => ({ ...s, branches: next })); saveDiff('branches', __p, next) }
    },
    removeBranch: id => {
      const next = stateRef.current.branches.filter(b => b.id !== id)
      { const __p = stateRef.current.branches; set(s => ({ ...s, branches: next })); saveDiff('branches', __p, next) }
    },
    setBranches: next => {
      { const __p = stateRef.current.branches; set(s => ({ ...s, branches: next })); saveDiff('branches', __p, next) }
    },
    addTeacher: t => {
      const id = uid('tc')
      const next = [...stateRef.current.teachers, { ...t, id, active: true }]
      { const __p = stateRef.current.teachers; set(s => ({ ...s, teachers: next })); saveDiff('teachers', __p, next) }
      return id
    },
    updateTeacher: (id, patch) => {
      const next = stateRef.current.teachers.map(t => t.id === id ? { ...t, ...patch } : t)
      { const __p = stateRef.current.teachers; set(s => ({ ...s, teachers: next })); saveDiff('teachers', __p, next) }
    },
    removeTeacher: id => {
      const next = stateRef.current.teachers.filter(t => t.id !== id)
      { const __p = stateRef.current.teachers; set(s => ({ ...s, teachers: next })); saveDiff('teachers', __p, next) }
    },
  }

  // dev 전용 콘솔 핸들 — 로컬 검증(두 탭 동시 배정 재현 등)에서 store 를 직접 부를 수 있게.
  // 프로덕션 빌드에서는 DEV 가 false 로 치환돼 이 줄이 통째로 제거된다.
  if (import.meta.env.DEV) (window as unknown as { __store: Store }).__store = store

  return <Ctx.Provider value={store}>{children}</Ctx.Provider>
}

export function useStore(): Store {
  const s = useContext(Ctx)
  if (!s) throw new Error('StoreProvider missing')
  return s
}

/** 가게가 없을 수도 있는 곳(여러 화면에 끼우는 작은 부품)용 — 없으면 null */
export function useStoreMaybe(): Store | null {
  return useContext(Ctx)
}

export function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
}
