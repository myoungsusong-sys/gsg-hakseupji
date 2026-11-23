import type { Problem } from '../types'
import { isMachineGradable } from './aiGrade'

/**
 * ✍️ 서술형 채점 결과 — «AI 초벌 채점 → 점수 근거 한 줄 → 빠진 핵심 낱말 → 교사 확정» (2026-11-24 유튜브 조사 반영 4편)
 *
 * AI 는 초벌만 한다. 선생님이 확정하기 전에는 점수 옆에 «채점 보조(선생님 확인 전)»를 붙인다.
 * 근거 한 줄·빠진 낱말은 서버(ai-grade)가 주면 그것을 쓰고, 없으면(옛 기록·서버 응답에 없음)
 * 여기서 기준표(criteria)·모범답안 글로 만든다 — 그래서 옛 기록에도 같은 순서로 보인다.
 */

export const ESSAY_DRAFT_TAG = '채점 보조(선생님 확인 전)'
export const ESSAY_MISSING_TITLE = '이 말이 빠졌어요'

// 낱말 끝에 붙는 조사·어미 — 긴 것부터 떼어 낸다
const TAILS = [
  '때문이다', '때문에', '이므로', '으므로', '에서는', '에게서', '으로써', '으로서', '이라고', '라고',
  '에서', '에게', '으로', '이다', '한다', '된다', '하는', '되는', '하여', '해서', '하고', '이고', '이며', '하며', '했다', '였다', '이었다',
  '하면', '되면', '까지', '부터', '보다', '처럼', '마다', '만큼',
  '은', '는', '이', '가', '을', '를', '의', '에', '로', '와', '과', '도', '만', '며', '고', '다',
].sort((a, b) => b.length - a.length)
// 뜻이 약한 말 — 핵심 낱말에서 뺀다
const STOP = new Set([
  '그리고', '그러나', '하지만', '따라서', '그래서', '그러므로', '또한', '때문', '경우', '정도', '사실', '내용', '부분', '설명',
  '있다', '없다', '같다', '다르', '이것', '그것', '저것', '우리', '자신', '모든', '여러', '가지', '서로', '매우', '가장', '많이', '조금',
  '하기', '되기', '하였', '되었', '위해', '대해', '통해', '의해', '관한', '대한', '있는', '없는', '같은', '다른', '있음', '없음',
  '정답', '풀이', '참조', '답안', '모범', '예시', '서술', '문제',
  '먼저', '주요', '전에', '후에', '뒤에', '실제', '다음', '위의', '아래', '다시', '함께', '모두', '각각', '반드시', '이를', '이러한', '그러한',
])
// 풀이 말(용언) 꼴로 끝나는 낱말은 핵심 낱말로 치지 않는다 — «작성해야»·«만들기»·«높이는» 같은 것
const VERB_END = /(해야|어야|아야|하기|하여|하고|하는|되는|한다|된다|했다|되어|어서|아서|려고|도록|으며|하며|하면|되면|시켜|이다|있다|없다|있는|없는|이며)$/
const isVerbish = (w: string) => VERB_END.test(w) || (w.length >= 3 && /기$/.test(w) && !/(전기|공기|일기|증기|자기|용기|무기|기기)$/.test(w))

const norm = (s: string) => s.replace(/\$[^$]*\$/g, ' ').replace(/\\[a-zA-Z]+/g, ' ').replace(/\s+/g, '').toLowerCase()

function stem(w: string): string {
  let x = w
  for (let k = 0; k < 2; k++) {
    const t = TAILS.find((t) => x.length - t.length >= 2 && x.endsWith(t))
    if (!t) break
    x = x.slice(0, -t.length)
  }
  return x
}

/** 모범답안 글에서 핵심 낱말 — 나온 순서대로 최대 n개 */
export function keyWordsOf(answer: string, n = 8): string[] {
  const a = String(answer ?? '')
  if (!a || /^https?:\/\//.test(a) || ['.', '-'].includes(a.trim())) return []
  const words = a.replace(/\$[^$]*\$/g, ' ').replace(/\[\[[^\]]*\]\]/g, ' ').split(/[^가-힣A-Za-z0-9.%]+/).filter(Boolean)
  const out: string[] = []
  for (const w0 of words) {
    const w = w0.replace(/\.+$/, '')
    if (!w || isVerbish(w)) continue
    const s = stem(w)
    if (s.length < 2 || STOP.has(s)) continue
    if (/^[0-9.]+$/.test(s) && !/%$/.test(w)) { if (!out.includes(s)) out.push(s); continue }
    if (!/[가-힣A-Za-z]/.test(s)) continue
    if (!out.includes(s)) out.push(s)
    if (out.length >= n) break
  }
  return out.slice(0, n)
}

/** 학생 답에 빠진 핵심 낱말 — 서버 값이 있으면 그것(학생 답에 이미 있는 말은 걸러 냄), 없으면 모범답안 낱말과 대조 */
export function missingWords(p: Pick<Problem, 'answer'>, studentAnswer: string, opt?: { server?: string[]; full?: boolean }): string[] {
  if (opt?.full) return []
  const sa = norm(studentAnswer ?? '')
  const has = (w: string) => sa.includes(norm(w)) || sa.includes(norm(stem(w)))
  if (opt?.server?.length) return opt.server.map((x) => x.trim()).filter((x) => x && !has(x)).slice(0, 5)
  return keyWordsOf(String(p.answer ?? '')).filter((w) => !has(w)).slice(0, 5)
}

/** 점수 근거 한 줄 — 서버 값이 있으면 그것, 없으면 기준표에서 깎인 곳을 한 줄로 */
export function basisLine(v: {
  basis?: string; score?: number; maxScore?: number; verdict?: boolean | null
  criteria?: { text: string; weight: number; got: number }[]
}): string {
  if (v.basis) return v.basis
  const cs = v.criteria ?? []
  if (cs.length && v.score != null && v.maxScore != null) {
    const lost = cs.filter((c) => c.got < c.weight)
    if (!lost.length) return `기준 ${cs.length}개를 모두 채워 ${v.maxScore}점 만점이에요.`
    const worst = [...lost].sort((a, b) => (b.weight - b.got) - (a.weight - a.got))[0]
    const cut = v.maxScore - v.score
    return `«${worst.text}»에서 ${worst.weight - worst.got}점이 깎였어요${lost.length > 1 ? ` (깎인 기준 ${lost.length}개, 모두 ${cut}점)` : ''}.`
  }
  if (v.verdict === true) return '모범답안의 핵심을 모두 담았어요.'
  if (v.verdict === false) return '모범답안의 핵심이 일부 빠져 정답으로 보지 않았어요.'
  return 'AI 가 판정하지 못해 선생님이 직접 봅니다.'
}

/** 결과 맺음 — «바랍니다» */
export function essayClosing(missing: string[], confirmed: boolean): string {
  if (missing.length) return `빠진 말(${missing.slice(0, 3).join('·')})을 넣어 비슷한 문제를 한 번 더 써 보시기 바랍니다.`
  return confirmed ? '선생님이 확정한 점수입니다. 첨삭을 읽고 다음 서술형에도 그대로 써 보시기 바랍니다.'
    : '점수는 선생님이 확인한 뒤 확정되니, 그동안 첨삭을 한 번 더 읽어 보시기 바랍니다.'
}

/** 서술형인가 — 기계 채점이 안 되고 글 정답(모범답안)이 있는 문항 */
export const isEssay = (p: Problem) => !isMachineGradable(p) && !p.noAnswer

/** «비슷한 문제 다시 쓰기» — 같은 유형 서술형 1문제(방금 문항·이미 낸 문항 제외, 같은 묶음 하위문항 제외, 난이도 가까운 순) */
export function similarEssay(p: Problem, pool: Problem[], exclude: Iterable<string> = []): Problem | null {
  const ex = new Set([p.id, ...exclude])
  const grp = p.groupMain ?? p.id
  const cands = pool.filter((q) => q.typeId === p.typeId && !ex.has(q.id) && (q.groupMain ?? q.id) !== grp && isEssay(q)
    && !!String(q.answer ?? '').trim() && !/^https?:\/\//.test(String(q.answer)))
  if (!cands.length) return null
  return [...cands].sort((a, b) => Math.abs(a.diff - p.diff) - Math.abs(b.diff - p.diff) || a.id.localeCompare(b.id))[0]
}
