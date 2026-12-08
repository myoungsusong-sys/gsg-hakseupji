export type Kind = '객관식' | '주관식'

export type Diff = 1 | 2 | 3 | 4 | 5

export const DIFFS: Diff[] = [1, 2, 3, 4, 5]

export const DIFF_LABEL: Record<Diff, string> = {
  1: '하', 2: '중하', 3: '중', 4: '상', 5: '최상',
}

export const DIFF_COLOR: Record<Diff, string> = {
  1: 'bg-stone-200 text-stone-700',
  2: 'bg-pine-soft text-pine-dark',
  3: 'bg-amber-soft text-amber',
  4: 'bg-orange-100 text-clay',
  5: 'bg-red-100 text-red-800',
}

// 난이도 비율 매트릭스: 선택한 난이도 → [하,중하,중,상,최상] 출제 비율(합 100)
export type DiffMatrix = Record<Diff, [number, number, number, number, number]>

export const DEFAULT_DIFF_MATRIX: DiffMatrix = {
  1: [40, 40, 20, 0, 0],
  2: [20, 40, 30, 10, 0],
  3: [5, 30, 30, 25, 10],
  4: [0, 20, 30, 30, 20],
  5: [0, 0, 30, 30, 40],
}

export interface Problem {
  id: string
  typeId: string
  kind: Kind
  diff: Diff
  body: string
  choices?: string[]
  answer: string
  solution: string
  source: string
  twinGroup?: string     // 같은 템플릿(숫자 변형) 그룹
  isNew?: boolean        // 신경향
  correctRate?: number   // 정답률(%) — 출제 데이터가 쌓이면 채워짐
  selfGrade?: boolean    // ✍️ 서술형 — 기계가 채점 못 한다. 학생이 정답을 보고 스스로 ○/✕ 표시.
  noAnswer?: boolean     // 🚫 정답도 해설도 없다 — 앱이 알아서 고르는 출제(오답학습지·기본과제·승강제·내신 대비…)에서 뺀다 (lib/pickable.ts)
                         //    (이미지 정답 문항과 같은 흐름. 안 켜면 문장 답이 전부 오답 처리된다)
  book?: string          // 📗 이 문항이 매여 있는 교과서 (예: '동아(윤정미)'). 영어 내신 문항은
                         //    그 교과서 본문이 지문이라 학생 교과서와 맞아야 한다 (data/engBooks.ts)
  unit?: string          // 📗 교과서 과(단원) — 예 '6과'. 영어 exam4you 문항은 원본 PDF(교과서→과→예상문제)와 대조해 되살렸다(2026-09-29)
  groupMain?: string    // ✍️ 서술형 묶음 — 본문제 id. 하위문제 (1)(2)(3) 가 이 값을 가진다 (2026-11-07). 본문제는 자기 id.
  set?: string          // 📘 지문 세트 id — 같은 제시문에 붙은 국어 문항 묶음 (예 'kor-m12-bis-pym-u0m1s0-p1')
  imageUrl?: string      // 이미지 기반 문제(기출 크롭). 있으면 body/choices 대신 이미지 렌더
  videoUrl?: string      // 문항별 풀이영상 (HLS m3u8)
  subtitleUrl?: string   // 풀이영상 자막 (vtt)
  custom?: boolean
}

export type LayoutMode = 'basic' | 'split2' | 'split4' | 'split6' | 'split8' | 'split10' | 'split12' | 'split14' | 'split16' | 'big'

export const LAYOUT_LABEL: Record<LayoutMode, string> = {
  basic: '기본', split2: '2분할', split4: '4분할', split6: '6분할',
  split8: '8분할', split10: '10분할', split12: '12분할', split14: '14분할', split16: '16분할',
  big: '초등 확대',
}

/** 분할 조판의 칸 짜임 — per: 한 쪽 문항 수 · rows: 줄 수 · two: 2단 여부 · scale: 문항 확대 배율(초등 확대) */
export function splitSpec(layout: LayoutMode): { per: number; rows: number; two: boolean; scale: number } {
  if (layout === 'split2') return { per: 2, rows: 2, two: false, scale: 1 }
  if (layout === 'big') return { per: 3, rows: 3, two: false, scale: 1.45 }   // 한 단에 세 문제, 글씨 1.45배
  const n = Number(layout.replace('split', '')) || 4
  return { per: n, rows: n / 2, two: true, scale: 1 }
}

// 문항 간 세로 간격(mm) — spacing 1~5 → 인덱스 spacing-1.
// 기본(3) = 23.4mm: 매쓰플랫 실물 PDF 실측치(문항 이미지 bottom → 다음 번호 top 66.4pt).
export const SPACING_MM = [14, 18, 23.4, 28, 34, 40] as const
export function spacingMmOf(spacing: number): number {
  return SPACING_MM[spacing - 1] ?? 23.4
}

export interface SheetOptions {
  layout: LayoutMode
  spacing: 1 | 2 | 3 | 4 | 5        // 문제 간격 (좁게~넓게)
  showTypeName: boolean              // 문제 위 유형명 캡션
  showDiff: boolean                  // 난이도 캡션
  showCorrectRate: boolean           // 정답률 캡션
  showNew: boolean                   // 신경향 라벨
  wrongNoteArea: boolean             // 오답 노트 영역(기본 분할)
  solutionWithBody: boolean          // 해설지에 문제 포함
  showDate: boolean
  customDate: string | null          // null이면 생성일
  autoGrade?: boolean                // 자동채점 학습지 (수업>학습지 탭에서 답 입력 채점)
  showRelated?: boolean              // 연관 문항 정보 (같은 쌍둥이 그룹 문항 번호 캡션)
  conceptPlacement?: 'front' | 'unit'  // 개념 정리 배치: 맨 앞(기본) / 각 단원 앞
  cover?: boolean                    // 표지 쪽 — 문제지 맨 앞에 표지 한 장(학원 로고·제목·범위·이름 칸)
  showQr?: boolean                   // 머리말 QR(찍으면 답 입력·채점 화면) — 없으면 켬
}

export const DEFAULT_SHEET_OPTIONS: SheetOptions = {
  layout: 'basic', spacing: 3, showTypeName: true, showDiff: true,
  showCorrectRate: false, showNew: true,
  // showDate 기본 false — 매쓰플랫 원본 메타줄은 `N문제 | 출제자  이름 ___` 로 날짜가 없다 (실측 2026-08-06)
  wrongNoteArea: false, solutionWithBody: false, showDate: false, customDate: null,
  autoGrade: true,
}

export interface Worksheet {
  id: string
  title: string
  author: string
  grade: string
  subject?: '수학' | '과학' | '사회' | '도덕' | '역사' | '영어' | '국어'   // 출제 과목 (없으면 레거시 = 수학). 헤더 과목 스위처 목록 필터용
  tags: string[]
  theme: ThemeKey
  problemIds: string[]
  conceptIds: string[]               // 삽입한 개념 정리 블록
  options: SheetOptions
  listIds: string[]                  // 마이 리스트 소속
  createdAt: string
  deletedAt: string | null
  // 보충학습 회차 체인 (학생앱 오답학습·심화학습 — 없으면 일반 학습지)
  supplement?: { kind: '오답학습' | '심화학습'; sourceWsId: string; round: number }
  studentHidden?: boolean            // 학생앱 비공개 (일괄 액션바 토글)
}

export interface MyList {
  id: string
  name: string
  createdAt: string
}

// 내 교재 — 학습지들을 교재 단위로 묶은 것 (교재 > 내 교재 / ⋮ 동일 옵션으로 교재 만들기)
export interface MyBook {
  id: string
  title: string
  grade: string
  worksheetIds: string[]
  createdAt: string
}

// 파일 업로드 대기 목록 (나의 DB 업로더·학습지 업로드 화면) —
// 파일 원본은 브라우저에 저장하지 않고 메타만 기록. 변환(전사)은 Claude 수동 파이프라인.
export interface UploadRec {
  id: string
  name: string           // 파일명
  size: number           // bytes
  fileKind: 'pdf' | 'image'
  purpose: '문제' | '학습지'
  uploadedAt: string     // ISO
  status: '변환 대기' | '등록 완료'
  grade?: string
}

// 사용자 저장 학습지 디자인 템플릿 (STEP3 [+ 템플릿 추가])
export interface SheetTemplate {
  id: string
  name: string
  opts: SheetOptions
  theme: ThemeKey
  createdAt: string
}

// ── 오답 드릴 루프 ────────────────────────────────
// 시중문제집: 문제 원문은 저장하지 않는다. 채점·유형 진단용 정답표만.
export interface Workbook {
  id: string
  subject?: '수학' | '과학' | '사회' | '도덕' | '역사' | '영어' | '국어'   // 과목 (없으면 course로 유도, 그래도 없으면 수학)
  name: string          // 예: 쎈 중등수학 1(상)
  publisher: string     // 예: 좋은책신사고
  grade: string
  matchKey?: string     // 시중교재·교과서 매칭표 키 → 문항·유형이 자동 파생됨 (문항은 저장하지 않음)
  course?: string       // 교과서 등 grade→과정 매핑이 애매한 교재의 명시적 wb-match/풀 과정키
  studentId?: string    // 배정된 학생 (없으면 공용 라이브러리 — 채점판엔 학생 배정분만 표시)
}

export interface WBItem {
  id: string
  workbookId: string
  page: number
  no: number            // 문항 순번 (정렬용)
  label?: string        // 표시용 원문항번호 (예: "1.(1)") — 없으면 no 사용
  typeId: string        // 우리 유형 트리에 매핑 (= 매쓰플랫 conceptId)
  kind: Kind
  answer: string        // 채점 기준 (예: ③ 또는 12) — 매칭 교재는 빈값(OX채점)
  diff?: Diff
}

// 지점 — 당진·내포처럼 학생·반을 나눠 운영하는 단위 (2026-08-12 명수쌤 "지점이 여러 곳이야").
//
// 🔴 설계 원칙 3가지. 바꾸기 전에 반드시 읽을 것.
//  ① **학생에만 branchId 를 단다.** 채점·학습지·포인트·시간표는 전부 studentId 경유라
//     학생 하나만 붙이면 지점이 파생으로 결정된다 — 기록 마이그레이션 0건.
//  ② **id 로 저장한다(이름 아님).** 반(klass)이 자유 텍스트라서 이름을 바꿀 때마다 학생
//     레코드를 전수 갱신해야 하는 아픔(Students.tsx KlassEditor)을 반복하지 않는다.
//  ③ **hj_settings 의 'branches' 키 하나**에 배열로 산다(teachers·klassOrder 와 같은 방식).
//     새 테이블을 만들면 RLS·구독·마이그레이션이 전부 따라온다. 지점은 많아야 몇 개다.
//     ⚠️ AcademyProfile 안에 넣지 말 것 — MyPage save()가 4개 필드로 객체를 새로 만들어
//        덮어쓰므로 [정보수정] 한 번에 지점이 조용히 전멸한다.
export interface Branch {
  id: string        // uid('br')
  name: string      // '당진' · '내포'
  memo?: string
}

// 강사 — 다중 강사 운영(매쓰플랫 선생님 관리 등가). 계정 발급 시 t-<loginId>@teacher.gsg.app 로그인.
export interface Teacher {
  id: string
  name: string
  phone?: string
  subjects?: string[]        // 담당 과목
  classes?: string[]         // 담당 반 이름
  scope?: 'admin' | 'all' | 'mine'   // 권한 — 관리자 / 전체 학생 / 담당 학생만(수업 화면에 담당 반 학생만 보인다). 없으면 전체 학생
  loginId?: string           // 강사 계정 아이디 (t-<loginId>@teacher.gsg.app 규약)
  // 🔴 강사가 **본인 이메일로 직접 가입**한 경우의 로그인 이메일 (2026-08-21).
  //    관리자 API 가 막혀 아이디 발급이 안 될 때 강사가 스스로 가입하는 길을 텄는데,
  //    그러면 계정 이메일이 규약(t-…@teacher.gsg.app)과 달라 **앱이 누군지 모른다.**
  //    보고서 작성자·요청자 이름이 전부 익명이 된다 → 여기에 적어 두고 매칭한다.
  loginEmail?: string
  accountCreated?: boolean   // Supabase 계정 발급됨
  active: boolean
  memo?: string
  branchId?: string          // 소속 지점 — v1은 표시·기록 전용. 화면 필터에 쓰지 않는다(아래 주석)
}

export interface Student {
  id: string
  name: string
  grade: string          // '중2' 또는 '중1-1' 과정형 (둘 다 허용)
  klass?: string
  branchId?: string      // 소속 지점(Branch.id). 없으면 **미배정 — 어느 지점에서도 보인다**
  active: boolean
  parentPhone?: string   // 학부모 연락처
  school?: string        // 학교
  memo?: string          // 비고 및 학생 특이사항
  attendNo?: string      // 출결 번호 (4자리)
  studentPhone?: string  // 학생 연락처
  startDate?: string     // 수업 시작일 YYYY.MM.DD
  birth?: string         // 생년월일 YYYY.MM.DD
  email?: string         // 학생 이메일
  address?: string       // 집 주소
  homePhone?: string     // 집 전화
  classDays?: string[]   // 수업 요일 (예: ['월','수','금']) — 다음 수업일 자동 계산에 사용
  arriveTime?: string    // 기본 등원 시간 HH:MM (등원 체크 시 기본값)
  leaveTime?: string     // 기본 하원 시간 HH:MM
  loginId?: string       // 학생앱 로그인 아이디 (없으면 attendNo 사용)
  authEmail?: string     // 학생앱 Supabase 계정 이메일 (계정 생성 스크립트가 기록)
  /** 🪜 승강제 시작 단계 기본값(0 개념 · 1 기본 · 2 표준 · 3 심화 · 4 최상) — 선생님이 정한다. 없으면 학생이 «개념부터/대표문제부터»를 고른다 (2026-11-28 명수쌤 «상위권 학생들을 위해 선생님이 셋팅») */
  masteryStart?: number
  /** 🏁 승강제 마무리 단계(1 기본 · 2 표준 · 3 심화 · 4 최상) — 이 단계에서 2문제 연속 맞히면 그 유형은 끝. 없으면 그 유형의 가장 높은 단계까지 (2026-12-06 명수쌤) */
  masteryEnd?: number
  siblingIds?: string[]  // 형제 연결 — 학부모 연락처를 공유하는 형제 학생 id (상호 기록)
  mgmtId?: string        // 학원관리앱(전과목) 학생 id — 명부 공유로 연결됨. 있으면 관리앱에서 가져온 학생
  // 학습 배경 — 입학 상담·진단 리포트가 인용한다
  recentExams?: { name: string; subject: string; score: string }[]  // 최근 학교시험 (예: 1학기 중간·수학·82)
  prevEdu?: string       // 이전 학원·과외 이력
  progressNow?: string   // 현행·선행 진도 (예: 학교는 중2-2, 공통수학1 선행 중)
  goal?: string          // 학습 목표 (내신/수능/특목 등)
  traits?: string[]      // 학습 성향 태그 (실수 잦음·개념 부족 등)
  weeklyHours?: string   // 주당 자기공부 시간
  parentConcern?: string // 학부모 관심·우려 포인트
  // 성향 — 시간표 편성·코칭 톤의 "참고 힌트". 실제 판단은 진단·완료 기록(실측)이 우선한다.
  mbti?: string          // 'INTJ' 등 16유형
  bloodType?: string     // A·B·O·AB (재미·라포용 참고)
  timetable?: StudentTimetable  // 주간 시간표 (요일별 공부시간+교재·인강 자동 배치)
  // 🏫 학교 시간표 — 그날 학교에서 배운 과목을 그날 복습시키려고 받는다 (2026-08-26 명수쌤).
  //    Student.timetable 과 같이 json 통째 저장이라 마이그레이션이 필요 없다.
  schoolTimetable?: SchoolTimetable
  engBook?: string       // 📗 학교가 쓰는 영어 교과서 (예: '동아(윤정미)') — 영어 문항을 이 교과서 것으로 거른다
  korBook?: string       // 📘 학교가 쓰는 국어 교과서 (예: '비상(박영민)') — 국어는 이 교과서 과정(단원·작품)으로 낸다 (2026-09-30)
  // 🎚️ 영단어 — 수준진단 결과로 선생님이 학생마다 정한다 (2026-09-14). 비면 학년 기본값(25개 · 단어시험).
  //    book: lib/voca.ts VOCA_BOOKS 의 key · perDay: 하루 단어 수 · modes: 'word'(뜻→영어) / 'meaning'(영어→뜻)
  voca?: { book?: string; perDay?: number; modes?: ('word' | 'meaning')[] }
  // 🧠 영어 서술형 대비 문장 외우기 — 선생님이 내준 문장 묶음 id (lib/sentences.ts SENT_SETS). 묶음의 forNames 에 이름이 있으면 저절로 배정 (2026-11-29)
  sentSets?: string[]
  // 🧠 교과서·단원·모의고사로 만든 문장 묶음 «레시피»(lib/sentCatalog.ts SentRecipe) — 문장은 열 때 창고(public/sent/)에서 조립 (2026-11-29)
  sentRecipes?: import('./lib/sentCatalog').SentRecipe[]
}

// ── 🏫 학교 시간표 (복습용) ─────────────────────────────────────────────
// 월~금 요일별 **과목 이름 목록**만 받는다. 교시 시간표를 그대로 옮기지 않는 이유:
// 복습에 필요한 건 「그날 무엇을 배웠나」뿐이고, 시각까지 받으면 입력이 무거워 아무도 안 넣는다.
// 규칙(수학 제외·문제풀이→오답작성 2단계·주말 마무리)은 lib/schoolReview.ts 가 정본.
export interface SchoolTimetable {
  days: Record<string, string[]>   // '월'~'금' → ['국어','영어','과학', …]
  updatedAt: string
}

// ── 주간 시간표 — 요일별 공부시간을 정하고 교재·인강을 고르면 자동 배치 ──
// Student.timetable(json)에 통째로 저장 — hj_students data라 마이그레이션 불필요.
export interface TTResource {
  id: string
  kind: '교재' | '인강'
  title: string          // 예: 쎈 중등수학 1(상) / 엠베스트 국어
  subject: string        // 수학·영어·과학·국어·사회·기타
  weekly: number         // 주당 목표 블록 수 (0 = 자동 균등)
  workbookId?: string    // 연결된 교재 — 있으면 진도표(LecturePlan)의 그날 쪽수를 블록에 표시
}
export interface TTBlock {
  start: string; end: string; title: string; subject: string; kind: '교재' | '인강'
  workbookId?: string    // 진도 쪽수 조회용 (생성 시 자료에서 복사)
  makeup?: boolean       // 주말 보충 편성으로 추가된 블록
}
export interface StudentTimetable {
  days: Record<string, { start: string; end: string } | null>  // '월'~'일' — null이면 휴무
  slotMin: number                       // 블록 길이(분) — 기본 60
  resources: TTResource[]
  blocks: Record<string, TTBlock[]>     // 요일별 배치 결과 (수동 삭제 반영)
  updatedAt: string
  // 정밀점검 T15 — 시간표를 바꾸기 전 요일별 칸 수. until 날짜(YYYY-MM-DD) 전의 날은 이 칸 수로
  // 포인트를 계산한다(시간표를 고쳐도 지난 날 포인트가 다시 계산되지 않게). 오래된 것부터.
  blockHistory?: { until: string; counts: Record<string, number> }[]
}

// ── 포인트 리워드 (1포인트 = 1원, 월말 현금 정산) ──────────────────
// 자동 적립·차감은 저장하지 않고 학습 기록(ttChecks·gradings)에서 매번 파생 계산한다.
// 여기 저장되는 건 사람이 만든 항목뿐: 선생님 수동 가감 + 학부모 용돈.
export interface PointEntry {
  id: string
  studentId: string
  date: string            // YYYY-MM-DD
  amount: number          // 원 (+적립 / -차감)
  reason: string
  kind: 'manual' | 'parent'   // 선생님 수동 / 학부모 용돈(상한 없음·학원 지급분과 별도)
  by?: string             // 등록자 표시 (선생님 이름·'학부모')
}

// 월말 정산 스냅샷 — 지급 시점의 금액을 고정 보관(이후 기록이 바뀌어도 지급액은 불변)
export interface PointSettlement {
  id: string              // `${studentId}_${YYYY-MM}`
  studentId: string
  month: string           // YYYY-MM
  academyAmount: number   // 학원 지급분 (월 상한 적용 후)
  parentAmount: number    // 학부모 용돈 합계 (상한 없음)
  total: number
  paidAt: string          // ISO
  memo?: string
}

export interface GradeResult {
  itemId?: string        // 문항 식별자 — 교재 채점: WBItem id · 학습지 채점: Problem id
                         //   (구버전 학습지 기록은 없음 → results 순서 = ws.problemIds 순서로 해석)
  typeId?: string        // 학습지 채점: 유형 직접 기록
  studentAnswer?: string
  correct: boolean
  unknown?: boolean      // '모름' — 집계는 오답과 동일, 표시만 구분
  blank?: boolean        // 미입력 — 학생이 답을 안 쓰고 제출한 문항. 집계는 오답과 동일 (2026-11-29 점수 기준 통일)
  sec?: number          // 풀이 시간(초) — 그 문항을 화면에 띄운 시각부터 답 입력까지 누적(학생앱만)
  // ── 틀린 문제 다시 풀기(재채점) — 학생 자가채점(교재·학습지) ──
  attempts?: number      // 시도 횟수 (1=첫 채점 · 2=재시도까지). 없으면 1로 간주
  careless?: boolean     // 실수 — 처음엔 틀렸지만 다시 풀어 맞힘(아는데 실수). 통계에서 진짜 오답과 구분
  retryAnswer?: string   // 2차 시도에 낸 답 (표시·기록용)
  // ── 자기채점 (그래프·작도·서술형처럼 기계 대조가 불가능한 문항) ──
  // 학생이 공책에 풀고 정답(앱의 정답 그림 또는 교재 해설)과 맞춰본 뒤 스스로 ○/✕를 표시한 기록.
  // 자동채점과 섞이지 않게 구분해 둔다 — 정답률 통계에서 신뢰도를 달리 볼 수 있어야 하므로.
  self?: boolean
  // ── AI 1차 채점 + 선생님 승인 (자동채점 불가 문항: 서술형·이미지정답·답없음 과학) ──
  workImg?: string       // 학생 풀이 이미지 (축소 JPEG dataURL — 문제이미지+필기 합성 or 사진)
  pending?: 'ai' | 'teacher'   // 'ai'=AI 판정 대기 · 'teacher'=선생님 승인 대기 · 없으면 확정
  at?: string            // 이 표시(정답·오답·모름)가 **처음 생긴 시각**(ISO). 다시 저장해도 표시가 같으면 이어받는다 — 정복 판정용 (lib/wrongTypes carryResultAt)
  ai?: { verdict: boolean | null; reason: string; confidence: 'high' | 'mid' | 'low'; at: string }
  approvedAt?: string    // 선생님 확정 시각 (승인/수정 완료)
  // ── 서술형 점수제(부분점수) + 첨삭 ──
  // 🔴 correct 의 의미는 **바꾸지 않는다**(= 만점일 때만 true). 정답률·포인트·리포트 50여 곳이
  //    correct 를 세고 있어서, 부분점수를 correct 에 반영하면 전 화면 숫자가 한꺼번에 흔들린다.
  //    점수는 이 필드들로 따로 표시한다. 옛 기록은 전부 undefined 이므로 화면은 반드시
  //    `score != null` 로 가드하고, 합계는 `filter(r => r.score != null)` 뒤에 더한다(NaN 방지).
  score?: number         // 받은 점수
  maxScore?: number      // 만점 (루브릭의 배점 합)
  criteria?: { text: string; weight: number; got: number }[]   // 채점 당시 기준 스냅샷
  rubricAt?: string      // 그때 쓴 루브릭 판본 (정본이 수정돼도 과거 점수는 안 변한다)
  feedback?: string      // 학생이 읽는 첨삭 글 (ai.reason 은 선생님용이라 학생에게 보이지 않는다)
  feedbackBy?: 'ai' | 'teacher' | 'claude'
  // ── 클로드 2차 검수 (2026-11-15 명수쌤 «AI 채점 → 클로드가 한번 검수해서 반영») ──
  // 워커 맥의 클로드가 15분마다 pending:'teacher' 를 검수한다. approve/fix 면 확정(pending 해제),
  // teacher 면 pending 그대로 두고 note 만 남겨 선생님 승인 화면에 «클로드: 애매함» 으로 보인다.
  claudeReview?: { at: string; action: 'approve' | 'fix' | 'teacher'; note: string; prevScore?: number }
}

// ── 서술형 배점 기준표(루브릭) ─────────────────────────
// 🔴 **문항 단위로 한 번만 만들어 캐시한다.** 같은 문항을 푸는 모든 학생이 같은 기준으로 채점되게
//    하는 것이 이 기능의 핵심이다. 학생마다 AI 가 기준을 새로 만들면 같은 답이 학생에 따라
//    다른 점수를 받는다.
// 🔴 저장은 hj_settings 의 **문항당 1행**(`rubric_<problemId>`) — live_*·replay_* 와 같은 방식.
//    설정 키 하나에 맵으로 몰면 문항 수만큼 커져서(서술형 후보만 7만 문항) 쓰기마다 전량 업로드 +
//    전 기기 재다운로드가 돌고, 동시 채점 시 서로를 덮어 지운다. 자세한 건 src/lib/rubric.ts.
export interface Rubric {
  id: string             // = Problem.id
  maxScore: number       // criteria 의 weight 합과 반드시 같다
  criteria: { text: string; weight: number }[]
  answer?: string        // AI 가 정답·해설 이미지에서 읽어낸 최종 답
  source?: 'answerText' | 'answerImage' | 'solutionImage' | 'aiSolved'
  confidence?: 'high' | 'mid' | 'low'
  kind?: 'short' | 'essay'   // 채점 규칙 2판부터: 단답(칸마다 정답 하나) / 서술형
  v?: number             // 기준표를 만든 채점 규칙 판. 없으면 1판 (2026-11-29)
  at: string
  by: 'ai' | 'teacher'   // 선생님이 점수를 조정해 확정하면 'teacher' 로 승격
}

export interface Grading {
  id: string
  studentId: string
  source?: '교재' | '학습지'   // 없으면 교재(구버전 데이터 호환)
  workbookId?: string
  worksheetId?: string
  date: string
  pageFrom?: number
  pageTo?: number
  round?: number        // 교재 n회독 — 2회차부터 적는다(없으면 1회차)
  results: GradeResult[]
  // ── 외부 이관 이력(매쓰플랫 등) — 원본 학습지/문제를 참조하지 않는 '표시 전용' 기록.
  //    재풀이·재채점은 불가하고, 학습내역·오늘의학습·보고서 집계에만 반영된다.
  imported?: boolean
  title?: string                                // 원본 학습지/교재명 (표시용 라벨)
  category?: '학습지' | '교재' | '오답' | '챌린지'   // 학습내역 진도 카드 분류
  by?: 'student'                                // 학생앱 자기 채점(제출) 기록 — 없으면 선생님 채점
  // 이 채점에서 자동 오답학습지를 이미 만들었다는 멱등 마커 — 결과 화면 재방문 시 중복 생성 방지
  autoDrill?: { wsId: string; at: string }
}

// 시험 모드 — 「시험으로 출제」한 학습지에 붙는 응시 규칙 (없으면 평소 학습지와 같다)
// 제한시간이 다 되면 학생앱이 그때까지 입력한 답으로 자동 제출한다.
export interface ExamOptions {
  minutes: number         // 제한시간(분) — 0이면 시간 제한 없음
  once: boolean           // 1회만 응시 — 제출하면 다시 들어갈 수 없다(결과만 본다)
  openAt?: string         // 응시 시작 (ISO) — 없으면 출제 즉시부터
  closeAt?: string        // 응시 마감 (ISO) — 없으면 마감 없음
}

// 학습지 출제 (수업/숙제/시험) — hj_settings 'assignments' 키에 배열로 저장
export interface Assignment {
  id: string
  worksheetId: string
  studentId: string
  date: string           // ISO
  kind: '수업' | '숙제' | '시험'
  // 이 학습지에 한해 학생에게 무엇을 보여줄지. 지정하지 않으면 전역 설정(StudentAppConfig)을 따른다.
  // 「문제만 내보내기」가 가능하다 — 정답·해설을 각각 끌 수 있다.
  reveal?: { answer?: boolean; solution?: boolean }
  // 시험으로 출제한 경우의 응시 규칙 (kind === '시험'). 학습지 단위로 같게 적용된다.
  exam?: ExamOptions
  // ⏰ 예약 출제 (2026-11-07) — 이 시각(ISO)이 되기 전에는 학생 화면에 안 보인다. 없으면 즉시 출제.
  //    30분 단위·최대 7일 뒤까지. 선생님 목록에는 «출제 예약됨» 으로 보인다.
  scheduledAt?: string
}

/** 예약 출제가 아직 열리지 않았나 — 학생 화면에서 숨길지 판단 */
export function isScheduledLater(a: { scheduledAt?: string }, now = Date.now()): boolean {
  return !!a.scheduledAt && new Date(a.scheduledAt).getTime() > now
}

// 오늘의 학습 — 학생별 자동 출제 설정 (hj_settings 'dailyConfigs')
export interface DailyConfig {
  courseId: string       // 과정 (CURRICULA id)
  unitIds: string[]      // 출제 범위 대단원 (빈 배열 = 전체)
  midIds?: string[]      // 출제 범위 중단원 (대단원 아래 세부 선택 — 빈/없음 = 대단원 전체)
  count: number          // 문제 수
  diff: Diff             // 난이도 중심
  kind: 'all' | Kind     // 문제 형태
  mock?: 'include' | 'exclude' | 'only'   // 모의고사 포함 여부 (기본 include)
  excludePrev?: boolean           // 추가 옵션: 기존 출제 문제 제외
  outOfCurriculumOff?: boolean    // 추가 옵션: 교육 과정 외 문제 제외 (경시·올림피아드 등 출처 기준)
  evenBy?: 'unit' | 'mid' | 'sub' | 'type' | null  // 추가 옵션: 문제수 균등 배분 단위
  review: boolean        // 오답 복습 토글 (최근 7일 틀린 문제)
  reviewDays?: number[]           // 복습 요일 (0=일 ~ 6=토, 매쓰플랫 요일 선택)
  reviewMode?: 'same' | 'twin' | 'both'  // 출제 방식: 틀린 문제 그대로/쌍둥이·유사/둘 다
  reviewCap?: number              // 복습 문제 수 제한 (기본 50)
}

// 저장된 보고서 목록 (hj_settings 'savedReports') — 즉석 생성 보고서 위 "저장 레이어".
// 실제 내용은 항상 채점 기록에서 실시간 재생성 — 여기엔 이름·기간·종류만 저장.
export interface SavedReport {
  id: string
  kind: 'daily' | 'monthly' | 'analysis'   // 일일 보고지 / 월간 보고서 / 유형분석 보고서
  subject?: '수학' | '과학' | '사회' | '도덕' | '역사' | '영어' | '국어'   // 과목 (없으면 레거시 = 수학). 같은 날짜라도 과목별로 별개 보고서다
  studentId: string
  name: string          // 보고서명 (예: "2026년 07월 보고서")
  period: string        // 'YYYY-MM-DD' | 'YYYY-MM' | 과정 라벨(유형분석)
  createdAt: string     // ISO
}

// 학생앱 공개 설정 (hj_settings 'studentAppConfig') — 결과 화면의 정답·해설·풀이영상 노출 제어
// showAnswer/showSolution/showVideo = "채점 후" 공개 (기존 값 하위호환).
// *_Before = "채점 전"(풀이 중) 공개 — 기본 false. dailyMasterOn/dailyOffIds = 오늘의 학습 학생별 사용 설정.
export interface StudentAppConfig {
  showAnswer: boolean
  showSolution: boolean
  showVideo: boolean
  showAnswerBefore?: boolean     // 채점 전 정답 공개
  showSolutionBefore?: boolean   // 채점 전 해설 공개
  showVideoBefore?: boolean      // 채점 전 풀이영상 공개
  dailyMasterOn?: boolean        // 오늘의 학습 — 전체 학생 공개 여부 (기본 true)
  dailyOffIds?: string[]         // 오늘의 학습 OFF 학생 id 목록
  solveFeedback?: boolean        // 학생앱 문항별 '풀이 AI 피드백' 사용 (기본 true=사용)
  // AI 1차 채점 + 선생님 승인 (서술형·과학 등 자동채점 불가 문항)
  // 🔴 기본 true. 예전엔 기본 false 로 적혀 있었는데 **읽는 코드가 하나도 없어서** 꺼둔 상태로도
  //    AI 가 계속 호출됐다(2026-08-13 발견). 스위치를 실제로 물리면서, 지금 돌고 있는 동작이
  //    갑자기 멈추지 않도록 기본값을 실제 동작(켜짐)에 맞췄다.
  aiGrade?: boolean
  aiCoach?: boolean              // 🤖 AI 실시간 코치 — 필기 멈추면 자동 점검·첨삭 (기본 true=사용)
  autoDrill?: boolean            // 📘 제출 즉시 오답학습지 자동 생성·숙제 배정 (기본 true=사용)
  // 🪜 승강제 하루 문제 수 — 과목 공통(2026-10-06 명수쌤). 비면 lib/masterySet.ts 의 20.
  //    이 수에 닿으면 그날 승강제는 멈추고, 다음에 와서 그 자리에서 이어 푼다(= 한 세트).
  masteryDailyCap?: number
  lectureOpen?: boolean          // 학생앱 강의 전체공개 — 켜면 학생이 자기 학년 강의를 골라 본다(끄면 선생님이 낸 강의만)
  lab?: LabConfig                // 실험실 설정
}

// 실험실 (관리 > 실험실) — 출시 준비 기능 설정
export interface LabConfig {
  oneClickOn?: boolean           // 원클릭 복습 학습지(오늘의 학습 오답 복습) 사용
  oneClickGradesOff?: string[]   // 원클릭 복습 OFF 학년 (예: '중1')
}

export const DEFAULT_STUDENT_APP_CONFIG: StudentAppConfig = {
  showAnswer: true, showSolution: true, showVideo: true,
}

// 학원(계정) 프로필 — 마이페이지 > 내 정보 (hj_settings 'academyProfile')
export interface AcademyProfile {
  academyName?: string    // 교육기관 명 (헤더·학생앱 표시)
  teacherName?: string    // 선생님 이름 (학습지·반 담당 표시)
  phone?: string          // 연락처
  contactEmail?: string   // 대표 이메일
  logo?: string           // 학원 로고 그림(dataURL, 가로 600px 이하로 줄여 저장) — 학습지 머리말 오른쪽 위에 찍힌다
  logoOff?: boolean       // 로고 사용 안 함(그림을 지우지 않고 끄기만)
  notices?: ParentNotice[] // 학부모앱 공지 — 관리 > 추가 관리에서 쓴다. 학부모 홈에 최신순으로 보인다
  address?: string        // 교육기관 주소 — 학교별 기출을 우리 지역 학교부터 보이는 데 쓴다 (2026-11-07)
}

// 학부모앱 공지 한 건
export interface ParentNotice {
  id: string
  kind: '공지' | '안내' | '행사'
  title: string
  body: string
  date: string       // ISO (쓴 날)
  hidden?: boolean   // 노출 끔
}

// 강의 진도표 — 학생×교재 1개. 수업일별로 진도(쪽 범위·단원)를 배분한 계획
export interface PlanSession {
  date: string          // YYYY-MM-DD 수업일
  pageFrom: number
  pageTo: number
  unit: string          // 대표 단원명 (여러 단원이면 "…외 N")
  done?: boolean        // 진행 완료 체크
  note?: string         // 수업 메모(선택)
}
export interface LecturePlan {
  id: string            // `${studentId}_${workbookId}`
  studentId: string
  workbookId: string
  startDate: string     // YYYY-MM-DD
  endDate: string       // YYYY-MM-DD
  sessions: PlanSession[]
  updatedAt: string
}

// 학생 풀이 AI 피드백 (학생×학습지×문항) — 태블릿 풀이 사진/필기에 대한 단계별 피드백
// 정밀점검 S13 (12/01) — 학생앱 «의견 남기기». 예전엔 그 기기 localStorage 에만 쌓이고 아무도 못 봤다.
// settings 'studentOpinions' 한 행에 «의견 id → 의견» 칸으로 모은다(동시에 내도 서로 안 지움 — kmerge).
export interface StudentOpinion {
  id: string
  studentId: string
  name: string
  text: string
  at: string
  readAt?: string          // 선생님이 «확인» 누른 시각
}

export interface SolveFeedback {
  id: string            // `${studentId}_${worksheetId}_${problemId}`
  studentId: string
  worksheetId: string
  problemId: string
  hasWork: boolean      // 풀이 과정이 있었는지 (false=답만/낙서 → 베끼기 의심)
  correct: boolean | null
  feedback: string      // 학생에게 보여줄 피드백
  at: string            // ISO
  img?: string          // 제출한 풀이 이미지 (축소 JPEG dataURL — 빨간펜 표시 오버레이용)
  marks?: { x: number; y: number; w: number; h: number; label: string }[]   // 틀린 부분 빨간펜 (0~1 정규화)
}

// 일일 보고지 메모 (학생×날짜)
// 오늘 수업 태도 — 선생님이 눌러 둔 것만 '선생님 한마디' AI의 근거가 된다. (2026-07-31 명수쌤 지시)
//
// 🔴 왜 만들었나: AI 가 태도·집중·숙제를 **지어내던 문제**(21차) 때문이다. 앱이 모르는 것을
// 쓰게 하면 창작이 된다 → 쓰고 싶으면 사실을 입력받아야 한다. 안 누른 항목은 자료에 없고,
// 자료에 없으면 AI는 태도 이야기를 아예 하지 않는다.
// 과목별로 둔다(bySubject 안) — 같은 날 수학·과학을 다른 선생님이 볼 수 있다.
export interface Attitude {
  focus?: 'good' | 'ok' | 'low'              // 수업 집중
  homework?: 'done' | 'partial' | 'none'     // 숙제
  tags?: string[]                            // 관찰 태그 (ATTITUDE_TAGS 중에서)
  memo?: string                              // 한 줄 메모 — 그대로 한마디의 근거가 된다
}

/** 태그는 목록에서 고르게 한다(자유 입력은 memo). 선생님이 한 번에 누를 수 있는 말들. */
export const ATTITUDE_TAGS = [
  '질문이 많았음', '끝까지 붙잡고 풂', '속도가 빨랐음', '서둘러 넘김',
  '졸려 함', '컨디션이 안 좋음', '딴짓이 잦음', '필기를 꼼꼼히 함',
] as const

export interface DailyNote {
  studentId: string
  date: string          // YYYY-MM-DD
  comment: string       // 선생님 한마디 (레거시 필드 = 수학 값. 과목별 값은 bySubject)
  nextPlan: string      // 다음 학습 계획 (동상)
  // 과목별 선생님 한마디·다음 학습 계획 — 수학 보고서에 쓴 코멘트가 과학 보고서에 그대로 뜨지 않도록 분리.
  // 등원·하원·보강일은 과목과 무관하므로 이 레코드에 공용으로 둔다(과목을 바꿔도 그대로 보인다).
  // 이 필드가 없는 레거시 기록은 comment/nextPlan을 수학 값으로 읽는다.
  bySubject?: Record<string, { comment: string; nextPlan: string; attitude?: Attitude }>
  checkIn?: string       // 등원 시간 HH:MM — 버튼으로 체크했을 때만 기록(없으면 보고서 미표시)
  checkOut?: string      // 하원 시간 HH:MM
  makeupDate?: string    // 보강일 YYYY-MM-DD — 있으면 '다음 수업'을 이 날짜로 우선 반영(수업 변경)
}

export type ThemeKey = 'pine' | 'amber' | 'navy' | 'plum' | 'slate' | 'blue' | 'teal' | 'coral'

export const THEMES: Record<ThemeKey, { name: string; main: string; soft: string }> = {
  pine:  { name: '딥그린', main: '#2e6b4f', soft: '#e2ede6' },
  amber: { name: '앰버',   main: '#c9862b', soft: '#f6e8d2' },
  navy:  { name: '네이비', main: '#2f4a6b', soft: '#e2e8f0' },
  plum:  { name: '플럼',   main: '#6b2f4f', soft: '#f0e2ea' },
  slate: { name: '차콜',   main: '#44493f', soft: '#e8e8e4' },
  blue:  { name: '블루',   main: '#2b7de9', soft: '#e9f2fe' },
  teal:  { name: '틸',     main: '#0f766e', soft: '#dcf2f0' },
  coral: { name: '코랄',   main: '#e0563f', soft: '#fbe7e2' },
}

export const TAG_PRESETS = [
  '기본', '연습문제', '숙제', '복습', '연산',
  '입학 TEST', '일일 TEST', '주간 TEST', '단원 TEST', '총괄 TEST',
  '내신대비', '모의고사', '수능대비', '기출 유사',
  '유형별 학습', '유형별 오답', '취약유형', '단원별 취약',
  '기간별 오답', '학습지 오답', '원본', '직접 입력',
]

// 태그 필터 셀렉트 옵션 — 매쓰플랫 원본 27종 상시 노출 (내 학습지·휴지통)
// TEST 표기는 STEP3 태그 칩(TAG_PRESETS)과 동일하게 띄어쓰기 유지 → 저장된 태그와 필터가 일치.
export const TAG_FILTER_OPTIONS = [
  '기본', '연습문제', '숙제', '복습', '연산',
  '입학 TEST', '일일 TEST', '주간 TEST', '단원 TEST', '총괄 TEST',
  '내신대비', '서술형', '모의고사', '모의고사 쌍둥이', '수능대비',
  '원본', '기출 유사', '기타자료 유사',
  '유형별 학습', '유형별 오답', '취약유형', '그룹취약유형', '단원별 취약',
  '기간별 오답', '학습지 오답', '교재 오답', '기타',
]

// 🛠 AI 점검이 만든 오류 보고 (학생앱·선생님 화면 공통, hj_settings 'bugReports')
// AI 에는 이름을 보내지 않지만, 저장본에는 누구 화면인지 넣는다 — 선생님이 후속 대응을 하려면 필요하다.
// ── 🗓 주간 상담 (진도체크 + 상담) — 명수쌤 2026-08-26 ──────────────────────
// "일주일에 한 번 학생들 진도체크 및 상담을 하려고 해. 학생별로 상담 양식을 만들어줘."
//
// 🔴 **지난 한 주의 실적(푼 문항·점수·복습률·진도)은 여기에 저장하지 않는다.**
//    채점 기록에서 매번 다시 계산한다 — 저장해 두면 나중에 채점이 바뀌었을 때 어긋난다.
//    (savedReports 와 같은 원칙: 여기 남기는 건 «사람이 쓴 것»뿐이다)
export interface Counsel {
  id: string              // `${studentId}_${week}` — 한 학생 한 주에 한 장
  studentId: string
  week: string            // 그 주 월요일 YYYY-MM-DD
  at: string              // 마지막 저장 시각 ISO
  by?: string             // 상담한 선생님
  progress?: string       // 진도 점검 — 계획 대비 어디까지 왔나
  good?: string           // 잘한 점
  weak?: string           // 보완할 점
  talk?: string           // 학생과 나눈 이야기 (컨디션·고민·학습 습관)
  goals?: { text: string; done?: boolean }[]   // 다음 주 목표 — 다음 상담 때 이 자리에서 체크한다
  parentNote?: string     // 학부모 전달 사항
  tags?: string[]         // 태도 태그 (빠르게 누르는 것)
  nextDate?: string       // 다음 상담 예정일 YYYY-MM-DD
}

export const COUNSEL_TAGS = [
  '집중 좋음', '질문 늘었음', '숙제 성실', '스스로 함',
  '지각 잦음', '숙제 밀림', '집중 흐트러짐', '피곤해 보임',
  '자신감 붙음', '어려워함', '진도 빠름', '진도 느림',
] as const

export type BugReport = {
  id: string
  at: string                      // ISO
  app: 'student' | 'teacher'
  route: string                   // 그 순간 주소 (튕김 추적의 핵심)
  who?: string                    // 학생 이름 (선생님 화면이면 비움)
  note?: string                   // 사용자가 적은 증상
  cause: string                   // AI 원인 추정
  report: string                  // 개발자용 보고서
  fixable: boolean                // 화면에서 고칠 수 있었는지
  actions?: string[]              // 실행한(또는 제안된) 조치
  // 접수됨 → 작업중 → 반영됨 / 안 하기로. 'done' 은 옛 레코드 호환용으로 남긴다
  status: 'open' | 'doing' | 'shipped' | 'declined' | 'done'
  appVersion?: string
  // ── 개선 요청 (2026-08-17) — 선생님이 "이렇게 바꿔주세요"를 올리는 창구 ──
  // 🔴 전부 옵셔널이라 옛 레코드는 그대로 산다(kind 없으면 'bug' 로 본다).
  //    별도 배열(featureRequests)을 만들지 않는 이유: bugReports 저장이 통짜 배열 LWW라
  //    배열을 늘리면 같은 유실 결함을 하나 더 만드는 것이다.
  kind?: 'bug' | 'request'
  why?: '수업막힘' | '오래걸림' | '학생혼란' | '있으면편함'
  scope?: '나만' | '선생님전체' | '학생화면'
  routeTitle?: string             // 사람이 읽는 화면 이름
  // 🖼 화면 사진 (2026-08-26 명수쌤: "스크린샷도 가능해?") — 축소 JPEG dataURL.
  //    글로 설명하기 어려운 화면 문제는 사진 한 장이 가장 빠르다.
  //    🔴 bugReports 는 통짜 배열로 저장되므로 **한 건에 한 장만**, 폭 1100px·품질 0.6 으로
  //       줄여 넣는다(보통 150~250KB). 원본을 그대로 넣으면 settings 행이 금방 부푼다.
  shot?: string
  votes?: string[]                // 같은 요청에 한 표 준 사람
  resolution?: string             // shipped·declined 사유
  shippedVersion?: string         // 반영된 changelog ts
}

// ── 🏫 학교 시험 일정 — 학생이 학생앱에서 직접 넣는다 (2026-09-17 명수쌤 "학생들이 입력하게 해줘") ──
//    시험마다 한 장. 날짜별 과목과 과목별 범위. D-day·대비 계획은 lib/exam.ts 가 계산한다.
//    저장은 settings 'schoolExams' (반·상담과 같은 그릇). 선생님도 내신 대비 화면에서 고칠 수 있다.
export interface SchoolExamDay { date: string; subjects: string[] }   // date = YYYY-MM-DD
export interface SchoolExam {
  id: string
  studentId: string
  name: string                          // '2학기 중간고사' 등 (lib/exam.ts EXAM_NAMES 또는 직접 입력)
  days: SchoolExamDay[]                 // 날짜 오름차순
  ranges?: Record<string, string>       // 과목 → 시험 범위 (예: '3단원~5단원, p.60~120')
  memo?: string
  by: 'student' | 'teacher'
  updatedAt: string                     // ISO
}
