import { subjectOfType, typeName } from '../data/curriculum'

/**
 * 🔤 영어 «3유형 따로 풀기» — 빈칸 추론 · 문장 삽입 · 함축 의미 (2026-12-01 유튜브 조사 반영)
 *
 * 세 유형은 푸는 눈이 서로 달라서 섞어 풀지 않고 유형마다 따로 사다리를 탄다.
 * 영어 유형 트리(curriculum-engkor.ts)의 유형 이름으로 가른다 — 새로 만드는 문항은 이 세 유형의 유형 값(typeId)에 맞춰 넣는다.
 *   · 빈칸 추론 = «빈칸에 들어갈 말(단어)»·«빈칸에 들어갈 말(구·절)»·«빈칸 두 개»   (연결어·요약 빈칸·서술형 빈칸은 아니다)
 *   · 문장 삽입 = «주어진 문장이 들어갈 위치»
 *   · 함축 의미 = «함축적 의미»·«밑줄 친 부분이 뜻하는 것»
 */
export type Eng3 = '빈칸 추론' | '문장 삽입' | '함축 의미'
export const ENG3: Eng3[] = ['빈칸 추론', '문장 삽입', '함축 의미']

export function eng3OfName(name: string): Eng3 | null {
  const n = name.replace(/\s+/g, ' ').trim()
  if (/^빈칸에 들어갈 말|^빈칸 두 개|^빈칸 추론/.test(n)) return '빈칸 추론'
  if (/주어진 문장이 들어갈 위치|^문장 삽입/.test(n)) return '문장 삽입'
  if (/함축적? ?의미|밑줄 친 부분이 뜻하는 것/.test(n)) return '함축 의미'
  return null
}

/** 그 유형이 영어 3유형 가운데 무엇인가 — 영어가 아니거나 셋에 안 들면 null */
export function eng3OfType(typeId: string): Eng3 | null {
  if (subjectOfType(typeId) !== '영어') return null
  return eng3OfName(typeName(typeId))
}

/** 빈칸 유형 해설 맨 첫 줄에 붙는 점검 줄 */
export const BLANK_CHECK = '빈칸 앞에 부정어(cannot 등)가 있나 확인'
/** 정답 해설에 덧붙는 한 줄의 머리말 — 생성 문항 해설에 «왜 이 답: …» 한 줄로 적는다 */
export const WHY_HEAD = '왜 이 답'
const WHY_RE = /^\s*(?:💡\s*)?왜\s*이\s*답\s*\??\s*[:：—-]\s*(.+)$/

export interface EngSolution {
  /** 해설 첫 줄 점검 줄(빈칸 추론만) */
  check?: string
  /** «왜 이 선지가 답이고 비슷한 선지는 어휘가 어떻게 다른지» 한 줄 — 해설에 그 줄이 있을 때만 */
  why?: string
  /** 나머지 해설 */
  body: string
}

/** 해설 글을 «점검 줄 · 본문 · 왜 이 답» 으로 가른다. 3유형이 아니면 본문 그대로 */
export function engSolution(typeId: string, solution: string | undefined): EngSolution {
  const text = String(solution ?? '')
  const kind = eng3OfType(typeId)
  if (!kind || text.startsWith('http')) return { body: text }
  let why: string | undefined
  const rest: string[] = []
  for (const line of text.split('\n')) {
    const m = why === undefined ? WHY_RE.exec(line) : null
    if (m) why = m[1].trim(); else rest.push(line)
  }
  return { check: kind === '빈칸 추론' ? BLANK_CHECK : undefined, why, body: rest.join('\n').trim() }
}
