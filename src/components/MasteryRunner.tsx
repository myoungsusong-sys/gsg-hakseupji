import { useEffect, useMemo, useRef, useState } from 'react'
import type { Problem } from '../types'
import { DIFF_LABEL } from '../types'
import ProblemContent from './ProblemContent'
import InkCanvas, { PEN_SIZES, PEN_COLORS, type Stroke } from './student/InkCanvas'
import * as pencil from '../lib/pencilSound'
import AskProblemButton from './student/AskProblemButton'
import { ConceptVideoButton, useConceptVideo } from './student/ConceptVideo'
import TypeLecture, { useTypeLecture } from './student/TypeLecture'
import Celebrate from './student/Celebrate'
import { autoCorrect, choiceAnswerCount, choiceSlots, isChoiceQ, isImgAnswer, isSelfGraded, toggleChoice } from './student/AnswerInput'
import { answerParts, joinAnswerParts, joinPlainParts, plainAnswerParts } from '../lib/answers'
import MathText from './MathText'
import { subjectOfType } from '../data/curriculum'
import { readSticky, writeSticky } from '../pages/student/common'
import { useStore } from '../lib/store'
import { dateKey } from '../lib/dates'
import { todaySet, type TodaySet } from '../lib/masterySet'
import MathAnswerField, { levelFromCourse } from './student/MathAnswerField'
import SoloSolve from './student/SoloSolve'
import { answerUnit } from '../lib/mathAnswer'
import {
  newMastery, normalizeMastery, step, passConcept, pickForFloor, conceptBlanks, topFloorOf, effectiveTop, lectureFloorFor, resumeFloorFor,
  FLOOR_NAME, FLOOR_DESC, UP_STREAK, progressPercent,
  WRONG_TAGS, dueRecheck, pickSolo, addSolo, finishRecheck, soloRate, rateVerdict, SOLO_RULE_MSG,
  type MasteryState, type ConceptBlank, type Floor, type WrongTag,
} from '../lib/mastery'
import HoedokPanel, { useHoedok } from './HoedokPanel'
import SolutionText from './SolutionText'
import { NoteLine } from './student/StudyAid'
import { HOEDOK_PASS, canSkip, problemNo } from '../lib/hoedok'

/** 오답 뒤 흐름 — 틀린 이유 고르기 → 힌트 한 단계 → 단계별 풀이(정답은 여기서 처음 보인다) → 혼자 다시 풀어 보기 */
type WrongStage = 'tag' | 'hint' | 'steps' | 'solo'

/** 힌트 한 단계 — 풀이 **첫 문장**(정답 값이 들어 있으면 쓰지 않는다), 없으면 이 유형 개념 빈칸 문장, 그것도 없으면 일반 안내.
 *  🔴 2026-11-23 화면 검수: 예전엔 «풀이 첫 줄»을 통째로 써서, 풀이가 한 줄짜리면 «…가장 큰 수는 9» 처럼 정답이 힌트에 샜다.
 *     객관식은 정답이 ⑤ 라 문자열 비교로는 못 잡았다 → 보기 글(9)로 바꿔 숫자 경계까지 보고 거른다. */
const CIRCLED = '①②③④⑤⑥⑦⑧⑨⑩'   // 12/04 codex 검수: ⑩ 정답 보기 값도 거른다
const normMath = (x: string) => x.replace(/\$/g, '').replace(/\\[a-zA-Z]+/g, '').replace(/[{}\s]/g, '')
function answerValues(p: Problem): string[] {
  const ans = String(p.answer ?? '').trim()
  if (!ans) return []
  const out = [ans]
  const picks = [...ans].map((ch) => CIRCLED.indexOf(ch)).filter((i) => i >= 0)
  if (picks.length && p.choices?.length) for (const i of picks) if (p.choices[i]) out.push(String(p.choices[i]))
  return out.map(normMath).filter((v) => v.length > 0)
}
function leaksAnswer(sentence: string, vals: string[]): boolean {
  const s = normMath(sentence)
  return vals.some((v) => {
    // 숫자 답은 «식의 한 조각»(9+□, 2×9)이면 정답 노출로 보지 않는다 — «…는 9이다»·«=9» 처럼 결론 자리일 때만
    if (/^-?\d+(\.\d+)?$/.test(v)) return new RegExp(`(^|[^0-9.+\\-×÷*/^(])${v.replace('.', '\\.')}(?![0-9+\\-×÷*/^□a-zA-Z(]|\\.\\d)`).test(s)
    return s.includes(v)
  })
}
function hintOf(p: Problem, typeId: string): string {
  const sol = typeof p.solution === 'string' && !p.solution.startsWith('http') ? p.solution : ''
  // 문장 단위로 자르되 $…$ 수식 안의 마침표는 건드리지 않는다
  const sentences: string[] = []
  let buf = '', inMath = false
  for (const ch of sol) {
    if (ch === '$') inMath = !inMath
    buf += ch
    if (!inMath && (ch === '\n' || ch === '.')) { if (buf.trim()) sentences.push(buf.trim()); buf = '' }
  }
  if (buf.trim()) sentences.push(buf.trim())
  const first = sentences.find((x) => x.replace(/\$/g, '').length >= 4) ?? ''
  const vals = answerValues(p)
  if (first && first.length <= 140 && !leaksAnswer(first, vals) && !/^(답|정답|따라서)/.test(first)) return first
  const b = conceptBlanks(typeId)[0]
  if (b) return `${b.title} — ${b.text}`
  return '문제에서 «구하는 것»과 «주어진 것»에 밑줄을 긋고, 어떤 공식·개념을 쓸지 먼저 정해 보세요.'
}

/**
 * 🪜 유형 마스터 — 학생 화면 (2026-09-05 명수쌤 지시)
 *
 * 학생은 **한 번에 한 문제**만 본다. 채점하면 즉시 오르내림이 일어나고,
 * 왜 올라갔는지·왜 내려왔는지를 문장으로 알려 준다.
 * 0층(개념 강의·이론노트 → 개념 빈칸)에서 시작하고, 어느 층에서 틀려도 0층으로 돌아가 다시 올라온다(2026-10-29).
 *
 * 채점은 학생이 스스로 「맞음/틀림」을 누르는 방식이다 —
 * 주관식 자동채점은 표기 흔들림(2/1 vs 2, ①/1)에 약해서 오판이 사고로 이어진다.
 * 객관식은 보기 클릭으로 자동 판정한다.
 */

export default function MasteryRunner({
  typeId, typeName, base, pool, studentId, initial, onChange, onClose, onSkip, skipLabel, course, onPrint, startFloor, endFloor, onGrade, onBlank,
}: {
  typeId: string
  typeName: string
  /** 기준 문항 — 보통 학생이 방금 틀린 그 문제 */
  base: Problem
  pool: Problem[]
  studentId: string
  initial?: MasteryState
  onChange?: (s: MasteryState) => void
  onClose?: () => void
  /** 이 유형에 낼 문항이 아예 없을 때 — 다음 오답 유형(범위 모드) 또는 목록으로. 정복으로 치지 않는다 */
  onSkip?: () => void
  skipLabel?: string
  /** 어느 과정인가 — 답 입력 키패드를 초등/중등/고등에 맞춘다 */
  course?: string
  /** 🖨 이 유형을 문제지로 출력 — 풀다가 바로 종이판으로 (2026-11-16 명수쌤 «문제지로 출력도 할수있게») */
  onPrint?: () => void
  /** 🪜 선생님이 정한 시작 단계(학생 정보 masteryStart) — 처음 여는 유형이면 고르기 화면 없이 이 단계부터 */
  startFloor?: number
  /** 🏁 선생님이 정한 마무리 단계(학생 정보 masteryEnd) — 이 단계에서 2문제 연속 맞히면 유형 끝. 없으면 그 유형 꼭대기까지 (2026-12-06 명수쌤) */
  endFloor?: number
  /** ✏️ 선생님 화면 — 종이에 푼 답 채점으로 바로 (2026-11-29 윤자혜 선생님 «선생님이 채점하려면 어디로 들어가야 하는지 모름») */
  onGrade?: () => void
  /** 📝 백지 시험 열기(2026-11-23) */
  onBlank?: () => void
}) {
  // 🔴 저장된 상태는 빈 칸을 채워서 쓴다(normalizeMastery) — 덜 찬 상태로 화면이 죽던 것(2026-10-02 최다혜)
  // 처음 여는 유형인가(아직 한 문제도 안 푼 기록) — 아래 «시작 방식 고르기»와 같은 판정
  const fresh0 = (() => { const s0 = normalizeMastery(initial, studentId, typeId); return !s0 || (s0.log.length === 0 && s0.servedIds.length === 0 && !s0.mastered && !s0.lecDone) })()
  // 🔴 2026-11-29 윤자혜 선생님 «시작단계를 눌러도 처음영상보기부터 시작됨» — 예전엔 강의만 봐도(lecDone)·문제를 꺼내기만 해도(servedIds)
  //    «처음 여는 유형»이 아니게 되어 선생님이 정한 시작 단계가 무시되고 개념 강의부터 나왔다.
  //    → 아직 «답한 문제가 하나도 없으면»(log 0·마스터 아님) 선생님이 정한 시작 단계를 따른다. 본 강의 표시는 남긴다.
  const s00 = normalizeMastery(initial, studentId, typeId)
  const noAnswer = !s00 || (s00.log.length === 0 && !s00.mastered)
  // 🏁 꼭대기 = 유형이 가진 단계와 선생님이 정한 마무리 단계 중 낮은 쪽 (2026-12-06 명수쌤 «시작단계랑 마무리단계를 지정»)
  const top = useMemo(() => effectiveTop(topFloorOf(typeId, pool), endFloor), [typeId, pool, endFloor])
  const preset = noAnswer && typeof startFloor === 'number' ? Math.max(0, Math.min(startFloor, top)) as MasteryState['floor'] : null
  const replay0 = !!s00?.lecReplay
  const [state, setState] = useState<MasteryState>(() => {
    const st = preset !== null ? { ...newMastery(studentId, typeId, preset), ...(s00?.lecDone ? { lecDone: true } : {}) }
      : s00 ?? newMastery(studentId, typeId, 0)
    // 마무리 단계를 낮췄으면 그 위에 있던 학생은 마무리 단계로 맞춘다
    const st1 = st.floor > top && !st.mastered ? { ...st, floor: top, streak: 0 } : st
    if (!st1.lecReplay) return st1
    const { lecReplay: _r, ...rest } = st1; void _r
    return rest
  })
  // 🪜 시작 단계 — 선생님이 정한 값이 먼저, 없으면 학생이 고른 값(state.start). 틀려도 이 밑(개념 강의 빼고)으로는 내려가지 않는다
  const startF = Math.min(top, typeof startFloor === 'number' ? startFloor : (state.start ?? 0))
  // 🚪 시작 방식 고르기 (2026-11-26 명수쌤 «두가지 다 만들어줘 따로 개념부터 필요한 학생은 개념부터가게»)
  //    · 개념부터   — 0층(개념 강의·이론노트 → 빈칸)부터 차근차근 (종전 방식)
  //    · 대표문제부터 — 이 유형의 기준(표준) 문제부터. 틀리면 개념으로 내려가고, 맞히면 위로 (step 규칙 그대로)
  //    처음 들어온 유형(저장된 기록이 없을 때)만 묻는다. 고르기 전에는 기록을 저장하지 않는다.
  //    («기록 없음»으로 판단하면 안 된다 — 위 화면이 처음 들어온 유형에도 빈 기록을 만들어 넘겨 준다. 아직 한 문제도 안 푼 기록이면 묻는다)
  const [needChoice, setNeedChoice] = useState(() => fresh0 && preset === null)
  const [current, setCurrent] = useState<Problem | null>(null)
  const [picked, setPicked] = useState<number | null>(null)   // 객관식 선택
  const [input, setInput] = useState('')                      // 주관식 학생 답
  const [sel, setSel] = useState('')                          // 정답이 여럿인 객관식 — 고른 보기 「①,③」
  const [partVals, setPartVals] = useState<string[]>([])      // 답이 여럿인 주관식 — 칸별 입력
  const [judged, setJudged] = useState<boolean | null>(null)  // 자동 채점 결과
  const [revealed, setRevealed] = useState(false)
  const [msg, setMsg] = useState<string>('')
  const [event, setEvent] = useState<string>('')
  // 🧍 오답 뒤 흐름(2026-11-23) — 정답은 단계별 풀이에서야 처음 보인다
  const [wrongStage, setWrongStage] = useState<WrongStage>('tag')
  const [wrongTag, setWrongTag] = useState<WrongTag | null>(null)
  const [soloDone, setSoloDone] = useState(false)
  // 💡 풀기 전에 힌트를 봤나(2026-11-24) — 보고 맞히면 승강(연속 정답·혼자 정답률)에 안 들어간다
  const [preHint, setPreHint] = useState(false)

  // ✏️ 문제 위 필기 (2026-10-09 명수쌤 「학생이 수학 승강제풀이를 패드로 하는데 풀이를 쓸 수 없대」)
  //    학습지 풀이 화면(StudentSolve)에는 펜 필기가 있는데 **승강제 화면에는 쓸 자리가 아예 없었다.**
  //    같은 InkCanvas 를 문제 위 + 그 아래 빈 풀이 칸에 깐다. 규칙도 학습지와 같다 —
  //    펜(또는 지우개)을 «골라야» 써지고, 안 골랐을 때는 터치가 통과해 화면이 스크롤된다(10-03 명수쌤).
  //    필기는 이 기기 메모리에 문항별로만 둔다(서버로 보내지 않는다).
  const [tool, setTool] = useState<'none' | 'pen' | 'eraser'>('none')
  const [penSize, setPenSize] = useState(1)          // PEN_SIZES 인덱스
  const [penColor, setPenColor] = useState(PEN_COLORS[0])
  const [handWrite, setHandWrite] = useState(true)   // 손으로 쓰기 — 끄면 스타일러스(pen 포인터)만
  const [penSound, setPenSound] = useState(() => pencil.soundOn())
  const [penPop, setPenPop] = useState(false)
  const [inks, setInks] = useState<Record<string, Stroke[]>>({})
  // 📝 풀이 칸 — 계산이 없는 과목(국어·사회·역사·영어)은 문제 아래 빈 풀이 칸을 뺀다
  //    (2026-10-28 명수쌤 «국어나 사회등은 풀이칸이 필요없지않아?»). 펜은 남긴다 — 지문에 밑줄·메모용.
  const noWorkArea = ['국어', '사회', '도덕', '역사', '영어'].includes(subjectOfType(typeId) ?? '수학')
  const [redos, setRedos] = useState<Record<string, Stroke[]>>({})

  // 개념 빈칸 (0층)
  const blanks = useMemo(() => conceptBlanks(typeId), [typeId])
  // 🔴 2026-10-03 — 이 유형이 실제로 가진 난이도만큼만 사다리를 쓴다(「N단계 중 M단계」).
  //    난이도가 한 종류뿐인 유형까지 5단계를 억지로 올리면 같은 문제를 다섯 번 보게 된다.
  const [blankIdx, setBlankIdx] = useState(0)
  const [blankShown, setBlankShown] = useState(false)
  // 🎬 개념 영상(2026-10-17 명수쌤 «빈칸 개념 확인 옆에 [개념 영상 보기]») — 지금 개념카드 영상이 먼저, 없으면 이 유형의 다른 카드 영상
  const conceptVideo = useConceptVideo([blanks[blankIdx]?.conceptId, ...blanks.map((x) => x.conceptId)])
  // 🎓 유형별 개념 강의(영상 + GPT 이론노트) — 0층에서 빈칸보다 먼저 (2026-10-29 명수쌤 «0단계가 강의와 지피티 이론노트 그다음 빈칸»)
  const lecture = useTypeLecture(typeId)
  // 🔴 2026-11-29 윤자혜 선생님 «이어서를 눌러도 처음으로 돌아감» — 0층에 다시 들어오면 강의를 이미 봤어도(lecDone) 늘 강의 0:00부터,
  //    개념 빈칸도 늘 1번부터였다. → 다시 열 때는 강의를 본 학생이면 빈칸으로, 빈칸은 하던 번호(blankAt)부터 잇는다.
  //    (풀다가 틀려 0층으로 내려오는 순간은 종전대로 강의부터 — 2026-10-29 명수쌤 «틀리면 개념강의부터»)
  const [lecStage, setLecStage] = useState<'lec' | 'blank'>(() => (state.floor === 0 && state.lecDone && !replay0 ? 'blank' : 'lec'))
  // ⏯ 강의 본 곳 — 이 기기엔 5초마다(빠름), 학생 기록엔 멈출 때만(기기를 바꿔도 이어지게) 적는다
  const lecKey = studentId && studentId !== 'me' ? `${studentId}:lec-at:${typeId}` : null
  const lecStart = Math.max(state.lecAt ?? 0, (lecKey ? readSticky<number>(lecKey) : undefined) ?? 0)
  const onLecProgress = (sec: number, paused: boolean) => {
    const t = Math.floor(sec)
    if (lecKey) writeSticky(lecKey, t)
    if (paused) setState((s) => (s.lecAt === t ? s : { ...s, lecAt: t }))
  }

  // 🪜 오늘 몫 — 하루 문제 수에 닿으면 그날은 여기서 멈춘다(= 한 세트). 2026-10-06 명수쌤 지시.
  //    과목을 가리지 않고 합쳐 센다. 지금 유형은 store 에 저장되기 전 값이 정확하니 직접 세어 더한다.
  const { masteries, studentAppConfig } = useStore()
  const [extend, setExtend] = useState(false)        // 「조금 더 풀기」를 누르면 오늘은 상한을 풀어 준다
  const solvedHere = useMemo(() => {
    const today = dateKey(new Date())
    return state.log.filter((l) => l?.at && dateKey(l.at) === today).length
  }, [state.log])
  const sets: TodaySet = useMemo(
    () => todaySet(masteries, studentId, studentAppConfig.masteryDailyCap,
      { exceptTypeId: typeId, extraToday: solvedHere }),
    [masteries, studentId, studentAppConfig.masteryDailyCap, typeId, solvedHere],
  )
  const capped = sets.full && !extend
  // 🔴 아래 「층이 바뀌면 문제를 뽑는다」 useEffect 가 capped 를 의존성에 넣으면, 상한에 닿는 순간
  //    다시 돌면서 **풀고 있던 문제를 치워 버린다**(마지막 문제의 해설을 못 본다).
  //    그래서 ref 로만 읽는다 — 다음에 뽑으러 올 때 비로소 막힌다.
  const cappedRef = useRef(capped)
  useEffect(() => { cappedRef.current = capped }, [capped])

  // 층이 바뀌면 그 층의 문제를 새로 뽑는다
  // 🔴 2026-10-01: 새로고침·앱 재시작 뒤에도 **풀던 그 문제**로 돌아온다(같은 층·같은 진행 수일 때만).
  const curKey = studentId && studentId !== 'me' ? `${studentId}:ladder-cur:${typeId}` : null
  // 🔴 2026-11-28 윤자혜 선생님 «강의 다 봤는데도 넘어가지 않아요» — 이 효과는 문항 목록(pool·base)이 다시 그려질 때도
  //    돈다. 그때마다 0층을 «강의»로 되돌려서, 저장·동기화로 화면이 다시 그려지면 [개념 빈칸으로]를 눌러도 강의로
  //    튕겨 돌아갔다. 0층 화면(강의·빈칸 차례)은 «층이 실제로 바뀔 때»만 처음으로 돌린다.
  const lastFloor = useRef<number | null>(null)
  useEffect(() => {
    const opening = lastFloor.current === null
    const floorChanged = lastFloor.current !== state.floor
    lastFloor.current = state.floor
    if (state.floor === 0) {
      if (opening) {
        // 다시 열기 — 강의를 봤으면 빈칸으로, 빈칸은 하던 번호부터 (위 lecStage 초기값과 같은 판정)
        setBlankIdx(typeof state.blankAt === 'number' && state.blankAt > 0 ? state.blankAt : 0)
        setLecStage(state.lecDone && !replay0 ? 'blank' : 'lec')
      } else if (floorChanged) {
        setPicked(null); setRevealed(false); setInput(''); setSel(''); setPartVals([]); setJudged(null)
        setCurrent(null); setBlankIdx(0); setBlankShown(false); setLecStage('lec')
      }
      return
    }
    setPicked(null); setRevealed(false); setInput(''); setSel(''); setPartVals([]); setJudged(null)
    setWrongStage('tag'); setWrongTag(null); setSoloDone(false); setPreHint(false)
    // 오늘 몫을 다 썼으면 다음 문제를 뽑지 않는다 — 뽑아 두면 servedIds 에 들어가 내일 그 문제를 잃는다
    if (cappedRef.current) { setCurrent(null); return }
    const kept = curKey ? readSticky<{ floor: number; n: number; pid: string }>(curKey) : undefined
    const again = kept && kept.floor === state.floor && kept.n === state.servedIds.length
      ? pool.find((p) => p.id === kept.pid) : undefined
    const next = again ?? pickForFloor(state, base, pool)
    setCurrent(next)
    if (curKey && next) writeSticky(curKey, { floor: state.floor, n: state.servedIds.length, pid: next.id })
  }, [state.floor, state.servedIds.length, base, pool])   // eslint-disable-line react-hooks/exhaustive-deps

  // 저장된 빈칸 번호가 지금 빈칸 수보다 크면(개념 정리가 바뀜) 1번부터
  useEffect(() => { if (blanks.length && blankIdx >= blanks.length) setBlankIdx(0) }, [blanks.length, blankIdx])

  // 🔴 12/02 점검: 열자마자 이 기기에 남은 기록을 그대로 저장해, 다른 기기에서 더 풀었거나 선생님이 종이 채점한 기록을 옛 것으로 덮었다.
  //    → 열릴 때는 저장하지 않고, 풀이로 상태가 실제로 바뀐 뒤에만 저장한다.
  const openedState = useRef(state)
  useEffect(() => { if (!needChoice && state !== openedState.current) onChange?.(state) }, [state, needChoice])          // eslint-disable-line react-hooks/exhaustive-deps

  function apply(r: ReturnType<typeof step>) {
    setState(r.next); setMsg(r.message); setEvent(r.event)
  }

  // 매쓰플랫 문항은 보기가 **이미지 안에** 있어 choices 배열이 없다.
  // 그래도 객관식이면 ①~⑤ 버튼을 줘야 한다 — 안 그러면 학생이 식을 통째로 타이핑해야 한다.
  const isChoice = !!current && isChoiceQ(current)   // 12/02: 정답이 번호로 읽힐 때만 번호 단추(그림 정답 객관식은 스스로 채점)
  // 🔴 2026-09-29 명수쌤 「승강제 문제 답 두 개 입력하는 거 답 하나만 입력이 된대」 —
  //    보기를 누르는 즉시 그 한 개로 채점해서 정답이 둘인 객관식은 무엇을 눌러도 오답이었다.
  //    → 정답이 여럿이면 보기를 켜고 끈 뒤 [제출]. 주관식도 답이 여럿이면((가)·(나), `a, b`) 칸을 나눠 받는다.
  const multi = isChoice && choiceAnswerCount(current?.answer) > 1
  const labeled = current && !isChoice ? answerParts(current.answer) : null
  const plain = current && !isChoice && !labeled ? plainAnswerParts(current.answer) : null
  const nParts = labeled?.length ?? plain?.length ?? 0
  const joinedParts = labeled ? joinAnswerParts(partVals, current?.answer) : plain ? joinPlainParts(partVals) : ''
  // ✍️ 답 입력을 간단하게 (2026-10-06 명수쌤 「학생들이 정답입력을 간단히 할 수 있게 해줘」)
  //    · 키패드 — 숫자·√·제곱·분수·ㄱㄴㄷ·㉠㉡·단위를 눌러서 넣는다(태블릿 OS 키보드를 안 띄워도 된다)
  //    · 단위 — 정답이 「6[cm]」처럼 단위로 끝나면 cm 은 칸 밖에 미리 적어 주고 «숫자만» 받는다.
  //      실측(2026-10-06): 주관식 정답 219,431개 중 54,803개(25.0%)가 이 모양이다.
  const kp = levelFromCourse(course)
  const unit = current && !isChoice && nParts === 0 ? answerUnit(current.answer) : null

  // 필기 조작 (지금 문항)
  const inkId = current?.id ?? ''
  const myInk = inks[inkId] ?? []
  const myRedo = redos[inkId] ?? []
  function pushStroke(s: Stroke) {
    setInks(prev => ({ ...prev, [inkId]: [...(prev[inkId] ?? []), s] }))
    setRedos(prev => ({ ...prev, [inkId]: [] }))
  }
  function undoInk() {
    if (myInk.length === 0) return
    setInks(prev => ({ ...prev, [inkId]: myInk.slice(0, -1) }))
    setRedos(prev => ({ ...prev, [inkId]: [...myRedo, myInk[myInk.length - 1]] }))
  }
  function redoInk() {
    if (myRedo.length === 0) return
    setRedos(prev => ({ ...prev, [inkId]: myRedo.slice(0, -1) }))
    setInks(prev => ({ ...prev, [inkId]: [...myInk, myRedo[myRedo.length - 1]] }))
  }
  function clearInk() {
    if (myInk.length === 0) return
    if (!confirm('이 문제의 필기를 모두 지울까요?')) return
    setInks(prev => ({ ...prev, [inkId]: [] }))
    setRedos(prev => ({ ...prev, [inkId]: [] }))
  }
  // 📒 회독 칸 — 이 문항을 지금까지 몇 번 풀어 몇 번 맞혔나(승강제·다시 풀기 기록에서 센다. 읽기만) (2026-12-01)
  const hoedok = useHoedok(studentId, typeId)
  const curHoedok = current ? hoedok.find((r) => r.problemId === current.id) : undefined
  const toolBtn = (on: boolean) =>
    `flex h-9 w-9 items-center justify-center rounded-lg border text-sm font-bold transition ${
      on ? 'border-pine bg-pine text-paper' : 'border-line bg-white text-ink2 hover:text-ink'}`

  // 🔴 12/03 점검: 틀린 뒤 «해설을 봤습니다»를 안 누르고 닫거나 새로고침하면 오답이 안 남고, 정답·해설을 본 그 문제가 다시 나왔다.
  //    → 틀린 순간 이 기기에 표시해 두고, 다시 열어 같은 문제가 뜨면 그때 오답으로 기록하고 개념으로 내려간다.
  const pendKey = curKey ? `gsg-mastery-pendwrong:${curKey}` : null
  useEffect(() => {
    if (!pendKey || !current || judged !== null) return
    let pid: string | null = null
    try { pid = localStorage.getItem(pendKey) } catch { /* 저장소를 못 쓰는 기기 */ }
    if (pid && pid === current.id) mark(false)
  }, [current?.id])   // eslint-disable-line react-hooks/exhaustive-deps

  function mark(correct: boolean, tag?: WrongTag, base: MasteryState = state) {
    if (!current) return
    if (pendKey) try { localStorage.removeItem(pendKey) } catch { /* 무시 */ }
    apply(step(base, current.id, correct, new Date().toISOString(), top, startF, tag, preHint))
  }

  // 🧍 혼자 다시 풀어 보기에 낼 «같은 유형 다른 문제» (숫자·조건이 다른 쌍둥이 문항)
  const soloP = useMemo(
    () => (current && judged === false ? pickSolo(typeId, pool, current.id, state) : null),
    [current?.id, judged]    // eslint-disable-line react-hooks/exhaustive-deps
  )
  const hint = useMemo(() => (current ? hintOf(current, typeId) : ''), [current?.id, typeId])   // eslint-disable-line react-hooks/exhaustive-deps

  // 🔁 1·3·7일 뒤 재확인 — 차례가 된 것이 있으면 문제 풀이보다 먼저 낸다
  const nowIso = new Date().toISOString()
  const dueItem = judged === null ? dueRecheck(state, nowIso) : undefined
  const recheckP = useMemo(
    () => (dueItem ? pickSolo(typeId, pool, dueItem.fromId, state) : null),
    [dueItem?.due, dueItem?.day, dueItem?.fromId, state.solo?.length]   // eslint-disable-line react-hooks/exhaustive-deps
  )
  // 낼 문제가 아예 없는 재확인은 승급을 영원히 막지 않도록 조용히 닫는다
  useEffect(() => {
    if (dueItem && !recheckP) setState((st) => ({ ...st, recheck: (st.recheck ?? []).map((r) => (r.due === dueItem.due && r.day === dueItem.day && r.fromId === dueItem.fromId ? { ...r, done: true } : r)) }))
  }, [dueItem?.due, dueItem?.day, recheckP?.id])   // eslint-disable-line react-hooks/exhaustive-deps

  /** 학생 답을 채점한다. **맞으면 곧바로 다음 단계로 넘어간다.**
   *  틀렸을 때만 정답·해설을 띄우고 [다음 문제로] 를 한 번 누르게 한다 —
   *  틀린 문제의 해설을 못 보고 넘어가면 사다리를 타는 뜻이 없다. */
  function judge(answer: string) {
    if (!current || judged !== null) return
    const ok = autoCorrect(current, answer)
    setJudged(ok)
    setRevealed(true)
    if (ok) mark(true)
    else if (pendKey) try { localStorage.setItem(pendKey, current.id) } catch { /* 무시 */ }
  }

  // ── 시작 방식 고르기 ──────────────────────────────────────────────────
  if (needChoice) {
    const repFloor = Math.min(2, top) as MasteryState['floor']
    return (
      <Frame typeName={typeName} studentId={studentId} typeId={typeId} state={state} top={top} sets={sets} onClose={onClose} onPrint={onPrint} onGrade={onGrade} onBlank={onBlank}>
        <div className="py-6 text-center">
          <p className="text-base font-black text-pine-dark">어떻게 시작할까요?</p>
          <div className="mx-auto mt-4 flex max-w-sm flex-col gap-3">
            <button type="button"
              onClick={() => { setState(newMastery(studentId, typeId, 0)); setNeedChoice(false) }}
              className="rounded-xl border-2 border-pine bg-white px-4 py-3 text-left hover:bg-pine-soft/40">
              <div className="text-sm font-black text-pine-dark">📘 개념부터</div>
              <div className="mt-0.5 text-xs text-ink2">개념 강의와 빈칸 확인부터 차근차근 올라갑니다.</div>
            </button>
            <button type="button"
              onClick={() => { setState(newMastery(studentId, typeId, repFloor)); setNeedChoice(false) }}
              className="rounded-xl border-2 border-line bg-white px-4 py-3 text-left hover:bg-paper2">
              <div className="text-sm font-black text-ink">🎯 대표문제부터</div>
              <div className="mt-0.5 text-xs text-ink2">대표 문제부터 풉니다. 틀리면 개념으로 내려가고, 맞히면 위로 올라갑니다.</div>
            </button>
          </div>
        </div>
      </Frame>
    )
  }

  // ── 마스터 / 선생님 호출 ──────────────────────────────────────────────
  if (state.mastered) {
    // 🎉 막 마스터한 순간(event '마스터')에만 색종이·축하음 — 다시 들어올 때는 조용히(2026-11-26 명수쌤 «성취감을 느낄수있게»)
    const fresh = event === '마스터'
    return (
      <Frame typeName={typeName} studentId={studentId} typeId={typeId} state={state} top={top} sets={sets} onClose={onClose} onPrint={onPrint} onGrade={onGrade} onBlank={onBlank}>
        {fresh && <Celebrate />}
        <div className="py-10 text-center">
          <div className={`text-5xl ${fresh ? 'animate-bounce' : ''}`}>🏆</div>
          <p className="mt-3 text-xl font-black text-pine-dark">이 유형을 마스터했습니다!</p>
          <p className="mt-1 text-sm text-ink2">{FLOOR_NAME[top]} 단계까지 연속으로 맞혔습니다. 정말 잘했어요.</p>
          <Trail state={state} />
          {/* 🏁 끝낸 유형은 다시 내지 않고 다음 유형으로 (2026-12-06 명수쌤) — 닫기가 정복한 유형 다음 것을 연다 */}
          <button type="button" onClick={onClose}
            className="mt-5 rounded-lg bg-pine px-5 py-2.5 text-sm font-bold text-paper hover:brightness-110">
            {skipLabel === '목록으로' ? '목록으로' : '다음 유형으로 →'}
          </button>
        </div>
      </Frame>
    )
  }
  if (state.needsTeacher) {
    return (
      <Frame typeName={typeName} studentId={studentId} typeId={typeId} state={state} top={top} sets={sets} onClose={onClose} onPrint={onPrint} onGrade={onGrade} onBlank={onBlank}>
        <div className="py-8 text-center">
          <div className="text-3xl">🙋</div>
          <p className="mt-3 text-base font-black text-amber">선생님을 불러 주세요</p>
          <p className="mt-1 text-sm text-ink2">{msg}</p>
          <p className="mt-3 text-xs text-ink2">혼자 더 푸는 것보다 설명을 한 번 듣는 것이 빠릅니다.</p>
          <Trail state={state} />
          <button type="button"
            onClick={() => { setState({ ...state, needsTeacher: false, missStreak: 0, missAtFloor: 0 }); setMsg('') }}
            className="mt-4 rounded-lg border border-line px-4 py-2 text-sm hover:bg-paper2">
            설명 들었습니다 — 이어서 풀기
          </button>
        </div>
      </Frame>
    )
  }

  // ── 🔁 재확인 차례 ────────────────────────────────────────────────────
  if (dueItem && recheckP) {
    return (
      <Frame typeName={typeName} studentId={studentId} typeId={typeId} state={state} top={top} sets={sets} onClose={onClose} onPrint={onPrint} onGrade={onGrade} onBlank={onBlank}>
        <div className="mb-3 rounded-lg border border-amber bg-amber/10 px-3 py-2 text-xs font-semibold text-amber">
          📅 {dueItem.day}일 전에 «{dueItem.tag}»로 틀렸던 유형이에요. 힌트 없이 혼자 풀어 보세요.
        </div>
        <SoloSolve key={recheckP.id + dueItem.day} p={recheckP} course={course} doneLabel="확인 끝 — 이어서 풀기"
          onDone={(ok) => setState((st) => finishRecheck(st, dueItem, recheckP.id, ok, new Date().toISOString(), st.floor))} />
      </Frame>
    )
  }

  // ── 오늘 몫을 다 썼다 ─────────────────────────────────────────────────
  // 🔴 마스터·선생님 호출보다 «뒤»에 둔다 — 마지막 문제로 마스터했으면 축하를 먼저 보여 준다.
  //    개념 빈칸(0층)보다는 «앞»이다. 상한에 닿았는데 새 유형의 개념만 계속 넘기게 두면 끊은 뜻이 없다.
  if (capped && judged === null && !revealed) {
    return (
      <Frame typeName={typeName} studentId={studentId} typeId={typeId} state={state} top={top} sets={sets} onClose={onClose} onPrint={onPrint} onGrade={onGrade} onBlank={onBlank}>
        <div className="py-8 text-center">
          <div className="text-3xl">🌙</div>
          <p className="mt-3 text-base font-black text-pine-dark">오늘 몫을 다 풀었어요</p>
          <p className="mt-1 text-sm text-ink2">
            {sets.setNo}세트 · 오늘 {sets.done}문제 — 수고했어요.
          </p>
          <p className="mt-3 text-xs leading-relaxed text-ink2">
            여기까지 푼 것은 그대로 남아 있어요.<br />
            다음에 오면 <b>이 자리에서 이어서</b> 다음 세트를 풉니다.
          </p>
          <Trail state={state} />
          <div className="mt-4 flex flex-col items-center gap-2">
            {onClose && (
              <button type="button" onClick={onClose}
                className="w-full rounded-lg bg-pine py-2.5 text-sm font-bold text-paper hover:bg-pine-dark">
                오늘은 여기까지
              </button>
            )}
            <button type="button" onClick={() => setExtend(true)}
              className="text-[11px] text-ink2 underline hover:text-ink">
              조금 더 풀기
            </button>
          </div>
        </div>
      </Frame>
    )
  }

  // ── 0층: 개념 빈칸 ────────────────────────────────────────────────────
  if (state.floor === 0 && lecture === undefined) {
    return (
      <Frame typeName={typeName} studentId={studentId} typeId={typeId} state={state} top={top} sets={sets} onClose={onClose} onPrint={onPrint} onGrade={onGrade} onBlank={onBlank}>
        <div className="py-10 text-center text-sm text-ink2">개념 강의를 불러오는 중…</div>
      </Frame>
    )
  }
  if (state.floor === 0 && lecture && lecStage === 'lec') {
    return (
      <Frame typeName={typeName} studentId={studentId} typeId={typeId} state={state} top={top} sets={sets} onClose={onClose} onPrint={onPrint} onGrade={onGrade} onBlank={onBlank}>
        {msg && <Banner event={event} msg={msg} />}
        <TypeLecture lecture={lecture} watched={!!state.lecDone} startAt={lecStart} onProgress={onLecProgress}
          onWatched={() => setState((s) => (s.lecDone ? s : { ...s, lecDone: true }))}
          onNext={() => setLecStage('blank')} />
      </Frame>
    )
  }
  if (state.floor === 0) {
    const b: ConceptBlank | undefined = blanks[blankIdx] ?? blanks[0]
    return (
      <Frame typeName={typeName} studentId={studentId} typeId={typeId} state={state} top={top} sets={sets} onClose={onClose} onPrint={onPrint} onGrade={onGrade} onBlank={onBlank}>
        {msg && <Banner event={event} msg={msg} />}
        {!b ? (
          <div className="py-8 text-center text-sm text-ink2">
            이 유형에 연결된 개념 정리가 없습니다.
            <button type="button" onClick={() => apply(passConcept({ ...state, blankAt: undefined }, top, startF))}
              className="mt-3 block w-full rounded-lg bg-pine py-2.5 text-sm font-bold text-paper">
              {FLOOR_NAME[resumeFloorFor(startF, top)]} 문제부터 시작하기
            </button>
          </div>
        ) : (
          <div>
            <p className="flex items-center gap-1.5 text-xs font-bold text-pine-dark">
              <span className={`rounded px-1.5 py-0.5 text-[11px] ${
                b.kind === '공식' ? 'bg-amber-100 text-amber-800' : 'bg-sky-100 text-sky-800'}`}>
                {b.kind}
              </span>
              {b.title} · 개념 확인 {Math.min(blankIdx, blanks.length - 1) + 1}/{blanks.length}
              {lecture && (
                <button type="button" onClick={() => setLecStage('lec')}
                  className="ml-auto shrink-0 rounded-md border border-line bg-white px-2 py-0.5 text-[11px] font-bold text-ink2 hover:bg-paper2">
                  🎓 개념 강의 다시 보기
                </button>
              )}
            </p>
            <div className="mt-3 rounded-xl border border-line bg-paper2/40 p-4 text-[15px] leading-relaxed">
              <MathText text={blankShown ? b.full : b.text} />
            </div>
            {blankShown && (
              <div className="mt-2 rounded-lg bg-pine-soft px-3 py-2 text-sm">
                <span className="font-bold text-pine-dark">답 </span>
                <MathText text={b.kind === '공식' ? `$${b.answer}$` : b.answer} />
              </div>
            )}
            {!blankShown ? (
              <div className="mt-3 flex gap-2">
                <button type="button" onClick={() => setBlankShown(true)}
                  className="flex-1 rounded-lg border border-pine py-2.5 text-sm font-bold text-pine hover:bg-pine-soft">
                  {b.kind === '공식' ? '빈칸에 들어갈 식 확인하기' : '빈칸에 들어갈 말 확인하기'}
                </button>
                {conceptVideo && <ConceptVideoButton video={conceptVideo} />}
              </div>
            ) : (
              <div className="mt-3 flex gap-2">
                {conceptVideo && <ConceptVideoButton video={conceptVideo} />}
                <button type="button"
                  onClick={() => {
                    if (blankIdx + 1 < blanks.length) {
                      const nx = blankIdx + 1
                      setBlankIdx(nx); setBlankShown(false)
                      setState((s) => ({ ...s, blankAt: nx }))   // 나갔다 와도 이 번호부터
                    }
                    else apply(passConcept({ ...state, blankAt: undefined }, top, startF))
                  }}
                  className="flex-1 rounded-lg bg-pine py-2.5 text-sm font-bold text-paper hover:bg-pine-dark">
                  {blankIdx + 1 < blanks.length ? '다음 개념' : `개념 확인 완료 — ${FLOOR_NAME[resumeFloorFor(startF, top)]} 문제로`}
                </button>
              </div>
            )}
          </div>
        )}
      </Frame>
    )
  }

  // ── 1~4층: 문제 풀이 ──────────────────────────────────────────────────
  return (
    <Frame typeName={typeName} studentId={studentId} typeId={typeId} state={state} top={top} sets={sets} onClose={onClose} onPrint={onPrint} onGrade={onGrade} onBlank={onBlank}>
      {msg && <Banner event={event} msg={msg} />}
      {!current ? (
        <div className="py-10 text-center text-sm text-ink2">
          이 유형은 아직 풀 문제가 없습니다.
          <div className="mt-2 text-xs">문제은행에 이 유형 문항이 들어오면 다시 이어서 할 수 있어요.</div>
          {/* 🔴 2026-10-02 명수쌤: 낼 문제가 0이면 빈 화면 대신 다음으로 — 범위 모드면 다음 오답 유형, 아니면 목록. 정복으로 치지 않는다 */}
          {onSkip && (
            <button type="button" onClick={onSkip}
              className="mt-4 rounded-lg bg-pine px-4 py-2 text-sm font-bold text-paper hover:brightness-110">
              {skipLabel ?? '다음 오답 유형으로 →'}
            </button>
          )}
        </div>
      ) : (
        <div>
          <div className="mb-2 flex items-center gap-2 text-xs">
            <span className="rounded bg-pine-soft px-2 py-0.5 font-bold text-pine-dark">
              {FLOOR_NAME[state.floor]}
            </span>
            <span className="rounded bg-paper2 px-2 py-0.5">{DIFF_LABEL[current.diff]}</span>
            <span className="text-ink2">{FLOOR_DESC[state.floor]}</span>
            <span className="rounded bg-paper2 px-2 py-0.5 tabular-nums text-ink2" data-hoedok-chip title="문항번호로 풀이 기록과 다시 풀기가 이어집니다">
              문항번호 {problemNo(current.id)} · 회독 {curHoedok?.ok ?? 0}/{curHoedok?.n ?? 0}
            </span>
            {canSkip(curHoedok) && (
              <span className="rounded bg-pine-soft px-2 py-0.5 font-bold text-pine-dark" data-hoedok-pass>✅ {HOEDOK_PASS}번 맞힌 문제 — 이 문제는 넘어가도 됩니다</span>
            )}
            {/* ❓ 학생 화면에서만 보인다(선생님 화면의 승강제는 학생 컨텍스트가 없어 버튼이 안 그려진다) */}
            <span className="ml-auto">
              {!(judged === false && (wrongStage === 'tag' || wrongStage === 'hint')) && <AskProblemButton p={current} where="승강제" label={`${typeName} · ${FLOOR_NAME[state.floor]}`}
                studentAnswer={judged !== null ? (picked !== null ? '①②③④⑤⑥⑦⑧⑨⑩'[picked] : sel || input.trim() || undefined) : undefined}
                correct={judged === null ? undefined : judged === true} />}
            </span>
          </div>

          <div className="rounded-xl border border-line p-4">
            {/* ✏️ 필기 도구줄 — 학습지 풀이 화면과 같은 단추(↶ ↷ 펜 지우개 🗑 + 펜 설정) */}
            <div className="mb-2 flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-ink2">
                {tool === 'none' ? (noWorkArea ? '✏️ 펜을 누르면 문제 위에 밑줄·메모를 할 수 있어요' : '✏️ 펜을 누르면 문제 위·아래 칸에 풀이를 쓸 수 있어요') : tool === 'pen' ? '✏️ 쓰는 중 — 펜을 한 번 더 누르면 펜 설정' : '◻ 지우는 중'}
              </span>
              <div className="grow" />
              <div className="relative flex items-center gap-1.5">
                <button type="button" onClick={undoInk} disabled={myInk.length === 0} title="되돌리기"
                  className={`${toolBtn(false)} disabled:opacity-30`}>↶</button>
                <button type="button" onClick={redoInk} disabled={myRedo.length === 0} title="다시하기"
                  className={`${toolBtn(false)} disabled:opacity-30`}>↷</button>
                <button type="button" onClick={() => { setTool('pen'); setPenPop(v => tool === 'pen' ? !v : false) }} title="펜 (다시 누르면 펜 설정)"
                  className={toolBtn(tool === 'pen')}>
                  <span style={tool === 'pen' ? undefined : { color: penColor }}>✏️</span>
                </button>
                <button type="button" onClick={() => { setTool('eraser'); setPenPop(false) }} title="지우개" className={toolBtn(tool === 'eraser')}>◻</button>
                <button type="button" onClick={clearInk} disabled={myInk.length === 0} title="전체 지우기"
                  className={`${toolBtn(false)} disabled:opacity-30`}>🗑</button>

                {/* 펜 설정 — 손으로 쓰기 · 연필 소리 · 굵기 5 · 색 5 */}
                {penPop && (
                  <div className="absolute right-0 top-11 z-40 w-64 rounded-2xl border border-line bg-white p-4 shadow-xl">
                    <div className="mb-3 flex items-center justify-between">
                      <b className="text-sm">펜 설정</b>
                      <label className="flex items-center gap-1.5 text-xs font-semibold text-ink2">
                        손으로 쓰기
                        <button type="button" onClick={() => setHandWrite(v => !v)} role="switch" aria-checked={handWrite}
                          title="끄면 스타일러스 펜으로만 필기돼요"
                          className={`h-5 w-9 rounded-full p-0.5 transition ${handWrite ? 'bg-pine' : 'bg-line'}`}>
                          <span className={`block h-4 w-4 rounded-full bg-white shadow transition ${handWrite ? 'translate-x-4' : ''}`} />
                        </button>
                      </label>
                    </div>
                    <div className="mb-3 flex items-center justify-between">
                      <span className="text-xs font-semibold text-ink2">✏️ 연필 소리</span>
                      <button type="button" onClick={() => { const v = !penSound; setPenSound(v); pencil.setSoundOn(v) }}
                        role="switch" aria-checked={penSound}
                        title="쓸 때 사각사각 소리가 나요. 교실이 시끄러우면 끄세요"
                        className={`h-5 w-9 rounded-full p-0.5 transition ${penSound ? 'bg-pine' : 'bg-line'}`}>
                        <span className={`block h-4 w-4 rounded-full bg-white shadow transition ${penSound ? 'translate-x-4' : ''}`} />
                      </button>
                    </div>
                    <div className="mb-3 flex items-center justify-between px-1">
                      {PEN_SIZES.map((sz, i) => (
                        <button type="button" key={i} onClick={() => setPenSize(i)}
                          className={`flex h-8 w-8 items-center justify-center rounded-lg ${penSize === i ? 'bg-paper2 ring-1 ring-pine' : 'hover:bg-paper2/60'}`}>
                          <span className="rounded-full bg-ink" style={{ width: sz * 2, height: sz * 2 }} />
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center justify-between px-1">
                      {PEN_COLORS.map(c => (
                        <button type="button" key={c} onClick={() => setPenColor(c)}
                          className={`flex h-9 w-9 items-center justify-center rounded-lg text-sm font-bold text-white ${penColor === c ? 'ring-2 ring-pine' : ''}`}
                          style={{ background: c }}>
                          {penColor === c ? '✓' : ''}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* 문제 본문 + 그 아래 빈 풀이 칸 — 둘 다 필기 캔버스 안이다.
                🔴 보기 버튼은 캔버스 «밖»에 둔다 — 펜을 고른 동안 캔버스가 터치를 받으므로 안에 두면 안 눌린다 */}
            <InkCanvas
              strokes={myInk}
              live
              tool={tool}
              color={penColor}
              size={PEN_SIZES[penSize]}
              handWrite={handWrite}
              onCommit={pushStroke}>
              {/* 보기는 아래에서 **클릭 버튼**으로 직접 그린다 — 여기서 또 그리면 두 번 나온다 */}
              <ProblemContent p={current} hideChoices />
              {!noWorkArea && (
                <div className="mt-3 flex h-72 items-start justify-end rounded-lg border border-dashed border-line/80 bg-paper2/20 p-2">
                  {myInk.length === 0 && <span className="text-[11px] text-ink2/60">풀이 칸</span>}
                </div>
              )}
            </InkCanvas>
            {isChoice && (
              <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2">
                {choiceSlots(current).map((c, i) => (
                  <button key={i} type="button" disabled={judged !== null}
                    onClick={() => { if (multi) setSel(v => toggleChoice(v, '①②③④⑤⑥⑦⑧⑨⑩'[i])); else { setPicked(i); judge('①②③④⑤⑥⑦⑧⑨⑩'[i]) } }}
                    className={`rounded-lg border px-3 py-1.5 text-sm ${
                      (multi ? sel.split(',').includes('①②③④⑤⑥⑦⑧⑨⑩'[i]) : picked === i) ? 'border-pine bg-pine-soft font-bold' : 'border-line hover:bg-paper2'
                    }`}>
                    {'①②③④⑤⑥⑦⑧⑨⑩'[i]}{c ? <> <MathText text={c} /></> : null}
                  </button>
                ))}
              </div>
            )}
            {multi && judged === null && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span className="text-xs text-ink2">정답이 여러 개인 문제예요 — 해당 번호를 모두 고른 뒤 제출해요</span>
                <button type="button" disabled={!sel} onClick={() => judge(sel)}
                  className="ml-auto rounded-lg bg-pine px-5 py-2 text-sm font-bold text-paper disabled:opacity-40">
                  제출
                </button>
              </div>
            )}
          </div>

          {/* 💡 풀기 전 힌트(2026-11-24) — 봐도 되지만, 보고 맞힌 문제는 승강에 안 들어간다 */}
          {judged === null && (
            !preHint ? (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button type="button" data-testid="pre-hint" onClick={() => setPreHint(true)}
                  className="rounded-lg border border-line bg-white px-3 py-1.5 text-xs font-bold text-ink2 hover:bg-paper2">
                  💡 막히면 힌트 보기
                </button>
                <span className="text-[11px] text-ink2">힌트를 보고 맞힌 문제는 승강에 안 들어가요 — {SOLO_RULE_MSG}</span>
              </div>
            ) : (
              <div data-testid="pre-hint-box" className="mt-3 rounded-lg border border-amber/40 bg-amber/5 p-2.5 text-sm">
                <span className="font-bold text-amber">힌트 </span><MathText text={hint} />
                <p className="mt-1 text-[11px] text-ink2">이 문제는 힌트를 봤어요 — 맞혀도 연속 정답·혼자 푼 정답률에 들어가지 않아요.</p>
              </div>
            )
          )}

          {/* 채점 — 학생이 답을 넣으면 **자동으로** 맞는지 보고 단계를 옮긴다 */}
          {judged === null && !isChoice && !isSelfGraded(current) && nParts > 0 && (
            <form className="mt-3 flex items-end gap-2"
              onSubmit={(e) => { e.preventDefault(); if (joinedParts) { setInput(joinedParts); judge(joinedParts) } }}>
              <div className="grid flex-1 gap-1.5">
                <span className="text-[11px] text-ink2">답이 {nParts}개인 문제예요 — 칸마다 하나씩 적어요</span>
                {Array.from({ length: nParts }, (_, k) => (
                  <div key={k} className="flex items-start gap-2">
                    {labeled && <span className="mt-2 w-8 shrink-0 text-sm font-bold text-ink2">({labeled[k].label})</span>}
                    <MathAnswerField
                      value={partVals[k] ?? ''} level={kp} width="w-40" placeholder={`답 ${k + 1}`}
                      defaultOpen={k === 0}
                      onChange={(v) => setPartVals(pv => { const n = [...pv]; n[k] = v; return n })}
                      onSubmit={() => { if (joinedParts) { setInput(joinedParts); judge(joinedParts) } }}
                    />
                  </div>
                ))}
              </div>
              <button type="submit" disabled={!joinedParts}
                className="rounded-lg bg-pine px-5 py-2.5 text-sm font-bold text-paper disabled:opacity-40">
                제출
              </button>
            </form>
          )}
          {judged === null && !isChoice && !isSelfGraded(current) && nParts === 0 && (
            <form className="mt-3"
              onSubmit={(e) => { e.preventDefault(); if (input.trim()) judge(input) }}>
              <div className="flex flex-wrap items-start gap-2">
                <MathAnswerField
                  value={input} onChange={setInput} level={kp} width="w-44" defaultOpen
                  hideUnits={!!unit} placeholder={unit ? '숫자만' : '답 입력'}
                  onSubmit={() => { if (input.trim()) judge(input) }}
                />
                {unit && <span className="mt-2 text-sm font-bold text-ink">{unit.label}</span>}
                <button type="submit" disabled={!input.trim()}
                  className="mt-0.5 rounded-lg bg-pine px-5 py-2.5 text-sm font-bold text-paper disabled:opacity-40">
                  제출
                </button>
              </div>
              {unit && (
                <span className="mt-1 block text-[11px] text-ink2">
                  단위 {unit.label}는 이미 적혀 있어요 — 숫자(값)만 넣으면 돼요
                </span>
              )}
            </form>
          )}

          {/* 정답이 이미지로만 오는 문항(서술형 등)은 기계가 못 읽는다 — 스스로 대조한다 */}
          {judged === null && !isChoice && isSelfGraded(current) && (
            !revealed ? (
              <button type="button" onClick={() => setRevealed(true)}
                className="mt-3 w-full rounded-lg border border-pine py-2.5 text-sm font-bold text-pine hover:bg-pine-soft">
                풀었습니다 — 정답 보기
              </button>
            ) : (
              <div className="mt-3 rounded-xl border border-line bg-paper2/40 p-3">
                <p className="text-xs text-ink2">이 문항은 자동 채점이 안 됩니다. 정답과 대조해 직접 표시해 주세요.</p>
                {/* 🔴 2026-11-28 점검: 매쓰플랫 정답이 «해설 참조»인 문항은 정답 칸에 «해설 참조»라고 찍힌 그림(answer.png)만 떠서
                    학생이 대조할 정답 없이 맞았어요/틀렸어요를 골랐다(해설은 «틀렸어요» 뒤에만 보였다).
                    → 정답이 그림이거나 비어 있으면(«.»·«해설 참조» 포함) 해설 그림을 바로 함께 보여 준다 */}
                {!noAnswerText(current.answer) && (isImgAnswer(String(current.answer ?? ''))
                  ? <img src={String(current.answer)} alt="정답" className="mt-2 max-h-16" />
                  : <div className="mt-2 whitespace-pre-wrap rounded-lg bg-white p-2 text-sm font-bold">{String(current.answer)}</div>)}
                {(noAnswerText(current.answer) || isImgAnswer(String(current.answer ?? ''))) && (current.solution
                  ? (current.solution.startsWith('http')
                      ? <img src={current.solution} alt="해설" className="mt-2 w-full max-w-[430px] rounded-lg bg-white" />
                      : <div className="mt-2 whitespace-pre-wrap rounded-lg bg-white p-2 text-sm leading-relaxed"><MathText text={current.solution} /></div>)
                  : noAnswerText(current.answer) && <div className="mt-2 rounded-lg bg-white p-2 text-sm text-ink2">이 문항은 정답이 등록되어 있지 않아요. 선생님께 확인받아 표시해 주세요.</div>)}
                <div className="mt-3 flex gap-2">
                  <button type="button" onClick={() => { setJudged(true); mark(true) }}
                    className="flex-1 rounded-lg bg-pine py-2.5 text-sm font-bold text-paper">맞았어요</button>
                  <button type="button" onClick={() => { setJudged(false); if (pendKey && current) try { localStorage.setItem(pendKey, current.id) } catch { /* 무시 */ } }}
                    className="flex-1 rounded-lg border border-amber py-2.5 text-sm font-bold text-amber">틀렸어요</button>
                </div>
              </div>
            )
          )}

          {/* 🧍 틀렸을 때 — 정답부터 보여 주지 않는다(2026-11-23 유튜브 조사 반영).
              ① 틀린 이유 한 번 누르기 → ② 힌트 보기 → ③ 단계별 풀이 보기(정답은 여기서) → ④ 혼자 다시 풀어 보기(힌트 없이 같은 유형 1문제) */}
          {judged === false && (
            <div className="mt-3 rounded-xl border border-clay/40 bg-red-50/60 p-3">
              <p className="text-sm font-bold text-clay">✕ 틀렸습니다</p>

              {wrongStage === 'tag' && (
                <div className="mt-2">
                  <p className="text-xs text-ink2">왜 틀렸을까요? 가장 가까운 것을 하나만 눌러 주세요.</p>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    {WRONG_TAGS.map((t) => (
                      <button key={t} type="button" onClick={() => { setWrongTag(t); setWrongStage('hint') }}
                        className="rounded-lg border border-clay/40 bg-white py-2.5 text-sm font-bold text-clay hover:bg-red-50">
                        {t}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {wrongStage !== 'tag' && wrongTag && (
                <p className="mt-1 text-[11px] text-ink2">틀린 이유: <b>{wrongTag}</b></p>
              )}

              {wrongStage === 'hint' && (
                <div className="mt-2">
                  <p className="text-xs text-ink2">정답은 아직 안 보여 드려요. 힌트를 보고 한 번 더 생각해 보세요.</p>
                  <HintBox hint={hint} onSteps={() => setWrongStage('steps')} />
                </div>
              )}

              {(wrongStage === 'steps' || wrongStage === 'solo') && (
                <div className="mt-2">
                  <div className="rounded-lg bg-white p-2 text-xs"><span className="font-bold text-pine-dark">힌트 </span><MathText text={hint} /></div>
                  <div className="mt-2 text-sm">
                    <b>정답</b>{' '}
                    {isImgAnswer(String(current.answer ?? ''))
                      ? <img src={String(current.answer)} alt="정답" className="inline-block max-h-6 align-middle" />
                      : <MathText text={String(current.answer ?? '')} />}
                  </div>
                  {current.solution && !current.solution.startsWith('http') && (
                    <SolutionText typeId={typeId} solution={current.solution} />
                  )}
                  {current.solution?.startsWith('http') && (
                    <img src={current.solution} alt="해설" className="mt-2 w-full max-w-[430px]" />
                  )}
                  {/* ✏️ 다음에 볼 점 한 줄(2026-12-06) — studyNotes 칸에만 저장, 승강제 기록은 그대로 */}
                  {studentId && studentId !== 'me' && <div className="mt-2"><NoteLine studentId={studentId} problemId={current.id} /></div>}
                </div>
              )}

              {wrongStage === 'steps' && (
                soloP ? (
                  <button type="button" onClick={() => setWrongStage('solo')}
                    className="mt-3 w-full rounded-lg bg-pine py-2.5 text-sm font-bold text-paper hover:bg-pine-dark">
                    혼자 다시 풀어 보기 — 힌트 없이 같은 유형 1문제
                  </button>
                ) : (
                  <button type="button" onClick={() => mark(false, wrongTag ?? undefined)}
                    className="mt-3 w-full rounded-lg bg-clay py-2.5 text-sm font-bold text-white">
                    풀이를 봤습니다 — 개념부터 다시
                  </button>
                )
              )}

              {wrongStage === 'solo' && soloP && !soloDone && (
                <div className="mt-3 border-t border-clay/30 pt-3">
                  <p className="mb-2 text-xs font-bold text-pine-dark">🧍 혼자 다시 풀어 보기 — 힌트도 해설도 없어요</p>
                  <SoloSolve key={soloP.id} p={soloP} course={course} doneLabel="결과 기록하고 개념부터 다시"
                    onDone={(ok) => {
                      setSoloDone(true)
                      const now = new Date().toISOString()
                      const withSolo = addSolo(state, { at: now, kind: '혼자', problemId: soloP.id, correct: ok, floor: state.floor, ...(wrongTag ? { tag: wrongTag } : {}) })
                      mark(false, wrongTag ?? undefined, withSolo)
                    }} />
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </Frame>
  )
}

/** 정답 칸에 실제 정답이 없는가 — 빈칸·«.»·«해설 참조»·«풀이 참조» (매쓰플랫 서술형 등) */
function noAnswerText(answer: unknown): boolean {
  const a = String(answer ?? '').trim()
  return a === '' || a === '.' || /^(해설|풀이)\s*참조\.?$/.test(a)
}

function HintBox({ hint, onSteps }: { hint: string; onSteps: () => void }) {
  const [shown, setShown] = useState(false)
  return !shown ? (
    <button type="button" onClick={() => setShown(true)}
      className="mt-2 w-full rounded-lg border border-pine bg-white py-2.5 text-sm font-bold text-pine hover:bg-pine-soft">힌트 보기</button>
  ) : (
    <div className="mt-2">
      <div className="rounded-lg bg-white p-2.5 text-sm"><span className="font-bold text-pine-dark">힌트 </span><MathText text={hint} /></div>
      <button type="button" onClick={onSteps}
        className="mt-2 w-full rounded-lg border border-line bg-white py-2.5 text-sm font-bold text-ink2 hover:bg-paper2">
        그래도 모르겠어요 — 단계별 풀이 보기
      </button>
    </div>
  )
}

// ── 껍데기 ────────────────────────────────────────────────────────────────

function Frame({ typeName, studentId, typeId, state, top, sets, onClose, onPrint, onGrade, onBlank, children }: {
  typeName: string; studentId: string; typeId: string; state: MasteryState; top: Floor
  sets?: TodaySet                      // 🪜 오늘 몫 — 몇 세트째 · 오늘 몇/몇 문제
  onClose?: () => void; onPrint?: () => void; onGrade?: () => void; onBlank?: () => void; children: React.ReactNode
}) {
  const pct = progressPercent(state, top)
  const steps = Array.from({ length: top + 1 }, (_, i) => i as Floor)
  return (
    <div className="rounded-2xl border border-line bg-white p-5">
      <div className="mb-3 flex items-center gap-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-black">🪜 {typeName}</p>
          <p className="text-[11px] text-ink2">
            {top + 1}단계 중 {state.floor + 1}단계 · {FLOOR_NAME[state.floor]} · 연속 {state.streak}/{UP_STREAK}
            {state.log.length > 0 && ` · 지금까지 ${state.log.length}문제`}
          </p>
          {(() => {
            const r = soloRate(state)
            if (!r.n) return null
            const v = rateVerdict(r.rate)
            return (
              <p data-testid="solo-rate" className="text-[11px] text-ink2">
                🧍 혼자 푼 정답률 <b className={v === '올림' ? 'text-pine-dark' : v === '유지' ? 'text-amber' : 'text-clay'}>{Math.round(r.rate * 100)}%</b>
                {` (최근 ${r.n}문제 중 ${r.ok}문제${r.hinted ? ` · 힌트 보고 푼 ${r.hinted}문제 뺌` : ''})`}
                {' · 90% 이상 올림 · 70~90% 유지 · 틀리면 개념부터'}
              </p>
            )
          })()}
          {sets && (
            <p className="mt-0.5 text-[11px] font-semibold text-pine-dark">
              {sets.setNo}세트 · 오늘 {sets.done}/{sets.cap}문제
              {sets.left > 0 ? ` · 앞으로 ${sets.left}` : ' · 오늘 몫 끝'}
            </p>
          )}
        </div>
        {onGrade && (
          <button type="button" onClick={onGrade} title="종이로 푼 답을 ○/✗ 로 채점해 이 학생 승강제에 반영"
            className="ml-auto shrink-0 rounded-lg bg-pine px-3 py-1.5 text-sm font-black text-paper hover:bg-pine-dark">
            ✏️ 종이 답 채점
          </button>
        )}
        {onBlank && (
          <button type="button" onClick={onBlank} title="개념 정리의 숫자·식을 가리고 직접 적어 보기"
            className={`${onGrade ? '' : 'ml-auto '}shrink-0 rounded-lg border border-pine px-2.5 py-1 text-xs font-bold text-pine hover:bg-pine-soft`}>
            📝 백지로 외워 보기
          </button>
        )}
        {onPrint && (
          <button type="button" onClick={onPrint} title="이 유형 문항을 종이 문제지로 인쇄"
            className={`${onGrade || onBlank ? '' : 'ml-auto '}shrink-0 rounded-lg border border-line px-2.5 py-1 text-xs font-bold text-ink2 hover:bg-paper2`}>
            🖨 문제지 출력
          </button>
        )}
        {onClose && (
          <button type="button" onClick={onClose}
            className={`${onPrint || onGrade || onBlank ? '' : 'ml-auto '}rounded-lg px-2 py-1 text-ink2 hover:bg-paper2`}>✕</button>
        )}
      </div>

      {/* 사다리 — 지금 어느 층인지 한눈에 */}
      <div className="mb-3 flex items-center gap-1">
        {steps.map((f) => (
          <div key={f} className="flex-1">
            <div className={`h-1.5 rounded-full ${
              f < state.floor ? 'bg-pine' : f === state.floor ? 'bg-pine-dark' : 'bg-line'
            }`} />
            <div className={`mt-1 text-center text-[10px] ${
              f === state.floor ? 'font-bold text-pine-dark' : 'text-ink2'
            }`}>{FLOOR_NAME[f]}</div>
          </div>
        ))}
      </div>
      <div className="mb-3 h-1 rounded-full bg-line">
        <div className="h-1 rounded-full bg-pine transition-all" style={{ width: `${pct}%` }} />
      </div>

      {/* 🪜 오늘 몫 — 사다리(이 유형의 진행)와 따로 보여 준다. 학생이 「오늘 얼마 남았나」를 알아야 한다 */}
      {sets && (
        <div className="mb-3 flex items-center gap-2">
          <div className="h-1.5 flex-1 rounded-full bg-line">
            <div className="h-1.5 rounded-full bg-amber transition-all"
              style={{ width: `${Math.min(100, Math.round((sets.done / Math.max(1, sets.cap)) * 100))}%` }} />
          </div>
          <span className="shrink-0 text-[10px] text-ink2">오늘 {sets.done}/{sets.cap}</span>
        </div>
      )}

      {children}
      {/* 📒 문항별 풀이 기록 — 회독 칸·문항번호·«틀린 것만 다시 풀기» (2026-12-01). 풀기·결과(마스터·오늘 몫 끝) 화면 어디서나 같은 자리 */}
      <HoedokPanel studentId={studentId} typeId={typeId} />
    </div>
  )
}

function Banner({ event, msg }: { event: string; msg: string }) {
  const tone = event === '올라감' || event === '마스터' ? 'border-pine bg-pine-soft/50 text-pine-dark'
    : event === '선생님호출' ? 'border-amber bg-amber/10 text-amber'
    : event === '개념으로' || event === '내려감' ? 'border-sky-300 bg-sky-50 text-sky-800'
    : 'border-line bg-paper2/50 text-ink2'
  return <div className={`mb-3 rounded-lg border px-3 py-2 text-xs font-semibold ${tone}`}>{msg}</div>
}

/** 지나온 자취 — 어디서 막혔는지 선생님도 학생도 본다 */
function Trail({ state }: { state: MasteryState }) {
  if (!state.log.length) return null
  return (
    <div className="mt-4 text-left">
      <p className="mb-1 text-xs font-bold text-ink2">지나온 길</p>
      <div className="flex flex-wrap gap-1">
        {state.log.map((l, i) => (
          <span key={i} className={`rounded px-1.5 py-0.5 text-[10px] ${
            l.correct ? 'bg-pine-soft text-pine-dark' : 'bg-amber/15 text-amber'
          }`}>{FLOOR_NAME[l.floor]}{l.correct ? '○' : '✗'}</span>
        ))}
      </div>
    </div>
  )
}
