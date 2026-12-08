import type { Problem, Diff } from '../types'
import { CONCEPTS, type Concept } from '../data/concepts'
import { CURRICULA } from '../data/curriculum'
import { buildSixSet, subUnitMap } from './sixSet'
import { autoPickable } from './pickable'

/**
 * 🪜 유형 마스터 — 틀리면 내려가고 맞히면 올라가는 **적응형 사다리** (2026-09-05 명수쌤 지시)
 *
 *   "기본 유형 문제를 학생이 틀렸을 때 개념 빈칸부터 다시 돌아가서,
 *    다음 단계 다음 단계를 계속 이어지게 해서 유형을 마스터하게 시키는 것.
 *    단계 올렸는데 틀리면 다시 내려서 이해시키고 다음 단계로 올라가는 툴."
 *
 * ## 왜 「목록」이 아니라 「루프」인가
 * 6종 세트를 한 번에 늘어놓으면 학생은 그냥 순서대로 푼다 — 틀린 자리에서 멈추지 않는다.
 * 마스터리는 **틀린 지점에서 아래로 내려가 이해시키고, 다시 올라오는 것**이다.
 * 그래서 이 엔진은 문항 목록이 아니라 **다음 한 문제**를 준다.
 *
 * ## 사다리 (0층이 개념)
 *   0층 개념 빈칸  — 소단원 개념의 핵심 낱말을 가린 빈칸. 문제가 아니라 **이해 확인**이다
 *   1층 기본       — 난이도 한 단계 아래
 *   2층 표준       — 기준 문항의 난이도
 *   3층 심화1      — +1
 *   4층 심화2      — +2
 *
 * ## 오르내림 규칙 (실제 학습에서 검증된 형태로 단순하게)
 *   · 시작은 **0층(개념 강의·이론노트 → 개념 빈칸)** 부터 (2026-10-29 명수쌤 «기본문제풀이부터 하는 게 아니라 개념강의부터 올라가는 게 맞다»)
 *   · 맞히면      → 한 층 위로. 단, **연속 2개**를 맞혀야 올라간다(찍어서 올라가는 것 방지)
 *   · 틀리면      → 심화·최상(3단계 위)에서는 한 층 내려가고, 표준·기본(3단계까지)에서는 0층(개념 강의)으로
 *                  (2026-12-06 명수쌤. 시작 단계가 더 높으면 시작 단계 밑으로는 내려가지 않고 강의로 — LECTURE_FLOOR)
 *   · 마무리 단계(선생님이 학생마다 정함, 없으면 그 유형 꼭대기)에서 2연속 → **마스터**. 루프 종료
 *   · 같은 층에서 3번 틀리면 → 선생님 호출(혼자 뚫을 수 없는 지점이다. 붙잡아 두지 않는다)
 *
 * ## 상태는 학생·유형 단위로 남는다
 * 오늘 3층까지 갔다가 내일 다시 1층부터 시작하면 의미가 없다. `MasteryState` 를 저장해
 * 이어서 오르내린다.
 */

export type Floor = 0 | 1 | 2 | 3 | 4

const clampFloor = (n: number): Floor => Math.min(4, Math.max(0, Math.round(n))) as Floor

export const FLOOR_NAME: Record<Floor, string> = {
  0: '개념',
  1: '기본',
  2: '표준',
  3: '심화',
  4: '최상',
}

export const FLOOR_DESC: Record<Floor, string> = {
  0: '개념 — 강의와 이론노트로 익히고 빈칸으로 확인합니다',
  1: '기본 — 한 단계 쉬운 문제로 감을 잡습니다',
  2: '표준 — 이 유형의 기준 문제입니다',
  3: '심화 — 한 단계 어려운 문제입니다',
  4: '최상 — 여기까지 맞히면 이 유형은 끝입니다',
}

/** 올라가려면 필요한 연속 정답 수 — 찍어서 통과하는 것을 막는다 */
export const UP_STREAK = 2
/**
 * 🪜 강의로 보내는 층 — 화면 «5단계 중 3단계»(표준). (2026-12-06 명수쌤 «3단계까지는 상위단계에서 틀리면 내려가고
 *    3단계에서 틀리면 강의듣는쪽으로»). 이 층보다 위(심화·최상)에서 틀리면 한 층 내려가고,
 *    이 층과 그 아래(표준·기본)에서 틀리면 0층(개념 강의 → 빈칸)으로 간다.
 *    학생 시작 단계가 이보다 높으면(심화·최상부터) 시작 단계가 그 경계가 된다 — 시작 단계 밑으로는 내려가지 않는다.
 */
export const LECTURE_FLOOR: Floor = 2
/** 틀렸을 때 «한 층 내려가기» 대신 강의로 보내는 경계 층 — max(3단계(표준), 시작 단계) */
export function lectureFloorFor(start?: number): Floor {
  return clampFloor(Math.max(LECTURE_FLOOR, typeof start === 'number' ? start : 0))
}
/** 강의를 듣고 다시 시작할 층 — 학생 시작 단계(개념이면 기본). 꼭대기를 넘지 않는다 */
export function resumeFloorFor(start: number | undefined, top: Floor): Floor {
  return clampFloor(Math.min(top, Math.max(1, typeof start === 'number' ? start : 1)))
}
/** 이 학생·유형의 꼭대기 층 — 유형이 가진 단계와 선생님이 정한 «마무리 단계» 중 낮은 쪽(최소 1층) */
export function effectiveTop(typeTop: Floor, end?: number): Floor {
  return clampFloor(Math.max(1, Math.min(typeTop, typeof end === 'number' ? end : 4)))
}

/** 같은 층에서 이만큼 틀리면 선생님을 부른다 */
export const STUCK_LIMIT = 3

/**
 * 🧍 승강 정답률 — **혼자 푼 문항만** 센다 (2026-11-24 유튜브 조사 반영, 대표 판단으로 기존 사다리 위에 얹음)
 *   · 힌트를 보고 푼 문항(log 의 hinted)은 분자·분모 모두에서 뺀다 — 힌트 받은 정답으로 올라가면 실력보다 일찍 올라간다
 *   · 이 유형에서 최근 혼자 푼 SOLO_WINDOW 문항으로 잰다
 *   · 올림: 연속 2문제(명수쌤 9/05)에 더해 혼자 정답률 RATE_UP(90%) 이상일 때만
 *   · 유지: RATE_DOWN(70%) 이상 90% 미만 — 영상 기준 «80~90% 유지», 70~80% 는 기준이 비어 있어 유지로 둔다(대표 판단)
 *   · 내림: 70% 미만이 되기 전에 **틀리는 순간 개념으로**(명수쌤 10/29)가 먼저 걸린다 — 회장 규칙이 더 엄해서 그대로 둔다
 *   · 옛 기록(hinted 칸 없음)은 «혼자 푼 것»으로 센다 — 11/23 까지는 풀기 전에 힌트를 볼 길이 없었다(힌트는 오답 뒤에만)
 */
export const SOLO_WINDOW = 10
export const RATE_UP = 0.9
export const RATE_DOWN = 0.7
export const SOLO_RULE_MSG = '혼자 푼 문제만 승강에 들어갑니다'

/** 틀린 이유 — 오답 때 학생이 한 번 눌러 고른다 */
export const WRONG_TAGS = ['계산 실수', '공식 적용 실수', '개념 이해 부족', '신유형'] as const
export type WrongTag = (typeof WRONG_TAGS)[number]
export const isWrongTag = (v: unknown): v is WrongTag => typeof v === 'string' && (WRONG_TAGS as readonly string[]).includes(v)

export interface SoloRec {
  at: string
  kind: '혼자' | '재확인'
  problemId: string
  correct: boolean
  floor?: Floor
  tag?: WrongTag
  /** 재확인이면 며칠째 확인인가 */
  day?: 1 | 3 | 7
}
export interface RecheckItem {
  /** 이 날짜(ISO) 이후에 낸다 */
  due: string
  day: 1 | 3 | 7
  tag: WrongTag
  /** 처음 틀린 문제 — 재확인은 이 문제와 «다른» 같은 유형 문제로 낸다 */
  fromId: string
  done: boolean
  /** 틀려서 다시 잡은 횟수 */
  tries?: number
}
/** 재확인 간격(일) */
export const RECHECK_DAYS = [1, 3, 7] as const

export interface MasteryState {
  studentId: string
  typeId: string
  floor: Floor
  /** 이 층에서 연속으로 맞힌 수 */
  streak: number
  /** 이 층에서 누적 틀린 수 (층을 옮기면 0으로) */
  missAtFloor: number
  /**
   * 층과 무관하게 **연속으로** 틀린 수. 층을 옮겨도 안 지워진다.
   *
   * 🔴 왜 따로 두나 (2026-09-05 시뮬레이션에서 발견)
   *    처음엔 missAtFloor 만으로 「3번 틀리면 선생님 호출」을 판정했는데,
   *    틀릴 때마다 층을 내려가면서 그 값이 0으로 초기화돼 **영영 3에 닿지 않았다.**
   *    실제로는 「표준✗ → 기본✗ → 개념✗」 처럼 계속 틀리며 바닥까지 내려가도
   *    호출이 안 걸린다. 학생이 혼자 헤매는 것을 못 잡는 셈이라 별도 카운터를 둔다.
   */
  missStreak: number
  /** 이미 낸 문항 — 같은 문제를 두 번 내지 않는다 */
  servedIds: string[]
  /** 층별 시도 기록 — 선생님이 어디서 막혔는지 본다. tag = 틀린 이유(학생이 누른 것) */
  log: { at: string; floor: Floor; problemId: string; correct: boolean; tag?: WrongTag; hinted?: boolean }[]
  /**
   * 🧍 혼자 푼 문제 기록 — 오답 뒤 «힌트 없이 숫자만 바뀐 같은 유형 1문제»(kind '혼자')와
   * 1·3·7일 뒤 «재확인 문제»(kind '재확인')의 결과. **숙제 정답률(log)과 섞지 않고 따로 쌓는다**(2026-11-23 유튜브 조사 반영).
   * log 에 넣으면 연속 정답·승급 판정이 «힌트 본 뒤 푼 결과»로 오염되고 학부모 정답률도 부풀려진다.
   */
  solo?: SoloRec[]
  /** 🔁 틀린 이유 태그가 붙은 오답의 재확인 일정 — 1일·3일·7일 뒤. 끝나지 않은 것이 있으면 승급을 멈춘다 */
  recheck?: RecheckItem[]
  mastered: boolean
  /** 선생님 호출이 걸린 상태인가 */
  needsTeacher: boolean
  /** 0층 개념 강의 영상을 끝까지 본 적이 있나 — 처음 한 번만 끝까지 보게 하고, 다시 내려왔을 땐 건너뛸 수 있다(2026-10-29 명수쌤 «처음만 끝까지») */
  lecDone?: boolean
  /** 0층 개념 빈칸을 몇 번째까지 했나(0부터) — 나갔다 «이어서» 들어오면 그 번호부터 (2026-11-29 윤자혜 선생님 «이어서를 눌러도 처음으로») */
  blankAt?: number
  /** 0층 개념 강의를 몇 초까지 봤나 — «이어서» 들어오면 그 자리부터 재생 (2026-11-29 윤자혜 선생님 «이어서를 눌러도 영상부터») */
  lecAt?: number
  /** «🔁 처음부터»로 새로 연 순간만 — 강의를 봤어도 이번 한 번은 강의 화면부터 보여 준다(건너뛰기 가능). 러너가 열자마자 지운다 */
  lecReplay?: boolean
  /** 이 유형을 시작한 층(학생이 «개념부터/대표문제부터»를 고른 경우) — 선생님이 시작 단계를 정했으면 그쪽이 먼저다 */
  start?: Floor
}

/**
 * 저장된 진행 상태를 그대로 믿지 않는다 — 서버(학생별 칸 병합)·기기 기억·옛 형식에서 빈 칸이 오면
 * 기본값으로 채운다. 🔴 2026-10-02 최다혜 학생 승강제 «오류로 멈춤»: 진행 상태에 servedIds·log 가 없으면
 * MasteryRunner 의 state.servedIds.length 에서 화면이 죽고 오류 받이가 계속 다시 그렸다(의심 지점, 맥북프로 세션 제보).
 */
export function normalizeMastery(raw: unknown, studentId: string, typeId: string): MasteryState | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const r = raw as Partial<MasteryState>
  const fl = Number(r.floor)
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0)
  return {
    ...r,
    studentId: typeof r.studentId === 'string' && r.studentId ? r.studentId : studentId,
    typeId: typeof r.typeId === 'string' && r.typeId ? r.typeId : typeId,
    floor: (Number.isInteger(fl) && fl >= 0 && fl <= 4 ? fl : 2) as Floor,
    streak: num(r.streak), missAtFloor: num(r.missAtFloor), missStreak: num(r.missStreak),
    servedIds: Array.isArray(r.servedIds) ? r.servedIds.filter((x): x is string => typeof x === 'string') : [],
    log: Array.isArray(r.log)
      ? r.log.filter((l) => !!l && typeof l === 'object' && typeof (l as { at?: unknown }).at === 'string')
      : [],
    mastered: !!r.mastered,
    needsTeacher: !!r.needsTeacher,
    solo: Array.isArray(r.solo)
      ? r.solo.filter((x): x is SoloRec => !!x && typeof x === 'object' && typeof (x as SoloRec).at === 'string' && typeof (x as SoloRec).problemId === 'string')
      : undefined,
    recheck: Array.isArray(r.recheck)
      ? r.recheck.filter((x): x is RecheckItem => !!x && typeof x === 'object' && typeof (x as RecheckItem).due === 'string' && isWrongTag((x as RecheckItem).tag))
      : undefined,
  }
}

export function newMastery(studentId: string, typeId: string, startFloor: Floor = 0): MasteryState {
  return {
    studentId, typeId, floor: startFloor, streak: 0, missAtFloor: 0, missStreak: 0,
    servedIds: [], log: [], mastered: false, needsTeacher: false, start: startFloor,
  }
}

// ── 개념 빈칸 (0층) ──────────────────────────────────────────────────────────

export interface ConceptBlank {
  conceptId: string
  title: string
  /** 빈칸이 뚫린 문장 — 빈칸은 ○○○ / □ 로 표시 */
  text: string
  /** 가려진 낱말 또는 수식 (정답) */
  answer: string
  /** 원문 — 채점 후 보여 준다 */
  full: string
  /** 낱말을 가렸나(용어) 수식을 가렸나(공식) — 화면에서 구분해 보여 준다 */
  kind: '용어' | '공식'
}

/** typeId → 소단원 id */
function subIdOf(typeId: string): string | undefined {
  for (const c of CURRICULA)
    for (const u of c.units)
      for (const m of u.mids)
        for (const s of m.subs)
          if (s.types.some((t) => t.id === typeId)) return s.id
  return undefined
}

/** 예시·부연은 공식이 아니다 — 이런 줄에서 수식을 가리면 "예: □" 같은 답 없는 빈칸이 된다 */
const EXAMPLE_LINE = /^\s*(예|예시|참고|주의)\s*[:：]/

/**
 * 개념 문장에서 빈칸을 만든다 — **용어**와 **공식** 두 갈래 (2026-09-05 명수쌤
 * "해당 문제에 사용되는 공식이나 개념 빈칸도 다 만들어서 가장 기본 단계로").
 *
 * ## 용어 빈칸
 * 「소인수분해: 자연수를 …」 처럼 정의어가 앞에 오는 줄에서 그 낱말을 가린다.
 * 정의어가 없으면 가장 긴 한글 낱말(대개 그 문장의 핵심어)을 가린다.
 *
 * ## 공식 빈칸
 * 등식 `A = B` 가 든 줄에서 **우변을 가린다.** 학생이 "무엇 = ?" 을 채우게 하는 것이
 * 공식 암기 확인의 본형이다. 좌변을 가리면 답이 여럿일 수 있어 채점이 흔들린다.
 *
 * ## 안 가리는 것
 *  · 「예: …」 「참고: …」 로 시작하는 부연 — 가려도 답이 정해지지 않는다
 *  · 수식이 하나도 없는 줄에서 공식 빈칸을 억지로 만들지 않는다
 *
 * 한 소단원에서 **용어 2개 + 공식 3개**까지 뽑는다. 개념 확인이 길어지면 학생이 지친다.
 */
/** 괄호·중괄호 **밖**(깊이 0)에 있는 첫 등호. 없으면 -1.
 *  `\mathrm{P}(X = x_i) = p_i` 에서 앞의 등호를 잡아 「$P(X = □ (i=1,…)」 처럼
 *  수식을 두 동강 내던 사고를 막는다. */
function topLevelEq(s: string): number {
  let depth = 0
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (ch === '\\') { i++; continue }              // \{ \} \left( 는 글자다
    if (ch === '(' || ch === '{' || ch === '[') depth++
    else if (ch === ')' || ch === '}' || ch === ']') depth--
    else if (ch === '=' && depth === 0 && s[i + 1] !== '=') return i
  }
  return -1
}

/** 닫히지 않은 첫 괄호의 자리(없으면 -1) — 수식이 설명 괄호 중간에서 끊긴 경우를 찾는다 */
function unclosedAt(s: string): number {
  const open: number[] = []
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (ch === '\\') { i++; continue }
    if (ch === '(' || ch === '{' || ch === '[') open.push(i)
    else if ((ch === ')' || ch === '}' || ch === ']') && open.length) open.pop()
  }
  return open.length ? open[0] : -1
}

/** 우변이 빈칸으로 낼 값어치가 있나. `y=f(x)`·`P(X=a)=0` 같은 건 문제가 안 된다 */
// 우변이 빈칸으로 낼 값어치가 있나. 한 글자(`0`·`a`)나 `f(x)` 같은 것만 걸러낸다.
// 🔴 예전엔 '숫자나 연산기호가 있어야' 통과시켰는데, 그러면 $PV = nRT$·$p = mv$ 같은
//    정통 공식이 전부 탈락했다(2026-09-05 에이전트가 발견).
const TRIVIAL_RHS = /^(?:\d|[A-Za-z]|\\?[A-Za-z]+\s*\(\s*[A-Za-z]\s*\))$/

/** 「소인수: 어떤 자연수의 …」 처럼 **줄머리에 정의어**가 있는 것만 용어 빈칸으로 쓴다.
 *  문장 한가운데서 가장 긴 낱말을 집으면 「최대공약수의」·「소인수분해했을」 처럼
 *  조사가 붙은 채 잘려 답을 쓸 수 없다. */
const DEF_HEAD = /^([가-힣](?:[가-힣A-Za-z0-9·() ]{0,14}[가-힣A-Za-z0-9)])?)(?:\s*\$[^$]*\$)?\s*[:：]/

/** 「최대·최소(2)」·「성질」처럼 **소제목**은 용어가 아니다 — 답으로 쓰지 않는다 */
const LABEL_WORDS = /^(성질|참고|주의|방법|유형|정리|공식|핵심|조건|계산|풀이|요약|보기|순서|절차)$/
const GOOD_TERM = (w: string) => !/[0-9]/.test(w) && !LABEL_WORDS.test(w) && w.length >= 2

/** 개념카드 제목에서 가릴 만한 낱말들 (「소수와 합성수」 → 소수, 합성수) */
function titleWords(t: string): string[] {
  return t.split(/[\s,·]+|와 |과 |의 /)
    .map((w) => w.replace(/[()]/g, '').trim())
    .filter((w) => /^[가-힣]{2,10}$/.test(w) && GOOD_TERM(w))
}

/**
 * 🔴 2026-10-03 명수쌤 「(가-1)로 해」 — **영어 교과서별 과정에는 개념카드가 하나도 없다.**
 *
 * 영어는 과정이 두 벌이다.
 *   · 공통 과정 `eng-h1`  — 단원이 **유형 체계**(독해 > 대의 파악 > 주제 파악 …). 개념카드 186장이 여기 붙어 있다.
 *   · 교과서별 과정 `eng-h1-b02` — 단원이 **교과서 과**(1과 > 어휘·어법·독해 …). 개념카드 **0장**.
 * 그래서 학생이 교과서 과정으로 승강제를 하면 **0층(개념 빈칸)이 통째로 비었다.** 고1·고2 전부 그랬다.
 *
 * 과 번호는 서로 대응되지 않지만(1과 ↔ 주제 파악), **영역 이름은 거의 그대로 겹친다**
 * — 교과서의 독해·어법·어휘·서술형·단어·문장 ↔ 공통 과정의 같은 이름 대단원/중단원.
 * 영어 독해 전략(「주제문은 첫 문장이나 마지막 문장에 온다」)은 어느 교과서 어느 과에서나 통하므로
 * **같은 영역의 공통 과정 카드를 빌려 쓴다.** 문항을 새로 만들지 않아도 0층이 산다.
 *
 * 어느 카드를 쓸지는 typeId 로 정해 **같은 유형에는 늘 같은 개념**이 나오게 한다(유형마다는 달라진다).
 */
function borrowedSubIds(typeId: string): string[] {
  const m = /^(eng-[hm]\d)-b\d+-/.exec(typeId)
  if (!m) return []
  const base = CURRICULA.find((c) => c.id === m[1])
  if (!base) return []

  // 교과서 과정에서 이 유형이 속한 **영역(중단원) 이름**을 찾는다
  let area: string | undefined
  outer: for (const c of CURRICULA) {
    if (!typeId.startsWith(c.id + '-')) continue
    for (const u of c.units) for (const mid of u.mids) for (const sub of mid.subs)
      if (sub.types.some((t) => t.id === typeId)) { area = mid.name; break outer }
  }
  if (!area) return []

  // 공통 과정에서 같은 이름의 대단원(독해·서술형·단어·문장) 또는 중단원(어법·어휘)을 집는다
  const out: string[] = []
  for (const u of base.units) {
    const mids = u.name === area ? u.mids : u.mids.filter((mm) => mm.name === area)
    for (const mm of mids) for (const sub of mm.subs) out.push(sub.id)
  }
  return out
}

/** 이 유형에 붙는 개념카드 — 소단원 카드, 없으면 영어 교과서 과정은 공통 과정 카드를 빌린다(유형마다 늘 같은 카드).
 *  개념 빈칸(0층)과 📝 백지 시험(2026-11-23)이 같은 카드를 쓴다. */
export function conceptCardsFor(typeId: string): Concept[] {
  const sid = subIdOf(typeId)
  let cards = sid ? CONCEPTS.filter((x) => x.subId === sid) : []
  if (!cards.length) {
    const ids = new Set(borrowedSubIds(typeId))
    const pool = ids.size ? CONCEPTS.filter((x) => ids.has(x.subId)) : []
    if (pool.length) {
      let h = 0
      for (let i = 0; i < typeId.length; i++) h = (h * 31 + typeId.charCodeAt(i)) >>> 0
      cards = [pool[h % pool.length]]      // 유형마다 하나씩 — 같은 유형이면 늘 같은 카드
    }
  }
  return cards
}

export function conceptBlanks(typeId: string): ConceptBlank[] {
  const cards = conceptCardsFor(typeId)
  if (!cards.length) return []
  const terms: ConceptBlank[] = []
  const formulas: ConceptBlank[] = []

  for (const c of cards) {
    for (const line of c.lines) {
      if (EXAMPLE_LINE.test(line)) continue

      // ── 공식 빈칸: 등식의 우변을 가린다 ──────────────────────────────
      if (formulas.length < 3) {
        let done = false
        for (const m of line.matchAll(/\$([^$]+)\$/g)) {
          const inner = m[1]
          const i = topLevelEq(inner)
          if (i <= 0) continue
          const whole = inner.slice(i + 1).trim()
          // 🔴 2026-10-17 명수쌤: 「$y=ax+b\ (a,\ b$는 상수, $a\neq0)$」 처럼 수식이 설명 괄호 한가운데서 끊긴 줄은
          //    우변 «ax+b (a, b» 를 통째로 가려 「y = □는 상수, a≠0) 꼴로…」 가 됐다. 닫히지 않은 괄호부터는 가리지 않는다.
          const cut = unclosedAt(whole)
          const rhs = (cut < 0 ? whole : whole.slice(0, cut)).replace(/(?:\\[ ,;!]|\s)+$/, '').trim()
          const rest = cut < 0 ? '' : whole.slice(cut)
          if (rhs.length < 2 || TRIVIAL_RHS.test(rhs)) continue
          formulas.push({
            conceptId: c.id, title: c.title,
            text: line.replace(m[0], `$${inner.slice(0, i + 1)}\\;\\square${rest ? `\\ ${rest}` : ''}$`),
            answer: rhs, full: line, kind: '공식',
          })
          done = true
          break
        }
        if (done) continue            // 한 줄에서 공식·용어를 둘 다 뽑지 않는다
      }

      // ── 용어 빈칸 ────────────────────────────────────────────────────
      if (terms.length >= 2) continue
      const word = line.match(DEF_HEAD)?.[1]
      if (!word || !GOOD_TERM(word)) continue
      terms.push({
        conceptId: c.id, title: c.title,
        text: line.replace(word, '○'.repeat(Math.min(word.length, 4))),
        answer: word, full: line, kind: '용어',
      })
    }
  }
  // 정의줄도 등식도 없는 소단원 — 개념카드 제목 낱말을 본문에서 찾아 가린다
  if (!terms.length && !formulas.length) {
    for (const c of cards) {
      for (const w of titleWords(c.title)) {
        const line = c.lines.find((l) => l.includes(w) && !EXAMPLE_LINE.test(l))
        if (!line) continue
        terms.push({
          conceptId: c.id, title: c.title,
          text: line.replace(w, '○'.repeat(Math.min(w.length, 4))),
          answer: w, full: line, kind: '용어',
        })
        break
      }
      if (terms.length >= 2) break
    }
  }
  // 용어(무엇인가) → 공식(어떻게 쓰나) 순서가 이해에 맞다
  return [...terms, ...formulas]
}

// ── 층별 문항 고르기 ─────────────────────────────────────────────────────────


/**
 * 그 층에 맞는 문항 하나. 6종 세트의 난이도 사다리를 그대로 쓴다
 * (사다리 계산은 sixSet.ts 에 한 번만 두고 여기서 재사용한다).
 */
/**
 * 🔴 2026-10-03 명수쌤 「(다)로 승강제도 맞춰줘 · N단계 중 M단계로 해」
 *
 * 사다리를 **그 유형이 실제로 가진 난이도에 맞춘다.**
 * 예전에는 어떤 유형이든 0~4층(5단계) 고정이었다. 그런데 실측해 보니
 * 영어 교과서 유형 964개 중 **59%가 10문항 미만**(5단계 × 연속 2정답에 모자람),
 * **75%가 난이도 4종 미만**, **24%는 난이도가 1종뿐**이었다.
 * 난이도가 한 종류뿐인 유형도 5단계를 억지로 올라가느라 **같은 난이도 문제를 다섯 번** 봤다.
 *
 * → 난이도 가짓수 k 만큼만 층을 쓴다. 0층(개념)은 항상 있으므로 **총 k+1 단계**다.
 *   화면에는 「N단계 중 M단계」로 보여 준다.
 */
export function topFloorOf(typeId: string, pool: Problem[]): Floor {
  return Math.min(4, Math.max(1, diffsOf(typeId, pool).length)) as Floor
}

/** 이 유형이 실제로 가진 난이도를 오름차순으로 (자동 출제 가능한 것만) */
function diffsOf(typeId: string, pool: Problem[]): Diff[] {
  const set = new Set<Diff>()
  for (const p of pool) if (p.typeId === typeId && autoPickable(p)) set.add(p.diff)
  return [...set].sort((a, b) => a - b)
}

export function pickForFloor(
  state: MasteryState,
  base: Problem,
  pool: Problem[],
): Problem | null {
  pool = pool.filter(autoPickable)
  const used = new Set(state.servedIds)
  const set = buildSixSet(base, pool, subUnitMap(), used)
  const slot = ({ 1: '기본', 2: '쌍둥이', 3: '심화1', 4: '심화2' } as const)[
    state.floor as 1 | 2 | 3 | 4
  ]
  // 2층(표준)은 기준 문항과 같은 난이도의 다른 문제 = 쌍둥이 자리
  const p = set.items[slot]
  if (p) return p
  // 세트에 없으면 같은 유형에서 난이도로 직접 고른다
  // 🔴 층을 **그 유형이 실제로 가진 난이도 배열**에 그대로 꽂는다(1층→가장 쉬운 것, 꼭대기→가장 어려운 것).
  //    예전처럼 base.diff ± 로 계산하면, 난이도가 3·4·5 뿐인 유형에서 1층도 2층도 결국 같은 문제가 나왔다.
  const want = diffOfFloor(state.floor, diffsOf(base.typeId, pool), base.diff)
  const cands = pool.filter((x) => x.typeId === base.typeId && !used.has(x.id))
  const fresh = cands.find((x) => x.diff === want)
    ?? cands.sort((a, b) => Math.abs(a.diff - want) - Math.abs(b.diff - want))[0]
  if (fresh) return fresh
  // 🔴 2026-10-02 최다혜 학생 «승강제가 멈춤»: 문항이 적은 유형에서 기본↔개념을 오가다 새 문제가 바닥나면
  //    「이 단계에 낼 문제가 더 없습니다」에서 갈 곳이 없었다(맥북프로 세션 재현). 멈추지 않고 예전에 낸 문제를
  //    다시 낸다 — 난이도가 가까운 것, 그중 가장 오래전에 낸 것부터. 방금 낸 2문제는 빼서 같은 문제가 연달아 나오지 않게.
  const recent = new Set(state.servedIds.slice(-2))
  const order = new Map(state.servedIds.map((id, i) => [id, i] as const))
  const again = pool.filter((x) => x.typeId === base.typeId && !recent.has(x.id))
  again.sort((a, b) => Math.abs(a.diff - want) - Math.abs(b.diff - want) || (order.get(a.id) ?? -1) - (order.get(b.id) ?? -1))
  return again[0] ?? pool.find((x) => x.typeId === base.typeId) ?? null
}

function diffOfFloor(floor: Floor, diffs: Diff[], baseDiff: Diff): Diff {
  if (!diffs.length) {
    const delta = { 0: -1, 1: -1, 2: 0, 3: 1, 4: 2 }[floor]       // 풀이 비면 종전 방식
    return Math.min(5, Math.max(1, baseDiff + delta)) as Diff
  }
  if (floor <= 0) return diffs[0]                                  // 개념층 — 가장 쉬운 것
  return diffs[Math.min(diffs.length - 1, floor - 1)]              // 1층→diffs[0], 2층→diffs[1] …
}

// ── 채점 후 다음 층 결정 ─────────────────────────────────────────────────────

export interface StepResult {
  next: MasteryState
  /** 이번 채점으로 무슨 일이 일어났나 — 화면에 그대로 보여 준다 */
  event: '올라감' | '내려감' | '유지' | '개념으로' | '마스터' | '선생님호출'
  message: string
}

/**
 * 한 문제를 채점하고 다음 상태를 낸다.
 *
 * 🔴 순서가 중요하다: **막힘 판정을 올림/내림보다 먼저** 한다.
 *    안 그러면 3번 틀린 학생을 또 아래층으로 내려보내 놓고 그다음에야 선생님을 부른다.
 */
export function step(
  state: MasteryState,
  problemId: string,
  correct: boolean,
  now: string,
  /** 이 유형의 꼭대기 층 — topFloorOf()·마무리 단계로 구한다. 주지 않으면 종전대로 4층 */
  top: Floor = 4,
  /** 학생 시작 단계 — 주지 않으면 state.start */
  start?: number,
  /** 틀렸을 때 학생이 고른 «틀린 이유» */
  tag?: WrongTag,
  /** 풀기 전에 힌트를 봤나 — 보고 맞힌 문항은 연속 정답·승강 정답률에 넣지 않는다(2026-11-24) */
  hinted = false,
): StepResult {
  const s: MasteryState = {
    ...state,
    servedIds: [...state.servedIds, problemId],
    log: [...state.log, { at: now, floor: state.floor, problemId, correct, ...(!correct && tag ? { tag } : {}), ...(hinted ? { hinted: true } : {}) }],
  }

  // 💡 힌트 보고 맞힘 — 기록만 남기고 층·연속 정답은 그대로(빼고 센다). 틀리면 아래 «틀렸다»로 똑같이 간다
  if (correct && hinted) {
    return { next: s, event: '유지',
      message: `힌트를 보고 맞혔어요. ${SOLO_RULE_MSG} — 다음 문제는 힌트 없이 풀어 보세요.` }
  }

  if (correct) {
    s.streak = state.streak + 1
    s.missStreak = 0                     // 맞히면 연속 오답은 끊긴다
    // 🔁 재확인 결과를 보지 않고 승급시키지 않는다(2026-11-23) — 연속 정답은 채워 두되 층·마스터는 재확인 뒤로 미룬다
    const hold = recheckHold(s, now, s.floor >= top)
    if (s.streak >= UP_STREAK && hold) {
      s.streak = UP_STREAK
      return { next: s, event: '유지', message: hold }
    }
    if (s.streak < UP_STREAK) {
      return { next: s, event: '유지',
        message: `맞았습니다. ${FLOOR_NAME[s.floor]} 단계에서 ${UP_STREAK - s.streak}문제만 더 맞히면 ${s.floor >= top ? '이 유형을 끝냅니다' : '올라갑니다'}.` }
    }
    // 🧍 혼자 푼 정답률이 90% 에 못 미치면 연속 정답을 채워도 유지(2026-11-24)
    const r = soloRate(s)
    if (r.n > 0 && r.rate < RATE_UP) {
      s.streak = UP_STREAK
      const need = needForUp(s)
      return { next: s, event: '유지',
        message: `혼자 푼 정답률 ${pctOf(r.rate)}%(최근 ${r.n}문제 중 ${r.ok}문제) — 90% 이상이어야 올라가요. ${need ? `혼자 ${need}문제 더 맞히면 올라갑니다.` : ''} ${SOLO_RULE_MSG}.`.replace(/\s+/g, ' ').trim() }
    }
    if (s.floor >= top) {
      s.mastered = true
      return { next: s, event: '마스터',
        message: `이 유형을 마스터했습니다. 마지막 단계(${FLOOR_NAME[top]})까지 연속으로 맞혔습니다.` }
    }
    const up = Math.min(top, clampFloor(s.floor + 1)) as Floor
    s.floor = up; s.streak = 0; s.missAtFloor = 0
    return { next: s, event: '올라감',
      message: `연속 ${UP_STREAK}문제 정답 — ${FLOOR_NAME[up]} 단계로 올라갑니다.` }
  }

  // 틀렸다
  s.streak = 0
  s.missAtFloor = state.missAtFloor + 1
  s.missStreak = state.missStreak + 1

  // 🏷 틀린 이유를 골랐으면 1·3·7일 뒤 같은 유형 재확인을 예약한다
  if (tag) s.recheck = [...(s.recheck ?? []), ...scheduleRechecks(now, tag, problemId)]

  // 막힘 판정은 **연속 오답**으로 — 층을 내려가며 계속 틀리는 경우를 잡아야 한다
  if (s.missStreak >= STUCK_LIMIT || s.missAtFloor >= STUCK_LIMIT) {
    s.needsTeacher = true
    return { next: s, event: '선생님호출',
      message: `${STUCK_LIMIT}번 연속으로 막혔습니다(${FLOOR_NAME[s.floor]} 단계). 선생님 설명이 필요합니다.` }
  }

  // 🔴 2026-12-05 윤자혜 선생님 «최상단계에서 틀리면 개념으로 다시 내려와서 시간이 너무 오래 걸린다» →
  // 🔴 2026-12-06 명수쌤 «3단계까지는 상위단계에서 틀리면 내려가고 3단계에서 틀리면 강의듣는쪽으로» ·
  //    «틀려도 시작 단계 밑으로 안 내려감»
  //    · 경계(3단계=표준, 시작 단계가 더 높으면 시작 단계)보다 위에서 틀리면 → 한 층 내려간다
  //    · 경계와 그 아래에서 틀리면 → 0층(개념 강의 → 빈칸). 강의를 마치면 시작 단계로 돌아온다(passConcept)
  const from = s.floor
  const edge = lectureFloorFor(start ?? state.start)
  if (from > edge) {
    const down = clampFloor(from - 1)
    s.floor = down; s.missAtFloor = 0
    return { next: s, event: '내려감',
      message: `${FLOOR_NAME[from]} 문제를 틀렸습니다. ${FLOOR_NAME[down]} 단계에서 다시 올라갑시다.` }
  }
  s.floor = 0; s.missAtFloor = 0
  return { next: s, event: '개념으로',
    message: `${FLOOR_NAME[from]} 문제를 틀렸습니다. 이 유형 강의를 듣고 다시 올라갑시다.` }
}

/** 개념 빈칸(0층)을 통과했을 때 — 시작 단계로 올린다(개념부터 시작한 학생은 기본, 2026-12-06 «시작 단계 밑으로 안 내려감») */
export function passConcept(state: MasteryState, top: Floor = 4, start?: number): StepResult {
  // 연속 오답(missStreak)은 여기서 지우지 않는다 — 틀릴 때마다 0층으로 오니(10/29) 여기서 지우면 «3번 연속 막히면 선생님 호출»이 영영 안 걸린다. 맞히면 지워진다
  const f = resumeFloorFor(start ?? state.start, top)
  const s: MasteryState = { ...state, floor: f, streak: 0, missAtFloor: 0 }
  return { next: s, event: '올라감', message: `개념을 확인했습니다. ${FLOOR_NAME[f]} 문제부터 다시 시작합니다.` }
}

/** 화면 진행 막대용 — 0~100 */
export function progressPercent(s: MasteryState, top: Floor = 4): number {
  if (s.mastered) return 100
  return Math.round(((s.floor + s.streak / UP_STREAK) / (top + 1)) * 100)
}


// ── 🧍 혼자 풀기 · 🔁 재확인 (2026-11-23 유튜브 조사 반영) ───────────────────────

const DAY_MS = 24 * 3600 * 1000

/** 틀린 이유가 붙은 오답 하나 → 1일·3일·7일 뒤 재확인 세 건 */
export function scheduleRechecks(now: string, tag: WrongTag, fromId: string): RecheckItem[] {
  const t = new Date(now).getTime()
  return RECHECK_DAYS.map((day) => ({ due: new Date(t + day * DAY_MS).toISOString(), day, tag, fromId, done: false }))
}

/** 아직 안 끝난 재확인 */
export const pendingRechecks = (s: MasteryState): RecheckItem[] => (s.recheck ?? []).filter((r) => !r.done)

/** 오늘 낼 차례가 된 재확인 — 가장 이른 날짜 하나 */
export function dueRecheck(s: MasteryState, now: string): RecheckItem | undefined {
  return pendingRechecks(s).filter((r) => r.due <= now).sort((a, b) => a.due.localeCompare(b.due))[0]
}

/**
 * 승급을 멈출 까닭 — 없으면 null.
 *  · 층 올림: 차례가 된 재확인이 남았을 때 멈춘다.
 *  · 마스터: 끝나지 않은 재확인이 하나라도 있으면 멈춘다(아직 날짜가 안 된 것 포함).
 */
export function recheckHold(s: MasteryState, now: string, finalStep: boolean): string | null {
  const due = dueRecheck(s, now)
  if (due) return `재확인 문제(${due.day}일 뒤 확인)를 먼저 풀어야 올라갈 수 있어요.`
  if (finalStep) {
    const left = pendingRechecks(s)
    if (left.length) {
      const next = left.map((r) => r.due).sort()[0]
      const days = Math.max(1, Math.ceil((new Date(next).getTime() - new Date(now).getTime()) / DAY_MS))
      return `마스터 전에 재확인 ${left.length}번이 남았어요. 가장 가까운 확인은 ${days}일 뒤예요.`
    }
  }
  return null
}

/** 혼자 푼 결과를 따로 쌓는다 — log·연속 정답·층에는 손대지 않는다 */
export function addSolo(state: MasteryState, rec: SoloRec): MasteryState {
  return { ...state, solo: [...(state.solo ?? []), rec] }
}

/** 재확인 한 건을 끝낸다. 맞으면 끝(done), 틀리면 하루 뒤로 다시 잡는다(승급은 계속 멈춘 채) */
export function finishRecheck(state: MasteryState, item: RecheckItem, problemId: string, correct: boolean, now: string, floor?: Floor): MasteryState {
  const rec: SoloRec = { at: now, kind: '재확인', problemId, correct, day: item.day, tag: item.tag, ...(floor !== undefined ? { floor } : {}) }
  const recheck = (state.recheck ?? []).map((r) => {
    if (r !== item && !(r.due === item.due && r.day === item.day && r.fromId === item.fromId)) return r
    return correct ? { ...r, done: true }
      : { ...r, due: new Date(new Date(now).getTime() + DAY_MS).toISOString(), tries: (r.tries ?? 0) + 1 }
  })
  return { ...state, solo: [...(state.solo ?? []), rec], recheck }
}

/** 혼자 풀기·재확인에 낼 «같은 유형 다른 문제» — 이미 푼 것·방금 틀린 것은 피하고, 같은 난이도를 먼저 */
export function pickSolo(typeId: string, pool: Problem[], fromId: string, state: MasteryState): Problem | null {
  const used = new Set([fromId, ...state.servedIds.slice(-6), ...(state.solo ?? []).map((x) => x.problemId)])
  const origin = pool.find((p) => p.id === fromId)
  const cands = pool.filter((p) => p.typeId === typeId && autoPickable(p) && p.id !== fromId)
  const fresh = cands.filter((p) => !used.has(p.id))
  const list = fresh.length ? fresh : cands
  if (!list.length) return null
  const d = origin?.diff
  // 같은 난이도 → 가까운 난이도, 그 안에서는 id 로 고정(새로고침해도 같은 문제)
  return [...list].sort((a, b) =>
    (d === undefined ? 0 : Math.abs(a.diff - d) - Math.abs(b.diff - d)) || a.id.localeCompare(b.id))[0]
}

/** 틀린 이유별 개수 — 약점 목록용 */
export function tagCounts(s?: Pick<MasteryState, 'log'> | null): Partial<Record<WrongTag, number>> {
  const out: Partial<Record<WrongTag, number>> = {}
  for (const l of s?.log ?? []) if (!l.correct && l.tag) out[l.tag] = (out[l.tag] ?? 0) + 1
  return out
}

/** 혼자 푼 결과 요약 — 결과지 «혼자 푼 문제» 줄 */
export function soloSummary(s: Pick<MasteryState, 'solo'> | null | undefined, onDate?: (iso: string) => boolean): { n: number; ok: number } {
  const list = (s?.solo ?? []).filter((x) => !onDate || onDate(x.at))
  return { n: list.length, ok: list.filter((x) => x.correct).length }
}

// ── 🧍 승강 정답률(혼자 푼 문항만) · 2026-11-24 ─────────────────────────────

const pctOf = (r: number) => Math.round(r * 100)

/** 최근 혼자 푼(힌트 안 본) 문항의 정답률 — 이 유형 기준, 최근 SOLO_WINDOW 문항 */
export function soloRate(s: Pick<MasteryState, 'log'> | null | undefined): { n: number; ok: number; rate: number; hinted: number } {
  const all = s?.log ?? []
  const solo = all.filter((l) => !l.hinted).slice(-SOLO_WINDOW)
  const ok = solo.filter((l) => l.correct).length
  return { n: solo.length, ok, rate: solo.length ? ok / solo.length : 0, hinted: all.filter((l) => l.hinted).length }
}

/** 지금 정답률 판정 — 화면 안내용 */
export function rateVerdict(rate: number): '올림' | '유지' | '내림' {
  return rate >= RATE_UP ? '올림' : rate >= RATE_DOWN ? '유지' : '내림'
}

/** 앞으로 혼자 몇 문제를 연달아 맞혀야 정답률 90% 에 닿나(최근 SOLO_WINDOW 창이 밀려 나가는 것까지 셈) */
export function needForUp(s: Pick<MasteryState, 'log'>): number {
  const solo = (s.log ?? []).filter((l) => !l.hinted).map((l) => l.correct)
  for (let k = 0; k <= SOLO_WINDOW; k++) {
    const w = [...solo, ...Array(k).fill(true)].slice(-SOLO_WINDOW)
    if (w.length && w.filter(Boolean).length / w.length >= RATE_UP) return k
  }
  return SOLO_WINDOW
}
