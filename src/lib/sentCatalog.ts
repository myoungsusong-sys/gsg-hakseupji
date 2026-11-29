// ── 🧠 영어 문장 창고 · 묶음 레시피 ─────────────────────────────────────────
//
// 명수쌤 2026-11-29: «선생님이나 관리자가 정무처럼 교과서 출판사와 해당단원과 모의고사 입력하면 자동으로 만들어지게해줘
//   이건 고등만 그렇고 중등은 그냥 다 만들어놔줘 출판사별로 교과서에서 암기해야할문장 선택해서»
//
// · 창고(public/sent/) — 이그잼포유 자료에서 뽑은 정적 JSON. 앱 안에서 AI 를 부르지 않는다(빠르고 돈이 안 든다).
//     index_books.json / index_mocks.json  — 목록
//     book/<bookId>-L<단원>.json            — 본문 문장(영어·해석·영작 덩어리 keys·문법 tags·core=암기 문장)
//     mock/<mockId>.json                    — 모의고사 문항별 문장(영어·해석·지문분석 해설·문법 tags)
//   만드는 스크립트·형식: 드라이브 .claude/작업현황/써밋온_영어서술형암기/(SPEC.md·도구/)
// · 레시피 — 묶음을 «재료 목록»으로만 저장한다(Student.sentRecipes). 문장은 열 때 창고에서 조립한다.
//     고등: 선생님이 교과서·단원·모의고사·문항 범위를 고르면 → 그 단원 암기 문장 + 그 단원 문법(tags)이 쓰인 모의고사 문장
//     중등: 학생 교과서(engBook)·학년으로 단원마다 저절로 생긴다(암기 문장만)
import { gradeKey } from './grade'
import { SENT_SETS, isAutoAssigned, type SentItem, type SentPoint, type SentSet } from './sentences'
import { useEffect, useState } from 'react'
import type { Student } from '../types'

// ── 문법 분류표 (창고 taxonomy.json 과 같은 id) ────────────────────────────────
export const TAG_SHORT: Record<string, string> = {
  subjPP: '가정법 과거완료', subjP: '가정법 과거', modalPP: '조동사+have p.p.', cleft: '강조구문', itDummy: '가주어 it',
  inv: '도치', relAdv: '관계부사', compRel: '복합관계사', relCont: '계속적 용법', relWhat: '관계대명사 what',
  relPron: '관계대명사', corr: '상관접속사', conjPart: '접속사+분사', part: '분사구문', partMod: '분사 수식',
  five: '5형식', passive: '수동태', perfect: '완료 시제', forTo: '의미상 주어', toInf: 'to부정사', gerund: '동명사',
  nounCl: '명사절', comp: '비교 구문', soThat: 'so ~ that', agree: '수일치', parallel: '병렬',
}
// 빈칸 단계에서 그 문법 자리를 찾을 실마리 낱말 — 창고에 keys 가 없을 때(모의고사 문장)만 쓴다
const TAG_CUE: Record<string, RegExp> = {
  relAdv: /\b(where|when|why|how|in which|on which|at which|through which|for which|by which|the way)\b/i,
  compRel: /\b(whatever|whoever|whichever|however|wherever|whenever)\b/i,
  relCont: /, (which|who|whom|whose|where|when)\b/i,
  relWhat: /\bwhat\b/i,
  relPron: /\b(who|whom|whose|which|that)\b/i,
  corr: /\b(not only|as well as|both|either|neither|but also|not just|not)\b/i,
  cleft: /\bit (is|was)\b/i,
  itDummy: /\bit (is|was|seems|makes|takes)\b/i,
  inv: /\b(only|never|rarely|seldom|little|nor|so|as) (did|does|do|have|has|had|is|are|was|were|can|could|will|would)\b/i,
  subjPP: /\b(had|would have|could have|might have)\b/i,
  subjP: /\b(if|wish|as if|as though|were|would|could)\b/i,
  modalPP: /\b(should|must|may|might|could|would|cannot|can't) have\b/i,
  conjPart: /\b(when|while|after|before|since|if|unless|once|though|although|as) \w+(ing|ed)\b/i,
  part: /(^|, )(\w+ing|\w+ed|with)\b/i,
  partMod: /\b\w+(ing|ed)\b/i,
  five: /\b(make|makes|made|let|lets|help|helps|helped|allow|allows|allowed|enable|enables|enabled|cause|causes|caused|force|forced|encourage|encourages|encouraged|want|wants|wanted|ask|asked|tell|told|see|saw|seen|watch|watched|hear|heard|feel|felt|keep|keeps|kept|leave|left|find|finds|found|get|gets|got|have|has|had)\b/i,
  passive: /\b(is|are|was|were|be|been|being) \w+(ed|en|wn|ght)\b/i,
  perfect: /\b(has|have|had) (been|\w+(ed|en|wn|ght))\b/i,
  forTo: /\bfor \w+( \w+)? to\b/i,
  toInf: /\bto [a-z]+\b/i,
  gerund: /\b\w+ing\b/i,
  nounCl: /\b(that|whether|if|what|how|why|who)\b/i,
  comp: /\b(the \w+er|more|less|most|least|as \w+ as|than|times)\b/i,
  soThat: /\b(so|such)\b/i,
}
// 빈칸 함정 — 헷갈리는 짝(정답이 아닌 틀린 보기)
const CONFUSE: Record<string, string[]> = {
  where: ['which'], when: ['which'], why: ['which'], how: ['what'], which: ['where', 'what'], what: ['that'], that: ['what'],
  who: ['which'], whom: ['who'], whose: ['who'], not: ['no'], but: ['and'], both: ['either'], either: ['both'], neither: ['either'],
  nor: ['or'], or: ['nor'], as: ['so'], so: ['such'], such: ['so'], had: ['has'], have: ['has'], would: ['will'], could: ['can'],
  is: ['are'], are: ['is'], was: ['were'], were: ['was'], to: ['for'], for: ['of'], of: ['for'], it: ['this'], did: ['do'], does: ['do'],
  whatever: ['what'], however: ['how'], whenever: ['when'], wherever: ['where'], whoever: ['who'], than: ['then'], more: ['most'],
}

export interface CatLessonInfo { no: string; title: string; n: number; core: number; points: string[] }
export interface CatBook { id: string; level: 'high' | 'middle'; course: string; grade: string; curriculum: string; publisher: string; lessons: CatLessonInfo[] }
export interface CatMock { id: string; year: number; month: number; grade: string; title: string; qs: string[] }
interface CatLesson {
  id: string; book: string; lesson: string; title: string
  points: { tag: string; name: string; pattern?: string; textEx?: string[] }[]
  sentences: { i: number; part?: string; en: string; ko: string; keys?: string[]; tags?: string[]; core?: boolean; why?: string }[]
}
interface CatMockFile { id: string; title: string; qs: Record<string, { n: number; en: string; ko: string; tags?: string[]; note?: string }[]> }

const base = () => `${import.meta.env.BASE_URL}sent/`
const memo = new Map<string, Promise<unknown>>()
function getJson<T>(path: string): Promise<T> {
  const hit = memo.get(path)
  if (hit) return hit as Promise<T>
  const p = fetch(`${base()}${path}`).then(r => { if (!r.ok) throw new Error(`문장 창고를 못 불러왔어요 (${path})`); return r.json() as Promise<T> })
  p.catch(() => memo.delete(path))
  memo.set(path, p)
  return p
}
export const loadBooks = () => getJson<CatBook[]>('index_books.json')
export const loadMocks = () => getJson<CatMock[]>('index_mocks.json')
const loadLesson = (book: string, no: string) => getJson<CatLesson>(`book/${book}-L${no}.json`)
const loadMock = (id: string) => getJson<CatMockFile>(`mock/${id}.json`)

// ── 레시피 ─────────────────────────────────────────────────────────────────────
export interface SentRecipe {
  id: string; title: string; short: string
  book: string; lessons: string[]
  mock?: string; qFrom?: number; qTo?: number
  textAll?: boolean            // 본문 전체(아니면 암기 문장만)
  noText?: boolean             // 본문은 빼고 모의고사만
  at?: string
}
export type SetRef =
  | { kind: 'static'; id: string; title: string; set: SentSet; auto: false | 'name' }
  | { kind: 'recipe'; id: string; title: string; recipe: SentRecipe; auto: false | 'name' | 'book' }

/** 단원 이름 — 숫자면 «3과», Special Lesson 은 «Special», Special Reading 은 «Special Reading 1», 그 밖에는 그대로 */
export const lessonLabel = (no: string) =>
  /^\d+$/.test(no) ? `${no}과` : no === 'S' ? 'Special' : /^S\d+$/.test(no) ? `Special ${no.slice(1)}` : /^SR\d*$/.test(no) ? `Special Reading ${no.slice(2)}`.trim() : /^P\d*$/.test(no) ? `Project ${no.slice(1)}`.trim() : no
export const courseShort = (c: string) => c.replace('공통영어', '공영').replace('영어II', '영II').replace('영어I', '영I')
export function makeRecipe(b: CatBook, lessons: string[], mock?: CatMock, qFrom?: number, qTo?: number, opt: { textAll?: boolean; noText?: boolean } = {}): SentRecipe {
  const ls = [...lessons].sort((a, c) => (Number(a) || 99) - (Number(c) || 99) || a.localeCompare(c))
  const mockPart = mock ? ` × ${mock.year % 100}년 ${mock.month}월 ${mock.grade} ${qFrom}~${qTo}번` : ''
  const textPart = opt.noText ? '' : `${ls.map(lessonLabel).join('·').replace(/과·/g, '·')}${opt.textAll ? ' 본문 전체' : ''}`
  const short = `${b.publisher} ${courseShort(b.course)} ${textPart}${mockPart}`.replace(/\s+/g, ' ').trim()
  const key = `${b.id}|${ls.join(',')}|${mock?.id ?? ''}|${qFrom ?? ''}-${qTo ?? ''}|${opt.textAll ? 1 : 0}${opt.noText ? 'n' : ''}`
  let h = 0; for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) | 0
  return {
    id: `r-${(h >>> 0).toString(36)}`, short,
    title: `${b.course} ${b.publisher} ${opt.noText ? '' : `${ls.map(lessonLabel).join('·').replace(/과·/g, '·')} ${opt.textAll ? '본문 전체' : '암기 문장'}`}${mock ? `${opt.noText ? '' : ' + '}${mock.title} ${qFrom}~${qTo}번(단원 문법 적용 문장)` : ''}`.trim(),
    book: b.id, lessons: ls, mock: mock?.id, qFrom, qTo, textAll: opt.textAll || undefined, noText: opt.noText || undefined,
    at: new Date().toISOString(),
  }
}

/** 중등은 학생 교과서(출판사)·학년으로 단원마다 저절로 — 창고 목록이 필요하다 */
export function middleAutoRecipes(st: Pick<Student, 'grade' | 'engBook'>, books: CatBook[]): SentRecipe[] {
  const gk = gradeKey(st.grade)
  if (!/^중[123]$/.test(gk) || !st.engBook) return []
  const b = books.find(x => x.level === 'middle' && x.grade === gk && x.publisher === st.engBook)
  if (!b) return []
  return b.lessons.filter(l => l.core > 0 || l.n > 0).map(l => ({ ...makeRecipe(b, [l.no]), id: `auto-${b.id}-L${l.no}`, at: undefined }))
}

// ── 조립 ─────────────────────────────────────────────────────────────────────
function autoKeys(en: string, tags: string[]): string[] {
  const words = en.split(/\s+/)
  for (const t of tags) {
    const re = TAG_CUE[t]
    const m = re && re.exec(en)
    if (!m) continue
    const startChar = m.index + (m[0].startsWith(',') ? 2 : 0)
    let acc = 0, wi = 0
    for (; wi < words.length; wi++) { if (acc + words[wi].length >= startChar) break; acc += words[wi].length + 1 }
    const span = words.slice(wi, Math.min(words.length, wi + 6)).join(' ').replace(/[.,;:!?”"’)]+$/, '')
    if (span.split(' ').length >= 2) return [span]
  }
  // 실마리를 못 찾으면 가운데 다섯 낱말
  const mid = Math.max(0, Math.floor(words.length / 2) - 2)
  return [words.slice(mid, mid + 5).join(' ').replace(/[.,;:!?”"’)]+$/, '')]
}
function autoTraps(keys: string[]): string[] {
  const out: string[] = []
  for (const k of keys) for (const w of k.split(/\s+/)) {
    const c = CONFUSE[w.toLowerCase().replace(/[^a-z]/g, '')]
    if (c) for (const x of c) if (!out.includes(x) && !keys.some(kk => kk.toLowerCase().split(/\s+/).includes(x))) out.push(x)
    if (out.length >= 2) return out
  }
  return out
}

const setCache = new Map<string, Promise<SentSet>>()
export function assembleRecipe(r: SentRecipe): Promise<SentSet> {
  const key = JSON.stringify([r.id, r.book, r.lessons, r.mock, r.qFrom, r.qTo, r.textAll, r.noText])
  const hit = setCache.get(key)
  if (hit) return hit
  const p = (async () => {
    const books = await loadBooks()
    const b = books.find(x => x.id === r.book)
    if (!b) throw new Error('창고에 없는 교과서예요')
    const lessons = await Promise.all(r.lessons.map(no => loadLesson(r.book, no)))
    const points: SentPoint[] = []
    const pointTags = new Set<string>()
    for (const L of lessons) for (const pt of L.points) {
      if (!TAG_SHORT[pt.tag] || points.some(x => x.id === pt.tag)) continue
      pointTags.add(pt.tag)
      points.push({ id: pt.tag, lesson: lessonLabel(L.lesson), short: TAG_SHORT[pt.tag], name: pt.name || TAG_SHORT[pt.tag], textEx: (pt.textEx ?? []).slice(0, 2) })
    }
    const items: SentItem[] = []
    if (!r.noText) for (const L of lessons) {
      for (const s of L.sentences) {
        if (!r.textAll && !s.core) continue
        const tags = (s.tags ?? []).filter(t => TAG_SHORT[t])
        const pts = tags.filter(t => pointTags.has(t))
        const keys = (s.keys ?? []).filter(k => k && s.en.includes(k))
        const useKeys = keys.length ? keys.slice(0, 2) : autoKeys(s.en, pts.length ? pts : tags)
        items.push({
          id: `${r.book}-L${L.lesson}-${s.i}`, src: `${lessonLabel(L.lesson)} ${s.part && s.part !== '본문' ? s.part + ' ' : '본문 '}${s.i}번째 문장`,
          en: s.en, ko: s.ko, points: pts.length ? pts : tags.slice(0, 2), keys: useKeys, traps: autoTraps(useKeys),
          note: s.why ? `📗 ${s.why}` : (pts.length ? `${lessonLabel(L.lesson)} 문법 ${pts.map(t => TAG_SHORT[t]).join('·')}이 쓰인 본문 문장` : `${lessonLabel(L.lesson)} 본문 문장`),
        })
      }
    }
    let mockTitle = ''
    if (r.mock) {
      const M = await loadMock(r.mock)
      mockTitle = M.title
      const from = r.qFrom ?? 18, to = r.qTo ?? 45
      for (const [q, list] of Object.entries(M.qs).sort((a, c) => Number(a[0]) - Number(c[0]))) {
        const qn = Number(q)
        if (!(qn >= from && qn <= to)) continue
        for (const s of list) {
          const hitTags = (s.tags ?? []).filter(t => pointTags.has(t))
          if (!hitTags.length) continue
          const keys = autoKeys(s.en, hitTags)
          items.push({
            id: `${r.mock}-${q}-${s.n}`, src: `${M.title} ${q}번 · ${s.n}번째 문장`, en: s.en, ko: s.ko,
            points: hitTags, keys, traps: autoTraps(keys),
            note: `${hitTags.map(t => TAG_SHORT[t]).join('·')} — 단원 문법이 쓰인 모의고사 문장${s.note ? ` · 해설: ${s.note.split('\n')[0].slice(0, 120)}` : ''}`,
          })
        }
      }
    }
    return {
      id: r.id, title: r.title, short: r.short, grade: b.grade, book: b.publisher,
      desc: `${b.course} ${b.publisher} ${r.noText ? '' : `${r.lessons.map(lessonLabel).join('·')} ${r.textAll ? '본문 전체' : '암기 문장(단원 문법 예문·문법이 쓰인 문장)'}`}${r.mock ? ` + ${mockTitle} ${r.qFrom}~${r.qTo}번에서 단원 문법이 쓰인 문장` : ''} — ${items.length}문장`,
      sources: [`이그잼포유 ${b.course} ${b.publisher} 본문해석지·영작 연습·Grammar Build Up·내용정리`, ...(r.mock ? [`이그잼포유 ${mockTitle} 지문분석·백지노트`] : [])],
      points, items,
    } satisfies SentSet
  })()
  p.catch(() => setCache.delete(key))
  setCache.set(key, p)
  return p
}

// ── 정무처럼 이름으로 저절로 배정하는 레시피 (운영 명부를 고치지 않고) ─────────────
//   명수쌤 11/29 «3,4과 교과서문장도 넣어줘»(유정무, 공통영어2 YBM(박준언))
export const STATIC_RECIPES: (SentRecipe & { forNames: string[] })[] = [
  { id: 'r-yjm-c2-pje-l34', short: 'YBM(박준언) 공영2 3·4과 본문 암기 문장', title: '공통영어2 YBM(박준언) 3·4과 본문 암기 문장',
    book: 'h-c2-ybm-pje', lessons: ['3', '4'], forNames: ['유정무'] },
]

/** 이 학생의 문장 묶음 — 직접 만든 묶음(SENT_SETS) · 이름 배정 레시피 · 선생님이 만든 레시피 · 중등 교과서 자동 */
export function setRefsFor(st: Pick<Student, 'name' | 'grade' | 'engBook' | 'sentSets' | 'sentRecipes'>, books: CatBook[] | null): SetRef[] {
  const out: SetRef[] = []
  const seen = new Set<string>()
  const add = (r: SetRef) => { if (!seen.has(r.id)) { seen.add(r.id); out.push(r) } }
  const name = (st.name ?? '').trim()
  for (const s of SENT_SETS) {
    const chosen = !!st.sentSets?.includes(s.id)
    if (chosen || isAutoAssigned(st, s)) add({ kind: 'static', id: s.id, title: s.title, set: s, auto: chosen ? false : 'name' })
  }
  // 창고에 그 교과서가 있을 때만 — 창고 배포 전·목록을 못 받았을 때 «못 불러왔어요» 묶음이 뜨지 않게
  for (const r of STATIC_RECIPES) if (name && r.forNames.includes(name) && books?.some(b => b.id === r.book)) add({ kind: 'recipe', id: r.id, title: r.title, recipe: r, auto: 'name' })
  for (const r of st.sentRecipes ?? []) add({ kind: 'recipe', id: r.id, title: r.title, recipe: r, auto: false })
  if (books) for (const r of middleAutoRecipes(st, books)) add({ kind: 'recipe', id: r.id, title: r.title, recipe: r, auto: 'book' })
  return out
}
/** 창고 목록(교과서) — 불러오는 중 null, 못 불러오면 [](창고 배포 전 — 중등 자동·이름 레시피 묶음만 빠진다) */
export function useCatBooks(): CatBook[] | null {
  const [b, setB] = useState<CatBook[] | null>(null)
  useEffect(() => { let alive = true; loadBooks().then(x => { if (alive) setB(x) }).catch(() => { if (alive) setB([]) }); return () => { alive = false } }, [])
  return b
}
export function useCatMocks(): CatMock[] | null {
  const [m, setM] = useState<CatMock[] | null>(null)
  useEffect(() => { let alive = true; loadMocks().then(x => { if (alive) setM(x) }).catch(() => { if (alive) setM([]) }); return () => { alive = false } }, [])
  return m
}
/** 묶음 하나를 연다 — 직접 만든 묶음은 바로, 레시피는 창고에서 조립 */
export function useSentSet(ref: SetRef | undefined): { set?: SentSet; err?: string } {
  const [st, setSt] = useState<{ id?: string; set?: SentSet; err?: string }>({})
  const id = ref?.id
  useEffect(() => {
    if (!ref || ref.kind === 'static') return
    let alive = true
    setSt({ id: ref.id })
    assembleRecipe(ref.recipe).then(set => { if (alive) setSt({ id: ref.id, set }) })
      .catch(e => { if (alive) setSt({ id: ref.id, err: String(e?.message ?? e) }) })
    return () => { alive = false }
  }, [id])   // eslint-disable-line react-hooks/exhaustive-deps
  if (!ref) return {}
  if (ref.kind === 'static') return { set: ref.set }
  return st.id === ref.id ? { set: st.set, err: st.err } : {}
}
