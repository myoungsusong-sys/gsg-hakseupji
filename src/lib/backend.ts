import { supabase } from './supabase'
import type { MasteryState } from './mastery'
import type { Retries } from './masteryRetry'
import type { HoedokMap } from './hoedok'
import type { HintTapMap, StudyNoteMap } from './studyHint'
import * as outbox from './outbox'
import type { AssignmentCmd } from './assignmentCmds'
import type {
  AcademyProfile, Assignment, Branch, BugReport, Counsel, DailyConfig, DailyNote, DiffMatrix, Grading, LecturePlan, MyBook, MyList, PointEntry, PointSettlement, Problem, SavedReport, SheetTemplate, SolveFeedback, Student, Teacher, StudentAppConfig, UploadRec, Workbook, WBItem, Worksheet, SchoolExam,
} from '../types'

// 각 컬렉션 ↔ Supabase 테이블 (테이블 = id text + data jsonb)
const T = {
  problems: 'hj_problems',
  worksheets: 'hj_worksheets',
  lists: 'hj_lists',
  workbooks: 'hj_workbooks',
  wbItems: 'hj_wb_items',
  students: 'hj_students',
  gradings: 'hj_gradings',
  dailyNotes: 'hj_daily_notes',
  settings: 'hj_settings',
} as const

const ALL_TABLES = Object.values(T)

export interface CloudData {
  customProblems: Problem[]
  worksheets: Worksheet[]
  myLists: MyList[]
  workbooks: Workbook[]
  wbItems: WBItem[]
  students: Student[]
  gradings: Grading[]
  dailyNotes: DailyNote[]
  favorites: string[]
  diffMatrix: DiffMatrix | null
  assignments: Assignment[]                    // 학습지 출제 (settings 'assignments')
  dailyConfigs: Record<string, DailyConfig>    // 오늘의 학습 설정 (settings 'dailyConfigs', 키=studentId)
  dailyBooks: Record<string, string>           // 기본과제 학생별 수학 과정 지정 (settings 'dailyBooks', 키=studentId → 과정 id)
  counsels: Counsel[]                          // 🗓 주간 상담 (settings 'counsels')
  studentAppConfig: StudentAppConfig | null    // 학생앱 공개 설정 (settings 'studentAppConfig')
  klassOrder: string[]                         // 반 표시 순서 (settings 'klassOrder')
  academyProfile: AcademyProfile | null        // 마이페이지 내 정보 (settings 'academyProfile')
  savedReports: SavedReport[]                  // 저장된 보고서 목록 (settings 'savedReports')
  myBooks: MyBook[]                            // 내 교재 (settings 'myBooks')
  uploads: UploadRec[]                         // 파일 업로드 대기 목록 (settings 'uploads')
  sheetTemplates: SheetTemplate[]              // 사용자 디자인 템플릿 (settings 'sheetTemplates')
  lecturePlans: LecturePlan[]                  // 강의 진도표 (settings 'lecturePlans')
  solveFeedbacks: SolveFeedback[]              // 학생 풀이 AI 피드백 (settings 'solveFeedbacks')
  teachers: Teacher[]                         // 강사 (settings 'teachers')
  branches: Branch[]                           // 지점 (settings 'branches') — 당진·내포 등
  lectureLog: Record<string, string>           // 강의 출제·시청 기록 (settings 'lectureLog', 키=`a|학생|과정|강의id` 출제 · `w|학생|과정|강의id` 시청)
  ttChecks: Record<string, true>               // 시간표 블록 완료 체크 (settings 'ttChecks', 키=`학생|날짜|블록idx`)
  reviewChecks: Record<string, true>           // 🏫 학교 복습 체크 (settings 'reviewChecks', 키=`학생|날짜|과목|solve|wrong`)
  routineChecks: Record<string, true>          // ✅ 선생님 하루 루틴 체크 (settings 'routineChecks', 키=`강사키|날짜|항목id`)
  schoolExams: SchoolExam[]                    // 🏫 학교 시험 일정 (settings 'schoolExams')
  masteries: Record<string, MasteryState>      // 🪜 유형 마스터 진행상태 (settings 'masteries', 키=`학생id|유형id`)
  studyHintTaps: HintTapMap                    // 💡 틀린 문항 «힌트 보기» 누른 횟수 (settings 'studyHintTaps', 키=`학생id|문항id`, lib/studyHint.ts)
  studyNotes: StudyNoteMap                     // ✏️ «다음에 볼 점 한 줄» (settings 'studyNotes', 키=`학생id|문항id`)
  masteryHoedok: HoedokMap                     // 📒 «틀린 것만 다시 풀기» 회독 (settings 'masteryHoedok', 키=`학생id|문항id`, lib/hoedok.ts)
  masteryRetries: Retries                      // 🔁 지난 시간 틀린 문제 다시 풀기 (settings 'masteryRetries', 키=`학생id|날짜`, lib/masteryRetry.ts)
  schoolBooks: Record<string, Record<string, string>>  // 🏫 학교별 교과서 (settings 'schoolBooks', 키=학교명 → 과목 → 교과서)
  pointEntries: PointEntry[]                   // 포인트 수동/학부모 항목 (settings 'pointEntries')
  pointSettlements: PointSettlement[]
  bugReports: BugReport[]                      // 🛠 AI 점검 오류 보고 (settings 'bugReports')          // 월말 정산 스냅샷 (settings 'pointSettlements')
}

export function noteId(n: DailyNote): string {
  return `${n.studentId}_${n.date}`
}

// Supabase REST는 한 번에 최대 1000행만 반환 → range로 전량 페이지네이션
//
// 🔴 id 까지 같이 읽는다. 아직 클라우드에 못 올린 대기분(outbox)을 이 위에 덮어씌워야
//    하는데, 그러려면 행마다 id 가 필요하다. 덮어씌우지 않으면 저장 못 한 채점이
//    다른 기기의 저장 한 번에 화면에서 지워진다 (자세한 사정은 lib/outbox.ts 머리말).
/**
 * 한 테이블을 통째로 읽는다.
 *
 * 🔴 **실패를 반드시 알린다** (2026-08-21, 김준우 채점내역 유실).
 *    예전에는 페이지 읽기가 실패하면 `break` 하고 **그때까지 받은 것만** 돌려줬다.
 *    호출부는 그게 전부인 줄 알고 state·localStorage 를 덮어썼고,
 *    **멀쩡히 저장돼 있던 채점이 화면에서 통째로 사라졌다.**
 *    (2쪽째가 실패하면 앞 1,000행만 남는 «조용한 잘림»도 같은 사고다.)
 *    → ok:false 면 호출부는 **그 표를 건드리지 않는다.**
 *
 * 🔴 hj_gradings 행에는 학생 풀이 이미지(base64)가 들어 있어 1,000행을 한 번에 받으면
 *    응답이 수십 MB가 되어 실패하기 쉽다. 그 표만 페이지를 잘게 나눈다.
 */
const PAGE_OF: Record<string, number> = { [T.gradings]: 200 }

async function rows(table: string, onlyStudent?: string | null): Promise<{ rows: { id: string; data: unknown }[]; ok: boolean }> {
  if (!supabase) return { rows: [], ok: true }
  const startedAt = Date.now()   // 이 뒤에 확정된 내 쓰기는 결과 위에 다시 덮는다 (outbox.applyTo)
  const PAGE = PAGE_OF[table] ?? 1000
  const out: { id: string; data: unknown }[] = []
  for (let from = 0; ; from += PAGE) {
    let q = supabase.from(table).select('id, data').range(from, from + PAGE - 1)
    // 설정 테이블의 실시간 스냅샷(live_*)·풀이 녹화(replay_*) 행은 크고(이미지·이벤트 로그)
    // 부팅에 불필요하다 — 전용 API(lib/live.ts·lib/replay.ts)로만 읽으므로 부팅 로드에서 제외
    // 🔴 qna_*(문제 질문함)·wcfg_*(질문 워커 설정)도 뺀다 (2026-09-22). 빠져 있어서 학생앱을 켤 때마다
    //    «모든 학생의 질문»(이름·질문·사진 주소·학생 맥락)을 같이 받고 있었다 — 개인정보이자 egress.
    //    질문함은 lib/qna.ts 가 «본인 것만 + limit» 으로 따로 읽는다.
    // 🔴 2026-10-01 실측: 앱을 열 때 받는 9.1MB 중 8.66MB(95%)가 채점 표(11,610건·67명)였다.
    //    학생 화면은 본인 채점만 쓴다 → 학생 기기는 본인 것만 받는다(중앙값 89KB).
    if (table === T.gradings && onlyStudent) q = q.eq('data->>studentId', onlyStudent)
    if (table === T.settings) q = q.not('id', 'like', 'live_%').not('id', 'like', 'replay_%').not('id', 'like', 'rubric_%')
      .not('id', 'like', 'qna_%').not('id', 'like', 'wcfg_%').not('id', 'like', 'wrong_%').not('id', 'like', 'prog_%')
    const { data, error } = await q
    if (error) {
      console.warn('[load 실패]', table, error.message, `— ${out.length}행까지 받음. 이 표는 갱신하지 않는다.`)
      return { rows: [], ok: false }
    }
    const batch = data ?? []
    out.push(...batch.map((r: { id: string; data: unknown }) => ({ id: r.id, data: r.data })))
    if (batch.length < PAGE) break
  }
  return { rows: outbox.applyTo(table, out, startedAt), ok: true }
}

// 설정 테이블에서 실시간으로 다시 읽지 않는 행 — 전용 API 가 따로 읽는다(위 rows 의 제외 목록과 같다)
const SKIP_SETTING = /^(live_|replay_|rubric_|qna_|wcfg_|wrong_|prog_)/   // wrong_ = 선생님앱 «틀린 문제» 피드(2026-10-19) · prog_ = «실시간 풀이 현황»(2026-10-21)

// ── 🔴 바뀐 줄만 다시 받기 (2026-10-01 「학습지앱이 중간에 먹통」) ─────────────────
// 예전에는 어느 기기에서든 무엇 하나 저장되면 **접속한 모든 기기가 9개 표 전체를** 다시 받았다.
// 수업 중에는 학생이 한 문제 저장할 때마다 → 반 전체 태블릿이 다른 학생 풀이 사진까지 든
// 채점 표 전체를 다시 받고(10초에 한 번씩), 화면 전체를 다시 그리고, 그걸 통째로 기기에 저장했다.
// → 실시간 알림에 실려 오는 (표, id) 로 **그 줄만** 다시 읽어 끼워 넣는다.
//   표 전체 다시 받기는 앱을 열 때 · 실시간 연결이 끊겼다 이어질 때 · 실패했을 때만.
//   (updated_at 으로 «언제 이후 바뀐 것» 을 묻는 방식은 쓰지 않는다 — updated_at 은 각 기기 시계로
//    찍히는데 태블릿 시계가 몇 분씩 틀린 경우가 있어 바뀐 줄을 조용히 놓친다)

/** 표 이름 → 화면 상태 칸 */
export const FIELD_OF: Record<string, keyof CloudData> = {
  [T.problems]: 'customProblems', [T.worksheets]: 'worksheets', [T.lists]: 'myLists',
  [T.workbooks]: 'workbooks', [T.wbItems]: 'wbItems', [T.students]: 'students',
  [T.gradings]: 'gradings', [T.dailyNotes]: 'dailyNotes',
}

/** 설정 행 id → 없을 때의 값 (loadAll 의 settingsMap 기본값과 같다) */
const SETTING_DEFAULT: Partial<Record<keyof CloudData, unknown>> = {
  favorites: [], diffMatrix: null, assignments: [], dailyConfigs: {}, dailyBooks: {}, counsels: [],
  studentAppConfig: null, klassOrder: [], academyProfile: null, savedReports: [], myBooks: [], uploads: [],
  sheetTemplates: [], lecturePlans: [], solveFeedbacks: [], bugReports: [], teachers: [], branches: [],
  lectureLog: {}, ttChecks: {}, reviewChecks: {}, routineChecks: {}, schoolExams: [], masteries: {}, masteryRetries: {}, masteryHoedok: {}, studyHintTaps: {}, studyNotes: {}, schoolBooks: {},
  pointEntries: [], pointSettlements: [],
}

/** 일부만 바뀐 클라우드 자료. rows: 표마다 새로 온 줄(data)·사라진 id. settings: 바뀐 설정 칸만 */
export interface CloudPatch {
  rows: Partial<Record<keyof CloudData, { up: unknown[]; gone: string[] }>>
  settings: Partial<CloudData>
}

function addSettingRows(patch: CloudPatch, got: { id: string; data: unknown }[], asked?: Set<string>) {
  const seen = new Set<string>()
  for (const r of got) {
    seen.add(r.id)
    const k = r.id as keyof CloudData
    if (!(k in SETTING_DEFAULT)) continue
    const d = r.data as { __id?: string; value?: unknown } | null
    ;(patch.settings as Record<string, unknown>)[k] = (d && d.__id ? d.value : undefined) ?? SETTING_DEFAULT[k]
  }
  // 물어봤는데 안 온 행 = 지워졌다 → 기본값 (loadAll 이 그 행이 없을 때 주는 값과 같다)
  if (asked) for (const id of asked) {
    const k = id as keyof CloudData
    if (!seen.has(id) && k in SETTING_DEFAULT) (patch.settings as Record<string, unknown>)[k] = SETTING_DEFAULT[k]
  }
}

/** 지정한 줄들만 다시 읽는다. 하나라도 실패하면 null — 호출부는 표 전체 다시 받기로 넘어간다. */
export async function loadChanged(changed: Map<string, Set<string>>): Promise<CloudPatch | null> {
  if (!supabase) return null
  const patch: CloudPatch = { rows: {}, settings: {} }
  for (const [table, idSet] of changed) {
    const ids = [...idSet].filter(id => !(table === T.settings && SKIP_SETTING.test(id)))
    if (!ids.length) continue
    const startedAt = Date.now()
    const got: { id: string; data: unknown }[] = []
    for (let i = 0; i < ids.length; i += 100) {
      const { data, error } = await supabase.from(table).select('id, data').in('id', ids.slice(i, i + 100))
      if (error) { console.warn('[부분 갱신 실패]', table, error.message); return null }
      for (const r of (data ?? []) as { id: string; data: unknown }[]) got.push({ id: r.id, data: r.data })
    }
    const asked = new Set(ids)
    const rowsNow = outbox.applyTo(table, got, startedAt, asked)
    if (table === T.settings) { addSettingRows(patch, rowsNow, asked); continue }
    const field = FIELD_OF[table]
    if (!field) continue
    const present = new Set(rowsNow.map(r => r.id))
    patch.rows[field] = { up: rowsNow.map(r => r.data), gone: ids.filter(id => !present.has(id)) }
  }
  return patch
}

/** 학생 명부만 읽는다 — 학생 기기가 «나»를 알아야 채점을 본인 것만 받을 수 있다(첫 실행·기기 백업이 없을 때) */
export async function loadStudentsOnly(): Promise<Student[] | null> {
  const r = await rows(T.students)
  return r.ok ? r.rows.map(x => x.data as Student) : null
}

/** 실시간 알림 한 건 — 어느 표의 어느 줄이 바뀌었나. studentId 는 채점 줄일 때 알림에 실려 온 값(없을 수 있다) */
export interface RowChange { table: string; id: string | null; studentId?: string }

/** 읽기에 실패한 테이블 목록 — 호출부(store)는 여기 든 표를 **덮어쓰지 않는다.** */
export type LoadFail = Partial<Record<
  'customProblems' | 'worksheets' | 'myLists' | 'workbooks' | 'wbItems' |
  'students' | 'gradings' | 'dailyNotes' | 'settings', true>>

/** gradingsOf: 학생 기기면 그 학생 id — 채점 표는 그 학생 것만 읽는다(없으면 전부) */
export async function loadAll(opts?: { gradingsOf?: string | null }): Promise<(CloudData & { __failed: LoadFail }) | null> {
  if (!supabase) return null
  const raw = await Promise.all(ALL_TABLES.map(t => rows(t, opts?.gradingsOf)))
  const [problems, worksheets, lists, workbooks, wbItems, students, gradings, dailyNotes, settings] =
    raw.map(rs => rs.rows.map(r => r.data as any))
  // 어느 표가 실패했나 — ALL_TABLES 순서와 아래 이름 순서가 같아야 한다
  const NAMES = ['customProblems', 'worksheets', 'myLists', 'workbooks', 'wbItems',
    'students', 'gradings', 'dailyNotes', 'settings'] as const
  const __failed: LoadFail = {}
  raw.forEach((r, i) => { if (!r.ok && NAMES[i]) __failed[NAMES[i]] = true })
  const settingsMap = new Map<string, any>()
  for (const s of settings) if (s && s.__id) settingsMap.set(s.__id, s.value)
  return {
    customProblems: problems as Problem[],
    worksheets: worksheets as Worksheet[],
    myLists: lists as MyList[],
    workbooks: workbooks as Workbook[],
    wbItems: wbItems as WBItem[],
    students: students as Student[],
    gradings: gradings as Grading[],
    dailyNotes: dailyNotes as DailyNote[],
    favorites: (settingsMap.get('favorites') as string[]) ?? [],
    diffMatrix: (settingsMap.get('diffMatrix') as DiffMatrix) ?? null,
    assignments: (settingsMap.get('assignments') as Assignment[]) ?? [],
    dailyConfigs: (settingsMap.get('dailyConfigs') as Record<string, DailyConfig>) ?? {},
    dailyBooks: (settingsMap.get('dailyBooks') as Record<string, string>) ?? {},
    counsels: (settingsMap.get('counsels') as Counsel[]) ?? [],
    studentAppConfig: (settingsMap.get('studentAppConfig') as StudentAppConfig) ?? null,
    klassOrder: (settingsMap.get('klassOrder') as string[]) ?? [],
    academyProfile: (settingsMap.get('academyProfile') as AcademyProfile) ?? null,
    savedReports: (settingsMap.get('savedReports') as SavedReport[]) ?? [],
    myBooks: (settingsMap.get('myBooks') as MyBook[]) ?? [],
    uploads: (settingsMap.get('uploads') as UploadRec[]) ?? [],
    sheetTemplates: (settingsMap.get('sheetTemplates') as SheetTemplate[]) ?? [],
    lecturePlans: (settingsMap.get('lecturePlans') as LecturePlan[]) ?? [],
    solveFeedbacks: (settingsMap.get('solveFeedbacks') as SolveFeedback[]) ?? [],
    bugReports: (settingsMap.get('bugReports') as BugReport[]) ?? [],
    teachers: (settingsMap.get('teachers') as Teacher[]) ?? [],
    branches: (settingsMap.get('branches') as Branch[]) ?? [],
    lectureLog: (settingsMap.get('lectureLog') as Record<string, string>) ?? {},
    ttChecks: (settingsMap.get('ttChecks') as Record<string, true>) ?? {},
    reviewChecks: (settingsMap.get('reviewChecks') as Record<string, true>) ?? {},
    routineChecks: (settingsMap.get('routineChecks') as Record<string, true>) ?? {},
    schoolExams: (settingsMap.get('schoolExams') as SchoolExam[]) ?? [],
    masteries: (settingsMap.get('masteries') as CloudData['masteries']) ?? {},
    masteryRetries: (settingsMap.get('masteryRetries') as CloudData['masteryRetries']) ?? {},
    masteryHoedok: (settingsMap.get('masteryHoedok') as CloudData['masteryHoedok']) ?? {},
    studyHintTaps: (settingsMap.get('studyHintTaps') as CloudData['studyHintTaps']) ?? {},
    studyNotes: (settingsMap.get('studyNotes') as CloudData['studyNotes']) ?? {},
    schoolBooks: (settingsMap.get('schoolBooks') as CloudData['schoolBooks']) ?? {},
    pointEntries: (settingsMap.get('pointEntries') as PointEntry[]) ?? [],
    pointSettlements: (settingsMap.get('pointSettlements') as PointSettlement[]) ?? [],
    __failed,
  }
}

export const cloud = {
  on: !!supabase,
  // 🔴 아래 쓰기들은 실패해도 조용히 지나가지 않는다. 못 올린 것은 outbox 에 남아
  //    될 때까지 재시도되고, 그때까지 loadAll() 결과 위에 덮어씌워져 화면에서도 안 사라진다.
  //    반환값 true = 저장이 끝났다. 화면이 「저장됨」이라고 말하려면 이 값을 봐야 한다.
  //    ⚠️ 클라우드 설정이 아예 없는 로컬 단독 모드(supabase=null)에서는 localStorage 저장이
  //       곧 완료다 — 올릴 곳이 없으므로 true. 여기서 false 를 주면 멀쩡한 저장마다
  //       「아직 안 올라감」이 뜨는 오탐이 된다.
  async upsert(table: string, id: string, data: unknown): Promise<boolean> {
    if (!supabase) return true
    return outbox.write({ kind: 'upsert', table, id, data, at: new Date().toISOString() })
  },
  async upsertMany(table: string, items: { id: string; data: unknown }[]): Promise<boolean> {
    if (!supabase || items.length === 0) return true
    const now = new Date().toISOString()
    const CHUNK = 500
    let ok = true
    for (let i = 0; i < items.length; i += CHUNK) {
      const batch = items.slice(i, i + CHUNK).map(x => ({ id: x.id, data: x.data, updated_at: now }))
      const { error } = await supabase.from(table).upsert(batch)
      if (error) {
        console.warn('upsertMany', table, error.message)
        // 뭉치 전송이 막히면 낱개로 큐에 넣어 둔다 — 이관·일괄 저장이 통째로 사라지지 않게
        ok = false
        for (const x of items.slice(i, i + CHUNK))
          void outbox.write({ kind: 'upsert', table, id: x.id, data: x.data, at: now })
      }
    }
    return ok
  },
  async del(table: string, id: string): Promise<boolean> {
    if (!supabase) return true
    return outbox.write({ kind: 'del', table, id, at: new Date().toISOString() })
  },
  async setSetting(key: string, value: unknown): Promise<boolean> {
    if (!supabase) return true
    return outbox.write({ kind: 'upsert', table: T.settings, id: key, data: { __id: key, value }, at: new Date().toISOString() })
  },
  // 🔴 학생별 칸이 한 행에 모인 객체 설정(masteries·ttChecks·reviewChecks·routineChecks)은 바꾼 칸만 —
  //    서버 최신에 병합(CAS)해 저장한다. 통째로 쓰면 동시에 쓰는 학생끼리 서로를 지운다 (outbox kmerge).
  async mergeSettingKeys(key: string, set: Record<string, unknown>, del: string[] = []): Promise<boolean> {
    if (!supabase) return true
    return outbox.writeKeyMerge(T.settings, key, set, del)
  },
  // 🔴 배정(assignments)만은 setSetting(통짜 배열, 마지막 쓰기가 이김)을 쓰면 안 된다 —
  //    두 기기가 동시에 배정하면 한쪽이 통째로 사라진다(2026-08-15 강리원 배정 유실).
  //    명령을 넘기면 서버 최신에 병합(CAS)해 저장한다. 자세한 사정은 lib/assignmentCmds.ts.
  async assignmentOps(cmds: AssignmentCmd[]): Promise<boolean> {
    if (!supabase) return true
    return outbox.writeAssignmentOps(cmds)
  },
  T,
  // 최초 진입 시 클라우드가 비어 있으면 로컬 데이터를 밀어 올림
  async seedIfEmpty(local: CloudData) {
    if (!supabase) return
    const put = (table: string, arr: { id?: string }[], idOf?: (x: any) => string) =>
      Promise.all(arr.map(o => this.upsert(table, idOf ? idOf(o) : (o as { id: string }).id, o)))
    await Promise.all([
      put(T.problems, local.customProblems),
      put(T.worksheets, local.worksheets),
      put(T.lists, local.myLists),
      put(T.workbooks, local.workbooks),
      put(T.wbItems, local.wbItems),
      put(T.students, local.students),
      put(T.gradings, local.gradings),
      put(T.dailyNotes, local.dailyNotes as any[], (n: DailyNote) => noteId(n)),
      this.setSetting('favorites', local.favorites),
      local.diffMatrix ? this.setSetting('diffMatrix', local.diffMatrix) : Promise.resolve(),
      local.assignments.length ? this.setSetting('assignments', local.assignments) : Promise.resolve(),
      Object.keys(local.dailyConfigs).length ? this.setSetting('dailyConfigs', local.dailyConfigs) : Promise.resolve(),
      Object.keys(local.dailyBooks).length ? this.setSetting('dailyBooks', local.dailyBooks) : Promise.resolve(),
      local.counsels.length ? this.setSetting('counsels', local.counsels) : Promise.resolve(),
      local.studentAppConfig ? this.setSetting('studentAppConfig', local.studentAppConfig) : Promise.resolve(),
      local.klassOrder.length ? this.setSetting('klassOrder', local.klassOrder) : Promise.resolve(),
      local.academyProfile ? this.setSetting('academyProfile', local.academyProfile) : Promise.resolve(),
      local.savedReports.length ? this.setSetting('savedReports', local.savedReports) : Promise.resolve(),
      local.myBooks.length ? this.setSetting('myBooks', local.myBooks) : Promise.resolve(),
      local.uploads.length ? this.setSetting('uploads', local.uploads) : Promise.resolve(),
      local.sheetTemplates.length ? this.setSetting('sheetTemplates', local.sheetTemplates) : Promise.resolve(),
      local.lecturePlans.length ? this.setSetting('lecturePlans', local.lecturePlans) : Promise.resolve(),
      local.solveFeedbacks.length ? this.setSetting('solveFeedbacks', local.solveFeedbacks) : Promise.resolve(),
      local.bugReports.length ? this.setSetting('bugReports', local.bugReports) : Promise.resolve(),
      local.teachers.length ? this.setSetting('teachers', local.teachers) : Promise.resolve(),
      local.branches.length ? this.setSetting('branches', local.branches) : Promise.resolve(),
      Object.keys(local.lectureLog ?? {}).length ? this.setSetting('lectureLog', local.lectureLog) : Promise.resolve(),
      Object.keys(local.ttChecks ?? {}).length ? this.setSetting('ttChecks', local.ttChecks) : Promise.resolve(),
      Object.keys(local.reviewChecks ?? {}).length ? this.setSetting('reviewChecks', local.reviewChecks) : Promise.resolve(),
      Object.keys(local.routineChecks ?? {}).length ? this.setSetting('routineChecks', local.routineChecks) : Promise.resolve(),
      (local.schoolExams ?? []).length ? this.setSetting('schoolExams', local.schoolExams) : Promise.resolve(),
      Object.keys(local.masteries ?? {}).length ? this.setSetting('masteries', local.masteries) : Promise.resolve(),
      Object.keys(local.masteryRetries ?? {}).length ? this.setSetting('masteryRetries', local.masteryRetries) : Promise.resolve(),
      Object.keys(local.masteryHoedok ?? {}).length ? this.setSetting('masteryHoedok', local.masteryHoedok) : Promise.resolve(),
      Object.keys(local.studyHintTaps ?? {}).length ? this.setSetting('studyHintTaps', local.studyHintTaps) : Promise.resolve(),
      Object.keys(local.studyNotes ?? {}).length ? this.setSetting('studyNotes', local.studyNotes) : Promise.resolve(),
      Object.keys(local.schoolBooks ?? {}).length ? this.setSetting('schoolBooks', local.schoolBooks) : Promise.resolve(),
      (local.pointEntries ?? []).length ? this.setSetting('pointEntries', local.pointEntries) : Promise.resolve(),
      (local.pointSettlements ?? []).length ? this.setSetting('pointSettlements', local.pointSettlements) : Promise.resolve(),
    ])
  },
  // 다른 기기의 변경을 실시간 수신 → onChange(전체 리로드)
  // ⚠️ 실시간 풀이 스냅샷(live_*)·풀이 녹화(replay_*)는 초 단위로 upsert되므로
  //    앱 전체 리로드를 유발하지 않도록 무시한다 (전용 폴링/조회로만 읽는다).
  // 🔴 2026-10-01: 알림마다 «어느 표의 어느 줄»인지 넘긴다 — 받는 쪽(store)이 그 줄만 다시 읽는다.
  subscribe(onChange: (c: RowChange) => void, onResync?: () => void, onSubscribed?: () => void) {
    const sb = supabase
    if (!sb) return () => {}
    const ch = sb.channel('hj-sync')
    for (const t of ALL_TABLES)
      ch.on('postgres_changes', { event: '*', schema: 'public', table: t }, (payload: any) => {
        const id = payload?.new?.id ?? payload?.old?.id
        // qna_* (문제 질문함)도 같은 이유로 무시한다 — 질문/해설이 오갈 때마다 전 기기가
        // 9개 테이블을 다시 받으면 egress 가 터진다(2026-09-02 실사고). 질문함은 자체 폴링으로 읽는다.
        if (t === T.settings && typeof id === 'string' && SKIP_SETTING.test(id)) return
        const sid = payload?.new?.data?.studentId
        onChange({ table: t, id: typeof id === 'string' ? id : null, studentId: typeof sid === 'string' ? sid : undefined })
      })
    // onSubscribed(처음 붙음) · onResync(끊겼다가 다시 붙음 — 그 사이 알림을 놓쳤을 수 있다)
    let joined = false
    ch.subscribe((status: string) => {
      if (status !== 'SUBSCRIBED') return
      if (joined) onResync?.(); else onSubscribed?.()
      joined = true
    })
    return () => { sb.removeChannel(ch) }
  },
}
