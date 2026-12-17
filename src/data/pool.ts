import type { Problem } from '../types'
import { ENGBOOK_COURSES } from './curriculum-engbook'
import { KORBOOK_COURSES } from './curriculum-korbook'
import { ZB_COURSES } from './curriculum-zb'
import { EXAM_COURSES } from './curriculum-exam'

// 매쓰플랫 문제 풀 — 과정별 정적 파일(/pool-<course>.json) 지연 로드
// 형식: { "mf<pid>": [pid, hash, conceptId, level(1~5), isChoice(0/1), answer, trendy(0/1)] }
// 20만+ 문제를 Supabase에 두지 않고 CDN 정적 파일로 제공 (앱 시작 가볍게, 과정별 필요 시 로드)

export const POOL_COURSES = [
  'e1-1', 'e1-2', 'e2-1', 'e2-2', 'e3-1', 'e3-2', 'e4-1', 'e4-2', 'e5-1', 'e5-2', 'e6-1', 'e6-2',
  'm1-1', 'm1-2', 'm2-1', 'm2-2', 'm3-1', 'm3-2', 'm3-2-2015',
  'h-cm1', 'h-cm2', 'h-alg', 'h-calc1', 'h-stat', 'h-calc2', 'h-geo',
  // 15개정 고등 — 2026-08-15 이전에는 풀이 아예 없어서 **채점만 되고 드릴(오답학습지)이 불가**했다.
  // 매쓰플랫 전 과정 수확으로 채웠다. h-hs2(고등수학 하)는 아직 우리 교재 과정이 없어 파일만 둔다.
  'h-hs1', 'h-hs2', 'h-s1', 'h-s2', 'h-calc15',
  // 사이언스플랫 과학 — 매쓰플랫형 Raw 문제은행(정답 포함, 자동채점). 이미지 CDN만 다름(SCI_POOL_COURSES)
  // 2026-08-15: 사이언스플랫 전 과정(중1-1~중3-2 · 통합과학1·2 = 개념 441개) 수확으로 8과정 모두 채움
  'm-sci1-1', 'm-sci1-2', 'm-sci2-1', 'm-sci2-2', 'm-sci3-1', 'm-sci3', 'm-sci3-2', 'h-int1', 'h-int2',
] as const

// 사이언스플랫 문제은행을 쓰는 과학 과정 — 이미지 CDN이 scienceflat-contents.scienceflat.com (매쓰플랫과 다름)
// 🔴 여기 빠지면 그 과정의 Raw 문항은 매쓰플랫 CDN 을 보게 돼 **이미지가 전부 깨진다.**
//    완자 문항은 BASE_URL 상대경로라 이 목록과 무관하다 — 한 파일에 둘이 섞여 있어도 안전하다.
export const SCI_POOL_COURSES: readonly string[] = [
  'm-sci1-1', 'm-sci1-2', 'm-sci2-1', 'm-sci2-2', 'm-sci3-1', 'm-sci3', 'm-sci3-2', 'h-int1', 'h-int2',
  // 2026-11-07: 사이언스플랫 22개정 고등 물리학·화학·생명과학 6,319문항 편입(완자 문항과 같은 파일, 유형은 우리 id 로 짝지음)
  'h-phy', 'h-chem', 'h-bio',
]

// 완자(이미지 기반) 문제 풀이 있는 과학 과정 — pool-<course>.json 형식이 다름(아래 WanjaRaw)
// (사이언스플랫 Raw 와 같은 파일에 섞여 있다. 로더가 행 단위로 첫 필드 타입을 보고 가른다)
// 🆕 **생성분만 있는 과정** — 영어·국어는 매쓰플랫 수확분(pool-*.json)이 없고
//    우리가 만든 gen-<과정>.json 만 있다. 이 목록에 없으면 아래 loadPool 이 곧바로
//    빈 배열로 끝나 **문항이 하나도 안 들어간다**(2026-09-05 화면에서 발견: 전 유형 0문항).
//    pool-*.json 404 는 아래 .catch 가 흡수하므로 이 목록에만 넣으면 gen 이 실린다.
export const GEN_ONLY_COURSES: readonly string[] = [
  ...KORBOOK_COURSES.map(c => c.id),   // 국어 교과서별 과정 — gen-<과정>.json 만 있다 (2026-09-30)
  ...ZB_COURSES.map(c => c.id),        // 족보닷컴 과정 — gen-zb-*.json 만 있다 (2026-10-25)
  ...EXAM_COURSES.map(c => c.id),      // 시험대비 과정 — gen-exam-*.json 만 있다 (2026-10-27)
  ...ENGBOOK_COURSES.map(c => c.id),   // 영어 교과서별 승강제 과정 — gen-<과정>.json 만 있다 (2026-09-29)
  'eng-m1', 'eng-m2', 'eng-m3', 'eng-h1', 'eng-h2', 'eng-h3',
  'kor-m1', 'kor-m2', 'kor-m3', 'kor-h1', 'kor-h2', 'kor-h3',
  'h-soc1', 'h-soc2',   // 통합사회1·2 — 씨앗(gen-h-soc*.json)만 있다 (2026-09-05)
  // 중학 사회·역사 — 올쏘 유사유형 씨앗(gen-m-soc*·gen-m-his*.json) (2026-09-28)
  'm-soc1-1', 'm-soc1-2', 'm-soc2-1', 'm-soc2-2', 'm-his1-1', 'm-his1-2', 'm-his2-1', 'm-his2-2',
  'h-khis1', 'h-khis2',   // 고1 한국사1·2 (22개정) — 올쏘 유사유형 씨앗 (2026-09-28)
  // 고3 22개정 진로·융합선택 과학 — 완자·사이언스플랫 수확분이 없어 씨앗(gen-*.json)만 있다 (2026-09-29)
  'h-mech', 'h-emq', 'h-mateng', 'h-chemrxn', 'h-cellmeta', 'h-biogen', 'h-earthsys', 'h-planet',
  'h-scihist', 'h-climate', 'h-convsci',
]

export const WANJA_COURSES = ['h-earth', 'h-phy', 'h-chem', 'h-bio', 'h-int2', 'm-sci3-2', 'm-sci2-2', 'm-sci1-2'] as const
// [imageRelPath, typeId, diff(1~5), isChoice(0/1), answer, solutionRelPath?]
//  — 완자 교재 크롭 문항. solution은 정답친해 원본 페이지 이미지(정답·해설, 오류 위험 0)
type WanjaRaw = [string, string, number, number, string, (string | 0)?, (0 | 1)?]   // [6] 1 = 문장형 정답(스스로 채점)

// 🔴 2026-09-19: 정답표에 '해설 참조'라고만 적힌 서술형이 정답 칸이 빈 채 **객관식으로** 들어와,
//    승강제·오답학습지에서 학생이 무엇을 골라도 오답이 됐다(완자·오투 285문항 — 통합과학2 66·생명 61·
//    화학 41·지구 73·물리 44). 매쓰플랫 문항(toProblem)은 answerImage.ts 규칙을 거치는데 여기만 빠져 있었다.
//    → 빈 정답은 서술형 + 스스로 채점(selfGrade), 모범답안 대신 해설 이미지를 보여 준다.
//      해설도 없으면 noAnswer — 앱이 알아서 고르는 출제에서 뺀다. r[6]===1 은 정답이 문장이라 스스로 채점.
function toWanjaProblem(id: string, r: WanjaRaw): Problem {
  const [img, tid, diff, isC, ans, sol, essay] = r
  const solution = typeof sol === 'string' && sol ? `${import.meta.env.BASE_URL}${sol}` : ''
  const blank = isImageAnswer(ans)
  return {
    id, typeId: tid, kind: isC && !blank && essay !== 1 ? '객관식' : '주관식',
    diff: (diff >= 1 && diff <= 5 ? diff : 3) as Problem['diff'],
    // 11/20: sci/ 는 사이언스플랫 그림을 앱에 실은 것(중3-1 22개정 — 공개 그림 서버가 403) — 출처를 완자로 적지 않는다
    body: '', answer: blank ? '' : ans, source: img.startsWith('sci/') ? '기본 제공' : '완자',
    imageUrl: `${import.meta.env.BASE_URL}${img}`,
    solution,
    ...(blank || essay === 1 ? { selfGrade: true } : {}),
    ...(blank && !solution ? { noAnswer: true } : {}),
  }
}

// [pid, hash, conceptId, level, isChoice, answer, trendy, videoHash?] — videoHash 있으면 풀이영상(HLS) 연결
type Raw = [number, string, string | number, number, number, string, number, (string | 0)?]

import { isImageAnswer } from './answerImage'
import { isEssayAnswer } from '../lib/answers'

const CIRCLED = ['①', '②', '③', '④', '⑤']
function choiceAnswer(a: string): string {
  return a.split(',').map(s => {
    const n = Number(s.trim())
    return n >= 1 && n <= 5 ? CIRCLED[n - 1] : s.trim()
  }).join(',')
}

function toProblem(id: string, r: Raw, host = 'freewheelin-contents.mathflat.com'): Problem {
  const [pid, hash, cid, level, isC, ans] = r
  const base = `https://${host}/problem/${pid}/${hash}`
  // 답이 이미지로만 제공되는 문항 → answer.png (같은 해시). 판정은 answerImage.ts 한 곳에서 한다.
  // 12/02 점검: 정답 칸이 «..»뿐인 59문항(초5-2·초6-1) — 글 정답이 없는 것이라 그림 정답(스스로 채점)으로 돌린다
  const broken = isImageAnswer(ans) || /^[.\s·…]*$/.test(String(ans ?? ''))
  const answer = broken ? `${base}/answer.png` : (isC ? choiceAnswer(ans) : ans)
  return {
    id,
    typeId: String(cid),
    kind: isC ? '객관식' : '주관식',
    diff: (level >= 1 && level <= 5 ? level : 3) as Problem['diff'],
    body: '',
    answer,
    solution: `${base}/solution.png`,
    source: '기본 제공',
    isNew: !!r[6],
    imageUrl: `${base}/problem.png`,
    ...(typeof r[7] === 'string' && r[7] ? (() => {
      // v[7] = "hash"(구: 영상pid=문제pid) 또는 "영상pid/hash"(신: 별도 영상 번호)
      const [vpid, vhash] = r[7].includes('/') ? r[7].split('/') : [String(pid), r[7]]
      const vbase = `https://video.mathflat.com/problem/${vpid}/${vhash}`
      return { videoUrl: `${vbase}/video.m3u8`, subtitleUrl: `${vbase}/subtitle.vtt` }
    })() : {}),
  }
}

// 🔴 2026-12-02 점검: 생명과학·화학 사이언스플랫 문항은 공개 그림 서버가 403 — 문제도 해설도 안 보였다(생명 2,601 · 화학 1,575문항).
//    그림은 이미 앱 안에 실려 있다(figs/sf-sci-<과정>/q<번호>.png · s<번호>.png) → 그쪽을 쓴다. 앱에 없는 몇 문항은 출제에서 뺀다.
const LOCAL_SCI_MISSING: Record<string, Set<number>> = {
  'h-bio': new Set([34308, 34684, 34707, 34712, 34713, 34728, 34758, 34908, 34934, 34935, 34946, 34954, 34976, 34985, 34991, 35005, 35007, 35009, 35010, 35020, 35022, 35045, 35056, 35206, 35222, 35232, 35244, 35264, 35522, 36129, 36135, 36141, 36147, 36150, 36158, 36169, 36171, 36184, 36199, 36208, 36218, 36230, 36239, 36240, 36253, 36257, 36258]),
  'h-chem': new Set([33164, 33165, 33194, 33197, 33198, 33406, 33411, 33421, 33430, 33431, 33439, 33457, 33460, 33472, 33481, 33487, 33488, 33492, 33496, 33498, 33511, 33517, 33528, 33549, 33550, 33576, 33840, 33921, 33984, 34012, 34013, 34014, 34024, 34182, 34197, 34205, 34209, 34210, 34212, 34217, 34220, 34229, 34232, 34246, 34264, 34271]),
}
function localSciFig(course: string, p: Problem): Problem {
  const miss = LOCAL_SCI_MISSING[course]
  const m = miss && /^https:\/\/scienceflat-contents\.scienceflat\.com\/problem\/(\d+)\//.exec(p.imageUrl ?? '')
  if (!m) return p
  if (miss.has(Number(m[1]))) return { ...p, noAnswer: true }
  const dir = `${import.meta.env.BASE_URL}figs/sf-sci-${course}/`
  const imgAns = /^https:\/\/scienceflat-contents\./.test(p.answer)   // 그림 정답도 같은 서버라 안 열린다 → 해설 그림을 보고 스스로 채점
  return { ...p, imageUrl: `${dir}q${m[1]}.png`, solution: `${dir}s${m[1]}.png`, ...(imgAns ? { answer: '', selfGrade: true } : {}) }
}

/** 방금 받기에 실패한 과정(네트워크·서버 오류) — 다시 받기에 성공하면 지워진다 */
export const poolFailed = new Set<string>()
const cache = new Map<string, Problem[]>()
const inflight = new Map<string, Promise<Problem[]>>()

/** 자체 문항 읽을 때 바로잡기 (2026-12-02 전 문항 채점 점검)
 *  · 서술형인데 «스스로 채점» 표시가 빠진 3,032문항 — 긴 글 정답을 기계가 글자 대조해 무엇을 써도 오답이었다.
 *  · 빈 선지 배열(choices: [])은 없는 것으로 본다. */
/** 정답이 «문장»인가 — 「A쪽으로 기울어진다. …기 때문이다.」「전류의 세기는 전압에 비례한다.」처럼 낱말 셋 이상이 문장으로 끝나는 답.
 *  기계가 글자 대조하면 뜻이 같아도 오답이라, 정답을 보여 주고 학생이 스스로 ○/✕ 하게 돌린다. («A 또는 B» 꼴 단답은 그대로 기계 채점) */
export function isSentenceAnswer(answer: unknown): boolean {
  const a = String(answer ?? '').trim()
  // 교재 화면이 이미 쓰는 서술형 판정(예시 답안·«… 등»·서술어미)과 소문항 묶음 «(1) … (2) …»도 같이 본다 —
  // 승강제·학습지·다시 풀기는 이 판정을 안 써서 한 칸에 글자 그대로 대조했다(12/02 학생 쪽 점검, 약 1,200문항)
  if (isEssayAnswer(a)) return true
  if (/^\(?1\)\s*\S[\s\S]*\(2\)\s*\S/.test(a) && /[가-힣A-Za-z]/.test(a)) return true
  if (a.length < 12 || /또는|혹은/.test(a) || /^https?:|^\//.test(a)) return false
  if (!/[가-힣]{2,}\s+[가-힣]{2,}\s+\S*[가-힣]{2,}/.test(a)) return false
  return /(다|요|까|니|오|음|함|임)[.?!]?$/.test(a) || /[가-힣][.?!]\s+\S/.test(a)
}

export function fixGen(q: Problem): Problem {
  const o = { ...q }
  if ((o.kind as string) === '서술형' && !o.selfGrade) o.selfGrade = true
  if (o.kind !== '객관식' && !o.selfGrade && isSentenceAnswer(o.answer)) o.selfGrade = true
  if (o.choices && !o.choices.length) delete o.choices
  return o
}

export function loadPool(course: string): Promise<Problem[]> {
  const isMath = POOL_COURSES.includes(course as typeof POOL_COURSES[number])
  const isWanja = WANJA_COURSES.includes(course as typeof WANJA_COURSES[number])
  if (!isMath && !isWanja && !GEN_ONLY_COURSES.includes(course)) return Promise.resolve([])
  const hit = cache.get(course)
  if (hit) return Promise.resolve(hit)
  let p = inflight.get(course)
  if (!p) {
    poolFailed.delete(course)
    p = fetch(`${import.meta.env.BASE_URL}pool-${course}.json`)
      .then(r => { if (!r.ok) throw new Error('pool ' + course + ' ' + r.status); return r.json() })
      .then((d: Record<string, Raw | WanjaRaw>) => {
        const host = SCI_POOL_COURSES.includes(course) ? 'scienceflat-contents.scienceflat.com' : 'freewheelin-contents.mathflat.com'
        // 한 과정에 두 포맷이 섞일 수 있다(예: 중1-1 = 사이언스플랫 + 오투 편입분).
        // 판별: WanjaRaw[0]은 이미지 상대경로(문자열), Raw[0]은 매쓰플랫 pid(숫자).
        const arr = Object.entries(d).map(([k, r]) =>
          typeof r[0] === 'string'
            ? toWanjaProblem(k, r as WanjaRaw)
            // 키 정규화: 'mf' 접두 통일 (기존 학습지 problemIds가 mf<pid> 형식)
            : toProblem(k.startsWith('mf') ? k : 'mf' + k, r as Raw, host))
        // 🔴 12/16 점검: 같은 매쓰플랫 문항이 «123»·«mf123» 두 키로 들어 있으면 같은 id 문제가 둘 생겨
        //    한 학습지에 같은 문제가 두 번 나오고, 두 줄 난이도가 다르면 한 문제가 두 난이도로 뽑혔다(초·중1 214,528줄).
        //    풀 파일은 mf 한 줄로 합쳤고, 여기서도 같은 id 는 처음 하나만 남긴다.
        const seenId = new Set<string>()
        const uniq = arr.filter(p => (seenId.has(p.id) ? false : (seenId.add(p.id), true)))
        // 12/02 점검: 정답이 문장인 주관식(과학 서술 등 약 900문항)은 스스로 채점으로
        return uniq.map(p => localSciFig(course, p)).map(p => (p.kind !== '객관식' && !p.selfGrade && isSentenceAnswer(p.answer) ? { ...p, selfGrade: true } : p))
      })
      // 12/02 점검: 와이파이가 잠깐 끊겨 못 받은 것(파일 없음 404 는 정상)을 «0문항»으로 굳히지 않게 표시해 둔다 — 아래에서 캐시하지 않고, store 가 다시 받는다
      .catch(err => { inflight.delete(course); if (!/ 404$/.test(String((err as Error)?.message ?? ''))) poolFailed.add(course); console.warn('pool', course, String(err).slice(0, 80)); return [] as Problem[] })
      // 🆕 자체 생성 문항 — public/gen-<course>.json (Problem 객체 배열, custom:true). 없으면(404) 조용히 넘어간다.
      //    2026-09-04: 유형마다 새로 지은 문제(정답을 독립 풀이자 2명이 교차검증한 것만)를 여기로 넣는다.
      //    문항 권리가 우리 것이라 어디에 내놔도 되는 풀이다.
      .then(async arr => {
        try {
          const g = await fetch(`${import.meta.env.BASE_URL}gen-${course}.json`)
          if (g.ok) {
            const gen = (await g.json()) as Problem[]
            const seen = new Set(arr.map(p => p.id))
            // 🔴 2026-10-28 명수쌤 «족보닷컴 넣지 말고» — 출처 «족보닷컴»은 학생 결과·문제은행 화면에 보이므로 «내신 기출»로 바꿔 싣는다
            for (const q of gen) if (q && q.id && !seen.has(q.id)) arr.push(fixGen({ ...q, custom: true, source: (q.source || '자체 생성').replace(/족보닷컴/g, '내신 기출') }))
          }
        } catch { poolFailed.add(course) /* 생성 파일이 없거나 깨져도 기본 풀은 그대로 */ }
        // 🪜 승강제 쌍둥이(유사문항) 별도 파일 — 족보 과정(zb-)은 gen-<과정>.json 을 맥북에어 zb_emit.py 가 통째로 다시 써서
        //    거기에 섞으면 지워진다. 그래서 gen-<과정>-twin.json 을 따로 두고 함께 읽는다(2026-10-28 명수쌤 «문제 부족하지 않게 채워줘» · «넣어»).
        if (course.startsWith('zb-')) {
          try {
            const t = await fetch(`${import.meta.env.BASE_URL}gen-${course}-twin.json`)
            if (t.ok) {
              const tw = (await t.json()) as Problem[]
              const seen = new Set(arr.map(p => p.id))
              for (const q of tw) if (q && q.id && !seen.has(q.id)) arr.push(fixGen({ ...q, custom: true, source: q.source || '자체 생성' }))
            }
          } catch { poolFailed.add(course) /* 쌍둥이 파일이 없어도 그대로 */ }
        }
        // 🪜 승강제 빈틈 채우기(유사 문항) — 모든 과정 공통 gen-<과정>-fill.json. 문항이 모자라거나 층이 3개 미만인 유형을
        //    매쓰플랫·족보·exam4you 등 기존 문항을 기준으로 새로 지어 검산한 것만 싣는다(2026-10-29 명수쌤 «빈틈없이 채워줘»).
        try {
          const f = await fetch(`${import.meta.env.BASE_URL}gen-${course}-fill.json`)
          if (f.ok) {
            const fl = (await f.json()) as Problem[]
            const seen = new Set(arr.map(p => p.id))
            for (const q of fl) if (q && q.id && !seen.has(q.id)) arr.push(fixGen({ ...q, custom: true, source: q.source || '유사 문항' }))
          }
        } catch { poolFailed.add(course) /* 채우기 파일이 없어도 그대로 */ }
        if (poolFailed.has(course)) { inflight.delete(course); return arr }   // 못 받은 채로는 굳히지 않는다
        cache.set(course, arr)
        return arr
      })
    inflight.set(course, p)
  }
  return p
}
