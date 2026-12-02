import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { qrMatrix, qrPath } from '../lib/qr'
import { useStore } from '../lib/store'
import { typeName, stripCountTag, typeSubUnitId, typeUnitName } from '../data/curriculum'
import { CONCEPTS, type Concept } from '../data/concepts'
import MathText, { isImageUrl } from '../components/MathText'
import { bareChoices } from '../components/ProblemContent'
import VideoModal from '../components/VideoModal'
import type { Problem } from '../types'
import { isStaleChunkError } from '../lib/staleChunk'
import { poolStagesFor } from '../lib/wsPools'
import { problemCoursesOf } from '../data/problemCourses'
import { zbBodyFor } from '../lib/zbPassage'
import { probIndex } from '../lib/probIndex'
import { mainCount, numberLabels, type NoLabel } from '../lib/essayGroup'
import { DEFAULT_SHEET_OPTIONS, DIFF_LABEL, THEMES, spacingMmOf, splitSpec } from '../types'

/* ═══════════════════════════════════════════════════════════════════
   매쓰플랫 원본 PDF 실측 지오메트리 (오답루프실사_매쓰플랫_2026-07-08.md §5~7)
   — 전부 mm. pt 원본 값은 주석에 병기 (1pt = 0.3528mm).
   페이지 구성: 문제지 → 빠른정답(별지) → 해설지(별지), 페이지 번호는 부 전체 연속.
   JS 페이지네이션: 숨김 측정 컨테이너에서 블록 높이 실측 → A4 실물 페이지에 분배.
   ═══════════════════════════════════════════════════════════════════ */
const G = {
  pageW: 210, pageH: 297,          // A4 (595×842pt)
  mx: 14.1,                        // 좌우 여백 40pt
  body1Top: 60,                    // 1p 헤더 구분선 y=170pt
  bodyNTop: 17.6,                  // 연속 페이지 축약 헤더 구분선 y=50pt
  bodyBottom: 282.6,               // 푸터 구분선 y=801pt
  colW: 84.8,                      // 단 폭 240.5pt
  colGap: 11.3,                    // 단 간 32pt
  solW: 85.5,                      // 풀이칸·빠른정답 표 폭 242.5pt
  indent: 11.6,                    // 문항 본문 hanging indent 33pt
  probImgW: 73.2,                  // 문제 이미지 폭 207.5pt (원본 930px 기준)
  solImgW: 64.4,                   // 해설 이미지 폭 182.5pt
  qaColW: 28.5,                    // 빠른정답 3열 등분 열폭 80.8pt
  qaRowH: 8.6,                     // 빠른정답 행높이 24.5pt (최소)
  qaLabelH: 19.2,                  // 「빠른정답」 라벨 영역 (표 시작 y=224.5pt − 헤더 170pt)
  soGap: 8.6,                      // 해설 블록 간 24.4pt
  minSolveH: 40,                   // 풀이칸 행 최소 높이
  // OMR 별지 (§7-bis) — 표 2단, 페이지 절대좌표(mm)
  omrColXL: 12.9,                  // 좌단 표 시작 x 36.5pt
  omrColXR: 109,                   // 우단 표 시작 x 309pt
  omrColW: 88,                     // 단 폭 249.5pt
  omrNoW: 14.1,                    // 번호칸 40pt
  omrRowH: 13.6,                   // 행 높이 38.5pt
  omrRows1: 15,                    // 1페이지 좌단 15행 → 우단 이어짐
}
const CONTENT_W = G.pageW - G.mx * 2               // 181.8
const BODY1_H = G.bodyBottom - G.body1Top          // 222.6
const BODYN_H = G.bodyBottom - G.bodyNTop          // 265.0
const PXMM = 96 / 25.4                             // CSS px per mm

type Dims = Map<string, { w: number; h: number }>

// 🔴 2026-09-29 명수쌤 「과학 오답학습지 출력하면 글자가 너무 작게 나와」 —
//    완자·오투 교재 크롭(public/wanja·otu)은 한 단이 약 468px 인데 매쓰플랫 규격(930px)으로 줄여서
//    단 폭의 절반(약 37mm, 글자 약 4pt)으로 찍혔다(교재 크롭 7,069장 중 6,431장).
//    → 교재 크롭은 468px 를 한 단(73.2mm)으로 본다. 두 단에 걸친 넓은 크롭(1065px 등, 638장)은
//      한 단에 넣으면 여전히 작아서 지면 전폭 띠로 싣는다(아래 layoutBands).
const LOCAL_CROP = /\/(wanja|otu)\//
const basePxOf = (url: string) => (LOCAL_CROP.test(url) ? 468 : 930)
const isWideCrop = (dims: Dims | undefined, url: string | undefined) =>
  !!url && LOCAL_CROP.test(url) && (dims?.get(url)?.w ?? 0) > 700
// 🔴 2026-11-23 윤자혜 «국어지문이 글씨크기가 너무 작음»(해냄 1-2-1 27번) · «01번 오른쪽 그림이 가늘게 붙음»(챌린지 복합양식 02번):
//    긴 공통 지문·그림 11장짜리 글 문항은 한 단(84.8mm)보다 훨씬 길어 «단 높이에 맞춰 통째로 줄이기(fitBox)»가
//    글씨를 절반 이하로 줄였다. → 단 높이를 넘는 글 문항은 지면 전폭 띠로 싣고 본문을 2단으로 흘려 줄이기를 없앤다(글씨·그림이 그대로).
const textWeight = (p: Problem, prev?: Problem) =>
  p.imageUrl ? 0 : zbBodyFor(p, prev).replace(/\[\[그림:[^\]]+\]\]/g, '').length + 450 * ((p.body.match(/\[\[그림:/g) ?? []).length)
const isWideTextCand = (p: Problem, prev?: Problem) => textWeight(p, prev) > 800
// 전폭 띠 글 문항의 단 수 — 2단으로도 쪽 높이를 넘으면 3단(글씨는 그대로, 폭만 좁힘)
const wideColsOf = (m: Record<string, number>, i: number): 2 | 3 =>
  (m[`w${i}`] ?? 0) > BODYN_H * 0.97 && m[`x${i}`] != null && m[`x${i}`] < m[`w${i}`] * 0.9 ? 3 : 2
const wideHOf = (m: Record<string, number>, i: number) => m[wideColsOf(m, i) === 3 ? `x${i}` : `w${i}`] ?? 0
const WIDE_IMG_W = CONTENT_W - G.indent            // 170.2 — 전폭 띠 문항의 그림 최대 폭

// 문제·해설 이미지의 실물 스케일: baseW mm ↔ 원본 한 단 폭(매쓰플랫 930px · 교재 크롭 468px), 작은 이미지는 비례 축소
function scaledImgStyle(dims: Dims | undefined, url: string, baseWmm: number, maxWmm = baseWmm): CSSProperties {
  const d = dims?.get(url)
  if (!d || !d.w) return { width: '100%', maxWidth: `${maxWmm}mm`, height: 'auto' }
  const w = Math.min(maxWmm, d.w * baseWmm / basePxOf(url))
  return { width: `${w}mm`, height: `${w * d.h / d.w}mm` }
}
// 답 이미지: 자연 크기(96dpi 환산) — 셀/칸 폭 내 max-width, height auto (max-h 캡 없음)
function naturalImgStyle(dims: Dims | undefined, url: string, capMm: number): CSSProperties {
  const d = dims?.get(url)
  if (!d || !d.w) return { maxWidth: `${capMm}mm`, height: 'auto' }
  const w = Math.min(capMm, d.w / PXMM)
  return { width: `${w}mm`, height: `${w * d.h / d.w}mm` }
}

function AnswerContent({ text, dims, capMm, style }: { text: string; dims?: Dims; capMm: number; style?: CSSProperties }) {
  if (isImageUrl(text)) return <img src={text} alt="" style={naturalImgStyle(dims, text, capMm)} />
  return <span style={style}><MathText text={text} /></span>
}

/* ── 페이지 정의 ── */
type PageDef =
  | { part: 's'; first: boolean; kind: 'cols'; cols: [number[], number[]]; conceptsFirst: boolean }
  | { part: 's'; first: boolean; kind: 'rows'; rows: number[]; conceptsFirst: boolean }
  | { part: 's'; first: boolean; kind: 'split'; slots: number[]; conceptsFirst: boolean }
  | { part: 's'; first: boolean; kind: 'bands'; bands: Band[]; conceptsFirst: boolean }
  | { part: 'q'; first: boolean; kind: 'qa'; left: number[]; right: number[] }
  | { part: 'so'; first: boolean; kind: 'socols'; cols: [number[], number[]] }
  | { part: 'o'; first: boolean; kind: 'omr'; left: number[]; right: number[] }
  | { part: 'sa'; first: boolean; kind: 'sacols'; cols: [number[], number[]] }

/* 인쇄 작업 단위 — 렌더할 부(문제지 s / 빠른정답 q / 정답해설 so / OMR o)와 파일명 라벨
   act: 'download'=PDF 파일 저장 / 'print'=PDF를 만들어 바로 인쇄창 (둘 다 진짜 PDF — 매쓰플랫 방식) */
// 빠른정답에서 «긴 답» — 그림이 아니고 30자를 넘는 글 답(서술형). 칸을 합쳐 한 줄을 쓴다
const longAns = (a: string) => !isImageUrl(a) && a.length > 30
type Who = { id?: string; name: string }
type PrintJob = {
  label: string; s: boolean; q: boolean; so: boolean; o: boolean; sa: boolean; act?: 'download' | 'print'
  who?: Who          // 이 벌에 찍을 학생(이름·학생별 QR) — 여러 학생 몫을 이어 뽑을 때
  hold?: boolean     // 참이면 쪽 그림만 모아 두고 다음 벌로 — 마지막 벌에서 한 파일로 낸다
}
const PART_FLAG: Record<string, 's' | 'q' | 'so' | 'o' | 'sa'> = {
  '문제지': 's', '빠른정답': 'q', '정답해설': 'so', 'OMR': 'o', '문제+정답': 'sa',
}
const jobOf = (label: string, sel: string[]): PrintJob => ({
  label, s: sel.includes('문제지'), q: sel.includes('빠른정답'), so: sel.includes('정답해설'),
  o: sel.includes('OMR'), sa: sel.includes('문제+정답'),
})

// 블록을 페이지×열에 순서대로 분배. 열에 안 들어가면 다음 열/페이지로. (단독 초과 블록은 그냥 배치)
function fillColumns(heights: number[], gap: number, ncols: number, availFor: (page: number, col: number) => number): number[][][] {
  const out: number[][][] = []
  let i = 0
  while (i < heights.length) {
    const page = out.length
    const cols: number[][] = Array.from({ length: ncols }, () => [])
    for (let c = 0; c < ncols && i < heights.length; c++) {
      const avail = availFor(page, c)
      let used = 0
      while (i < heights.length) {
        const h = heights[i]
        if (cols[c].length > 0 && used + gap + h > avail) break
        used = cols[c].length === 0 ? h : used + gap + h
        cols[c].push(i); i++
        if (used > avail) break
      }
    }
    out.push(cols)
  }
  return out
}

// 전폭 띠가 섞인 문제지 — 두 단 띠와 전폭 띠(넓은 교재 크롭 문항)를 위에서부터 쌓는다.
// 두 단 띠는 남은 문항이 그 쪽에 다 들어가면 두 단 높이를 고르게, 아니면 남은 높이까지 채운다.
type Band = { cols: [number[], number[]]; h: number } | { wide: number; h: number; piece?: number; pieceH?: number }
export function layoutBands(hs: number[], wide: boolean[], wideH: number[], gap: number, availFor: (page: number) => number, colH: number[] = []): Band[][] {
  const pages: Band[][] = []
  let page: Band[] = [], used = 0
  const newPage = () => { pages.push(page); page = []; used = 0 }
  const room = () => availFor(pages.length) - used - (page.length ? gap : 0)
  let i = 0
  while (i < hs.length) {
    if (wide[i]) {
      // 🔴 11/26 윤자혜 «지문이 세로아래로 나와있고 글자 크기가 작음»(챌린지 수난이대 심화): 3단으로도 한 쪽을 넘는 아주 긴 지문은
      //    통째로 줄이지 않고 여러 쪽에 나눠 싣는다 — 쪽마다 두 단씩, 글씨 크기 그대로(long piece).
      const fresh = availFor(page.length ? pages.length + 1 : pages.length)
      if (wideH[i] > fresh * 0.97 && (colH[i] ?? 0) > 0) {
        if (page.length) newPage()
        const H = availFor(pages.length)
        const pieces = Math.max(1, Math.ceil(Math.ceil((colH[i] * 1.06) / H) / 2))
        for (let k = 0; k < pieces; k++) { page.push({ wide: i, h: H, piece: k, pieceH: H }); newPage() }
        i++
        continue
      }
      if (page.length && wideH[i] > room()) newPage()
      used += (page.length ? gap : 0) + wideH[i]
      page.push({ wide: i, h: wideH[i] }); i++
      continue
    }
    let j = i
    while (j < hs.length && !wide[j]) j++
    if (page.length && hs[i] > room()) newPage()
    const rem = room()
    const seg = hs.slice(i, j)
    const total = seg.reduce((a, h) => a + h, 0) + gap * (seg.length - 1)
    const lim0 = total <= 2 * rem ? Math.min(rem, Math.max(total / 2, seg[0])) : rem
    const cols: [number[], number[]] = [[], []]
    const hh = [0, 0]
    for (const [c, lim] of [[0, lim0], [1, rem]] as const) {
      while (i < j) {
        const h = hs[i]
        if (cols[c].length > 0 && hh[c] + gap + h > lim) break
        hh[c] = cols[c].length === 0 ? h : hh[c] + gap + h
        cols[c].push(i); i++
        if (hh[c] > lim) break
      }
    }
    const bh = Math.max(hh[0], hh[1])
    used += (page.length ? gap : 0) + bh
    page.push({ cols, h: bh })
    if (i < j) newPage()
  }
  if (page.length) pages.push(page)
  return pages
}

// studentMode: 학생앱에서 자기 학습지를 PDF 로 받는 화면.
// 선생님용 도구(수정·목록·부별 다운로드)는 숨기고 문제지만 내려받게 한다.
// 🔴 선생님 라우트(/worksheet/:id)를 학생에게 열어 주면 안 된다 — 학생 전용 경로를 따로 둔다.
export default function WorksheetView({ studentMode = false }: { studentMode?: boolean } = {}) {
  const { id } = useParams()
  const nav = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const { worksheets, problems, ensureCourse, poolLoaded, academyProfile } = useStore()
  // 인쇄 작업(job): 지정 부분만 렌더 → 매쓰플랫처럼 문제지/빠른정답/정답해설/OMR 따로 PDF 저장.
  const [job, setJob] = useState<PrintJob | null>(null)
  // 개별 PDF(each) 모드: 남은 부들의 순차 인쇄 큐 — 이전 print() 리턴 후 다음 실행
  const jobQueueRef = useRef<PrintJob[]>([])
  const [video, setVideo] = useState<{ src: string; subtitle?: string; title: string } | null>(null)
  // 다이얼로그에서 넘어온 학생 이름 표시 옵션 (?name=)
  const nameParam = searchParams.get('name')
  // 여러 학생 몫 이어 뽑기에서 모아 둔 쪽 그림(학생 한 명 = 한 묶음)과 출력 옵션(쪽 범위·역순·흑백·매수)
  const accRef = useRef<string[][]>([])
  const outOptsRef = useRef<{ pages?: string; reverse?: boolean; bw?: boolean; copies?: number }>({})
  // 지금 벌에 찍을 학생 — 작업(job)이 정해 주면 그것, 아니면 주소의 ?name=(&sid=)
  const who: Who | null = job?.who ?? (nameParam ? { name: nameParam, id: searchParams.get('sid') ?? undefined } : null)
  const studentName = who?.name ?? null

  const ws = worksheets.find(w => w.id === id)
  const items = useMemo(
    () => { const byId = probIndex(problems); return (ws?.problemIds ?? []).map(pid => byId.get(pid)).filter(p => p != null) },
    [ws, problems],
  )
  // ✍️ 서술형 묶음 번호 — 본문제 N번, 하위문제 (1)(2) (lib/essayGroup.ts, 2026-11-10)
  const labels = useMemo(() => numberLabels(items), [items])
  const theme = ws ? THEMES[ws.theme] : THEMES.pine
  const opts = ws?.options ?? DEFAULT_SHEET_OPTIONS

  /* ── 조판 0단계: 문항이 든 문제은행을 불러온다 (lib/wsPools.ts — 무한 「조판 중…」 수정, 2026-09-21) ──
     같은 학년·과목 → 같은 학교급 → 과목 전체 순으로, 못 찾은 문항이 있을 때만 다음 단계로 넓힌다.
     끝까지 못 찾은 문항은 빼고 조판한다 — 어떤 경우에도 멈춰 있지 않는다. */
  const stages = useMemo(() => {
    if (!ws) return []
    const zb = problemCoursesOf(ws.problemIds)            // 📒 족보닷컴 학습지 — 문항 id 가 과정을 알려 준다
    return zb.length ? [zb, ...poolStagesFor(ws.grade, ws.subject)] : poolStagesFor(ws.grade, ws.subject)
  }, [ws?.id, ws?.grade, ws?.subject])   // eslint-disable-line react-hooks/exhaustive-deps
  const missingIds = useMemo(() => {
    if (!ws) return 0
    const have = new Set(items.map(p => p.id))
    return (ws.problemIds ?? []).filter(pid => !have.has(pid)).length
  }, [ws, items])
  const [stage, setStage] = useState(0)
  useEffect(() => { setStage(0) }, [ws?.id])
  useEffect(() => {
    if (!ws || missingIds === 0 || stage >= stages.length) return
    const cs = stages[stage]
    cs.forEach(c => ensureCourse(c))
    if (cs.every(c => poolLoaded.has(c))) setStage(n => n + 1)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ws?.id, missingIds, stage, stages, poolLoaded])
  const poolsSettled = !!ws && (missingIds === 0 || stage >= stages.length)

  /* ── 조판 1단계: 이미지 원본 크기 로드 (로드 완료까지 "조판 중…") ── */
  const [imgDims, setImgDims] = useState<Dims | null>(null)
  const [measured, setMeasured] = useState<Record<string, number> | null>(null)
  const measRef = useRef<HTMLDivElement>(null)
  const measuredRef = useRef(false)      // soon() 이 rAF·setTimeout 둘 다 부르므로 중복 측정 방지

  // 🔴 실제로 찾은 문항 id 로 키를 만든다 — 문제은행이 늦게 도착해도 다시 조판한다
  //    (예전엔 problemIds 로 만들어서, 문항이 비어 있던 첫 조판 결과에 그대로 굳었다)
  const layoutKey = ws && poolsSettled ? `${ws.id}|${items.map(p => p.id).join(',')}|${JSON.stringify(opts)}|${ws.theme}` : ''
  useEffect(() => {
    setImgDims(null); setMeasured(null); measuredRef.current = false
    if (!ws || !poolsSettled) return
    let alive = true
    const urls = new Set<string>()
    for (const p of items) {
      if (p.imageUrl) urls.add(p.imageUrl)
      if (isImageUrl(p.answer)) urls.add(p.answer)
      if (isImageUrl(p.solution)) urls.add(p.solution)
    }
    // 🔴 응답이 없는 이미지 URL 하나가 학습지 조판을 **영영** 막는다 (2026-08-07 실측:
    //    죽은 정답 이미지 때문에 「조판 중…」 에서 멈췄다). onerror 조차 안 오는 주소가 있다.
    //    8초 안에 대답이 없으면 없는 것으로 치고 나머지로 조판한다.
    const IMG_TIMEOUT = 8000
    Promise.all([...urls].map(u => new Promise<[string, { w: number; h: number }] | null>(res => {
      const img = new Image()
      let done = false
      const finish = (v: [string, { w: number; h: number }] | null) => { if (!done) { done = true; res(v) } }
      const t = setTimeout(() => finish(null), IMG_TIMEOUT)
      img.onload = () => { clearTimeout(t); finish([u, { w: img.naturalWidth, h: img.naturalHeight }]) }
      img.onerror = () => { clearTimeout(t); finish(null) }
      img.src = u
    }))).then(entries => {
      if (alive) setImgDims(new Map(entries.filter((e): e is [string, { w: number; h: number }] => e != null)))
    })
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layoutKey])

  /* ── 조판 2단계: 폰트 준비 후 숨김 컨테이너에서 블록 높이 실측 ── */
  useEffect(() => {
    if (!imgDims || measured) return
    let alive = true
    // 🔴 rAF 한 번만 노려서 재면, 그 순간 측정 DOM 이 아직 안 붙어 있으면 영영 안 잰다
    //    ("조판 중…" 에서 멈춤, 2026-08-07 실측). DOM 이 생길 때까지 짧게 다시 본다.
    // 🔴 rAF 는 탭이 비활성이면 아예 돌지 않는다 — 다른 탭에서 열어 둔 학습지가
    //    「조판 중…」 에서 멈춘다 (2026-08-07 실측). setTimeout 을 같이 걸어 둔다.
    const soon = (fn: () => void) => { requestAnimationFrame(fn); setTimeout(fn, 50) }
    const measure = (tries = 0) => {
      if (!alive || measuredRef.current) return
      const el = measRef.current
      const marks = el?.querySelectorAll<HTMLElement>('[data-mk]')
      if (!el || !marks || marks.length === 0) {
        if (tries < 60) soon(() => measure(tries + 1))
        return
      }
      // 🔴 2026-11-07 명수쌤 «학습지 문제가 잘려서 출제됨»: 본문 안 `[[그림:figs/…]]` 그림은
      //    1단계(imgDims)에서 미리 받지 않아, 아직 안 내려온 상태(높이 0)로 재면 문항 높이가
      //    그림만큼 작게 잡힌다 → 그 문항이 쪽 아래에 배정돼 그림이 잘린다.
      //    측정 상자 안의 그림이 다 내려올 때까지(최대 8초) 기다렸다가 잰다.
      const pending = [...el.querySelectorAll<HTMLImageElement>('img')].filter(im => !im.complete)
      if (pending.length > 0 && tries < 160) { setTimeout(() => measure(tries + 1), 50); return }
      const hs: Record<string, number> = {}
      // 수식(KaTeX) 분수·첨자는 줄 상자 밖으로 조금 내려간다 — offsetHeight 만 쓰면 단 끝 분모가 1mm 잘렸다(11-07).
      //    블록 안 수식·그림의 실제 아래 끝까지 넣어 잰다.
      marks.forEach(m => {
        const top = m.getBoundingClientRect().top
        let h = m.offsetHeight
        m.querySelectorAll<HTMLElement>('.katex, img').forEach(e => { h = Math.max(h, e.getBoundingClientRect().bottom - top) })
        hs[m.dataset.mk!] = h / PXMM
      })
      measuredRef.current = true
      setMeasured(hs)
    }
    // 🔴 document.fonts.ready 가 끝내 resolve 되지 않는 경우가 있다 (KaTeX 가 수식마다
    //    폰트를 더 부르면 pending 으로 되돌아간다). 그러면 조판이 영영 시작되지 않는다
    //    — 「조판 중…」 에서 멈춤 (2026-08-07 실측). 3초를 넘기면 그냥 잰다.
    let started = false
    const start = () => { if (!started) { started = true; soon(() => measure()) } }
    document.fonts.ready.then(start)
    const fontT = setTimeout(start, 3000)
    return () => { alive = false; clearTimeout(fontT) }
  }, [imgDims, measured])

  const concepts = (ws?.conceptIds ?? [])
    .map(cid => CONCEPTS.find(c => c.id === cid))
    .filter(c => c != null)

  // 개념 배치: 맨 앞(기본) / 각 단원 앞 — 'unit'이면 단원 첫 문항 블록 위에 개념 박스를 붙인다
  const conceptPlacement = concepts.length > 0 ? (opts.conceptPlacement ?? 'front') : 'front'
  const unitKeyOfSub = (subId: string) => subId.replace(/m\d+s\d+$/, '')
  const conceptBefore = useMemo(() => {
    const m = new Map<number, Concept[]>()
    if (conceptPlacement !== 'unit' || concepts.length === 0) return m
    const firstIdxOfUnit = new Map<string, number>()
    items.forEach((p, i) => {
      const k = unitKeyOfSub(typeSubUnitId(p.typeId))
      if (!firstIdxOfUnit.has(k)) firstIdxOfUnit.set(k, i)
    })
    for (const c of concepts) {
      const idx = firstIdxOfUnit.get(unitKeyOfSub(c.subId)) ?? 0   // 매칭 단원 없으면 1번 앞
      const arr = m.get(idx) ?? []
      arr.push(c)
      m.set(idx, arr)
    }
    return m
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conceptPlacement, items, ws?.conceptIds])

  const qaRows = useMemo(() => {
    // 한 줄에 최대 3문항. 긴 답(서술형 등)은 칸을 합쳐 혼자 한 줄을 차지한다 — 좁은 칸에서 세로로 흘러내리지 않게
    const rows: number[][] = []
    let cur: number[] = []
    items.forEach((p, i) => {
      if (longAns(p.answer)) {
        if (cur.length) { rows.push(cur); cur = [] }
        rows.push([i])
      } else {
        cur.push(i)
        if (cur.length === 3) { rows.push(cur); cur = [] }
      }
    })
    if (cur.length) rows.push(cur)
    return rows
  }, [items])

  /* ── 조판 3단계: 페이지 분배 ── */
  const pagesAll = useMemo<PageDef[] | null>(() => {
    if (!measured || !ws || items.length === 0) return null
    const S = spacingMmOf(opts.spacing)
    const defs: PageDef[] = []
    const frontConcepts = conceptPlacement === 'front' && concepts.length > 0
    const conceptsH = frontConcepts ? (measured['concepts'] ?? 0) + 5 : 0
    const avail1 = BODY1_H - conceptsH

    // 1부. 문제지
    if (opts.layout === 'basic' && opts.wrongNoteArea) {
      // 풀이칸: 문항당 1행(전폭), 행 높이 = max(문제, 40mm)
      const rowH = items.map((_, i) => Math.max(measured[`p${i}`] ?? 0, G.minSolveH))
      fillColumns(rowH, S, 1, p => p === 0 ? avail1 : BODYN_H)
        .forEach((cols, pi) => defs.push({ part: 's', first: pi === 0, kind: 'rows', rows: cols[0], conceptsFirst: pi === 0 && frontConcepts }))
    } else if (opts.layout === 'basic') {
      const hs = items.map((_, i) => measured[`p${i}`] ?? 0)
      // 넓은 교재 크롭은 항상 전폭, 긴 글 문항은 한 단에 넣으면 단 높이를 넘을 때만 전폭(2단 흘림)
      const wide = items.map((p, i) => measured[`w${i}`] != null && (!!p.imageUrl || hs[i] > BODYN_H * 0.97))
      if (wide.some(Boolean)) {
        layoutBands(hs, wide, items.map((_, i) => wideHOf(measured, i)), S, p => p === 0 ? avail1 : BODYN_H, items.map((p, i) => p.imageUrl ? 0 : hs[i]))
          .forEach((bands, pi) => defs.push({ part: 's', first: pi === 0, kind: 'bands', bands, conceptsFirst: pi === 0 && frontConcepts }))
      } else {
        fillColumns(hs, S, 2, p => p === 0 ? avail1 : BODYN_H)
          .forEach((cols, pi) => defs.push({ part: 's', first: pi === 0, kind: 'cols', cols: [cols[0], cols[1]], conceptsFirst: pi === 0 && frontConcepts }))
      }
    } else {
      const per = splitSpec(opts.layout).per
      for (let i = 0; i < items.length; i += per) {
        const slots: number[] = []
        for (let k = i; k < Math.min(i + per, items.length); k++) slots.push(k)
        defs.push({ part: 's', first: i === 0, kind: 'split', slots, conceptsFirst: i === 0 && frontConcepts })
      }
    }

    // 2부. 빠른정답 — 좌단 3열 표, 넘치면 우단으로 흐름
    const qaH = qaRows.map((_, r) => Math.max(measured[`q${r}`] ?? 0, G.qaRowH))
    fillColumns(qaH, 0, 2, p => p === 0 ? BODY1_H - G.qaLabelH : BODYN_H)   // 첫 쪽은 오른쪽 단도 제목 높이만큼 내려 그린다
      .forEach((cols, pi) => defs.push({ part: 'q', first: pi === 0, kind: 'qa', left: cols[0], right: cols[1] }))

    // 3부. 해설지 — 2단(세로 구분선 없음), 블록 간 8.6mm
    const soH = items.map((_, i) => measured[`s${i}`] ?? 0)
    fillColumns(soH, G.soGap, 2, p => p === 0 ? BODY1_H : BODYN_H)
      .forEach((cols, pi) => defs.push({ part: 'so', first: pi === 0, kind: 'socols', cols: [cols[0], cols[1]] }))

    // 5부. 문제+정답 한 장 — 문제지와 같은 2단인데 문항마다 정답이 붙는다
    {
      const saH = items.map((_, i) => measured[`a${i}`] ?? 0)
      fillColumns(saH, S, 2, p => p === 0 ? BODY1_H : BODYN_H)
        .forEach((cols, pi) => defs.push({ part: 'sa', first: pi === 0, kind: 'sacols', cols: [cols[0], cols[1]] }))
    }

    // 4부. OMR (§7-bis) — 행 13.6mm 고정 2단 표, 좌단 15행 → 우단 이어짐, 넘치면 다음 페이지
    {
      let oi = 0, opi = 0
      while (oi < items.length) {
        const perCol = opi === 0 ? G.omrRows1 : Math.floor(BODYN_H / G.omrRowH)
        const left: number[] = [], right: number[] = []
        for (let k = 0; k < perCol && oi < items.length; k++) left.push(oi++)
        for (let k = 0; k < perCol && oi < items.length; k++) right.push(oi++)
        defs.push({ part: 'o', first: opi === 0, kind: 'omr', left, right })
        opi++
      }
    }

    return defs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [measured, layoutKey, items, qaRows, concepts.length])

  // job이 걸리면: 해당 부분만 렌더된 뒤 → 화면의 A4 페이지들을 캡처해 **진짜 PDF**로 조립(매쓰플랫 방식).
  // download=파일 저장 / print=PDF를 숨김 iframe에 띄워 바로 인쇄창.
  // window.print()+CSS 방식은 브라우저 인쇄 설정(여백·배율·용지)에 따라 조판이 깨져서 폐지했다 (2026-08-01).
  const [making, setMaking] = useState(false)   // "PDF 만드는 중…" 오버레이
  const [prog, setProg] = useState('')          // 몇 쪽째 뜨는 중인지
  // 🔴 12/02 점검: 이 칸이 «학습지를 찾을 수 없습니다» 조기 반환 뒤에 있어, 학습지가 늦게 읽히거나 지워지는 순간 화면이 통째로 죽었다(훅 순서 어긋남)
  const [hwpx, setHwpx] = useState<string | null>(null)
  const nativeRef = useRef(false)               // 이번 출력은 브라우저 인쇄 길로 가는 중(한 번 넘어가면 남은 벌도 같은 길)
  useEffect(() => {
    if (!job || !ws) return
    let alive = true
    // rAF 2번 — job 반영 렌더가 화면에 완전히 커밋된 뒤 캡처
    const raf = requestAnimationFrame(() => requestAnimationFrame(async () => {
      if (!alive) return
      setMaking(true)
      try {
        // 🔴 PDF 조판기는 무거워서 이 화면에서만 동적으로 불러온다(초기 로딩 단축).
        //    그런데 새 버전이 배포되면 파일 이름의 해시가 바뀌어 **열어 둔 탭이 부르는 옛 청크가
        //    서버에서 사라진다.** 그러면 "Failed to fetch dynamically imported module" 이 뜨는데,
        //    선생님에겐 영문 TypeError 로만 보여서 앱이 고장난 것처럼 읽힌다 (2026-08-13 실제 문의).
        //    → 이 경우만 가려내 "새로고침하면 됩니다"로 안내한다. 원인이 다르면 종전대로 알린다.
        const mod = await import('../lib/sheetPdf').catch((e: unknown) => {
          if (isStaleChunkError(e)) {
            if (confirm(
              '새 버전이 배포되어 지금 열어 둔 화면이 오래됐어요.\n' +
              '새로고침하면 바로 인쇄·저장할 수 있습니다.\n\n지금 새로고침할까요?',
            )) { location.reload() }
            return null            // 취소하면 조용히 멈춘다 — 같은 오류창을 두 번 띄우지 않는다
          }
          throw e
        })
        if (!mod) return
        const { capturePages, pdfFromShots, savePdf, printPdf, printNative, rasterSupported } = mod
        // 🔴 2026-11-20 «출력이 잘 안 된다» — 화면을 그림으로 떠서 PDF 를 만드는 길은 사파리·아이패드·아이폰에서 막혀 있고,
        //    그림 하나를 못 받으면 문항이 빠진 채 나갔다. 이제 ① 이 브라우저가 할 수 있는지 먼저 재고
        //    ② 뜨다가 실패하면(그림 못 받음·시간 초과·메모리) ③ 브라우저 인쇄 길로 저절로 넘어간다.
        let native = nativeRef.current || !(await rasterSupported())
        if (!native) {
          try {
            accRef.current.push(await capturePages((d, t) => setProg(`${Math.min(d + 1, t)}/${t}쪽`)))
            if (!job.hold) {
              const groups = accRef.current
              accRef.current = []
              const doc = await pdfFromShots(groups, outOptsRef.current)
              const filename = `${ws.title}_${job.label}`.replace(/\s+/g, '_')
              if (job.act === 'print') printPdf(doc, filename)
              else savePdf(doc, filename)
            }
          } catch (e) {
            if (isStaleChunkError(e)) throw e
            console.warn('PDF 뜨기 실패 — 브라우저 인쇄로 넘어감', String(e).slice(0, 160))
            native = true
          }
        }
        if (native) {
          // 여러 학생 몫을 잇던 중이었으면 앞에서 모은 그림은 버리고, 남은 벌은 한 벌씩 인쇄 창으로 보낸다
          nativeRef.current = true
          accRef.current = []
          setMaking(false)
          await printNative(outOptsRef.current, job.act !== 'print')
        }
      } catch (e) {
        accRef.current = []; jobQueueRef.current = []; nativeRef.current = false
        alert('출력을 만들지 못했습니다. 화면을 새로고침한 뒤 다시 해 주세요.\n' + String(e).slice(0, 120))
      }
      if (!alive) return
      setMaking(false); setProg('')
      const next = jobQueueRef.current.shift()
      if (next) { setJob(next); return }
      setJob(null)
      nativeRef.current = false
      // 자동 실행(다이얼로그 경유)이었다면 쿼리 제거 → 이후엔 일반 미리보기 화면
      if (new URLSearchParams(window.location.hash.split('?')[1] ?? '').has('out')) {
        setSearchParams({}, { replace: true })
      }
    }))
    return () => { alive = false; cancelAnimationFrame(raf) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job, ws])

  // 다운로드/인쇄 다이얼로그 쿼리(?out=문제지,정답해설&mode=one|each&name=…) — 조판 완료 후 자동 인쇄
  const autoRan = useRef(false)
  const ready0 = pagesAll != null
  useEffect(() => {
    if (!ready0 || autoRan.current) return
    const out = searchParams.get('out')
    if (!out) return
    autoRan.current = true
    // 학생 화면은 주소(?out=정답해설)로 바꿔 넣어도 문제지만 (2026-11-28 점검)
    const sel = out.split(',').filter(p => p in PART_FLAG && (!studentMode || p === '문제지'))
    if (sel.length === 0) { setSearchParams({}, { replace: true }); return }
    const act = searchParams.get('act') === 'print' ? 'print' as const : 'download' as const
    // 출력 옵션(쪽 범위·역순·흑백·매수)
    const copies = Number(searchParams.get('copies') ?? '1')
    outOptsRef.current = {
      pages: searchParams.get('pages') ?? undefined,
      reverse: searchParams.get('rev') === '1',
      bw: searchParams.get('bw') === '1',
      copies: Number.isFinite(copies) ? copies : 1,
    }
    accRef.current = []
    // 여러 학생 몫(?who=<학생 id>~<이름> 여러 개) — 학생마다 한 벌씩 조판해 한 파일로 잇는다
    const whos: (Who | undefined)[] = searchParams.getAll('who').map(v => {
      const i = v.indexOf('~')
      return i < 0 ? { name: v } : { id: v.slice(0, i) || undefined, name: v.slice(i + 1) }
    }).filter(w => w.name)
    if (whos.length === 0) whos.push(undefined)
    const groups: [string, string[]][] = searchParams.get('mode') === 'each' && sel.length > 1
      ? sel.map(p => [p, [p]])
      : [[sel.length === 4 ? '전체' : sel.join('_'), sel]]
    const jobs: PrintJob[] = []
    for (const [label, parts] of groups) {
      whos.forEach((w, i) => jobs.push({ ...jobOf(label, parts), act, who: w, hold: i < whos.length - 1 }))
    }
    jobQueueRef.current = jobs.slice(1)
    setJob(jobs[0])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready0, searchParams])

  if (!ws) return <div className="text-ink2">학습지를 찾을 수 없습니다.</div>

  const printPart = (label: string, ...sel: string[]) => setJob({ ...jobOf(label, sel), act: 'download' })
  const printAll = () => setJob({ ...jobOf('전체', ['문제지', '빠른정답', '정답해설', 'OMR']), act: 'print' })
  // 「문제+정답」은 문제지와 겹치는 부라서, 아무것도 지정하지 않은 기본 화면에서는 감춘다.
  // ?preview=문제+정답 이면 PDF 를 만들지 않고 화면으로만 보여준다(미리보기).
  const preview = searchParams.get('preview')
  const previewSel = preview ? preview.split(',').filter(p => p in PART_FLAG) : null
  const previewJob = previewSel && previewSel.length > 0 ? jobOf('미리보기', previewSel) : null
  const eff = job ?? previewJob
  // 🔴 2026-11-28 점검: 학생 «📄 PDF» 화면(studentMode)도 아래 A4 미리보기에 빠른정답·정답해설·OMR 을 다 그렸다
  //    (시험 중·정답 비공개 학습지 포함). 학생 화면은 문제지만 그린다 — 주소 ?preview= 로도 바꿀 수 없다.
  const show: Record<'s' | 'q' | 'so' | 'o' | 'sa', boolean> = studentMode
    ? { s: true, q: false, so: false, o: false, sa: false }
    : {
      s: eff ? eff.s : true, q: eff ? eff.q : true, so: eff ? eff.so : true, o: eff ? eff.o : true,
      sa: eff ? eff.sa : false,
    }

  const fmtDate = (d: Date) =>
    `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`
  const dateText = opts.showDate
    ? (opts.customDate ? opts.customDate.replaceAll('-', '.') : fmtDate(new Date(ws.createdAt)))
    : null

  // 부제: 전체 문항의 단원 범위 (첫 단원 ~ 끝 단원) — 첫 문항만 표기하던 버그 수정
  const subtitle = (() => {
    if (!items.length) return ''
    const a = typeUnitName(items[0].typeId)
    const b = typeUnitName(items[items.length - 1].typeId)
    return a === b ? a : `${a} ~ ${b}`
  })()

  // 매쓰플랫 실측(2026-08-06, 원본 PDF): 유형명은 「| 유형명 |」처럼 파이프로 감싸고 7pt.
  // 부가정보(난이도·정답률·신경향·연관)는 옵션을 켰을 때만 파이프 뒤에 ' · '로 잇는다.
  const caption = (p: Problem) => {
    const parts: string[] = []
    if (opts.showTypeName) parts.push(`| ${stripCountTag(typeName(p.typeId))} |`)
    if (opts.showDiff) parts.push(DIFF_LABEL[p.diff])
    if (opts.showCorrectRate && p.correctRate != null) parts.push(`정답률 ${p.correctRate}%`)
    if (opts.showNew && p.isNew) parts.push('신경향')
    // 연관 문항 정보: 같은 쌍둥이 그룹 문항 번호
    if (opts.showRelated && p.twinGroup) {
      const rel = items.map((x, xi) => x.id !== p.id && x.twinGroup === p.twinGroup ? labels[xi]?.short ?? String(xi + 1) : '').filter(Boolean)
      if (rel.length) parts.push(`연관 ${rel.join(',')}번`)
    }
    return parts.join(' · ')
  }
  const onVideo = (pp: Problem, ii: number) =>
    setVideo({ src: pp.videoUrl!, subtitle: pp.subtitleUrl, title: `${labels[ii]?.short ?? ii + 1}번 풀이영상` })

  const conceptsEl = concepts.length > 0 ? (
    <div style={{ border: `0.5pt solid ${theme.main}`, borderRadius: '1.5mm', padding: '3.5mm' }}>
      <div style={{ fontSize: '10pt', fontWeight: 800, color: theme.main, marginBottom: '2mm' }}>■ 개념 정리</div>
      <div className="grid gap-3 sm:grid-cols-2">
        {concepts.map(c => (
          <div key={c.id}>
            <b style={{ fontSize: '9.5pt' }}>{c.title}</b>
            {c.lines.map((l, li) => (
              <div key={li} style={{ fontSize: '9pt', lineHeight: 1.6, color: '#5c5c5c' }}>· <MathText text={l} /></div>
            ))}
          </div>
        ))}
      </div>
    </div>
  ) : null

  const dims = imgDims ?? undefined
  const S = spacingMmOf(opts.spacing)

  /* ── 렌더 조각들 ── */
  // 단원 앞 개념 박스 (배치 'unit' — 단원 첫 문항 블록 위에 붙어 함께 실측·조판된다)
  const conceptGroupEl = (list: Concept[]) => (
    <div style={{ border: `0.5pt solid ${theme.main}`, borderRadius: '1.5mm', padding: '3mm', marginBottom: '3mm' }}>
      <div style={{ fontSize: '9pt', fontWeight: 800, color: theme.main, marginBottom: '1.5mm' }}>■ 개념 정리</div>
      {list.map(c => (
        <div key={c.id} style={{ marginBottom: '1.5mm' }}>
          <b style={{ fontSize: '9pt' }}>{c.title}</b>
          {c.lines.map((l, li) => (
            <div key={li} style={{ fontSize: '8.5pt', lineHeight: 1.55, color: '#5c5c5c' }}>· <MathText text={l} /></div>
          ))}
        </div>
      ))}
    </div>
  )
  const problemAt = (i: number, wide = false, cols = 2) => (
    <>
      {conceptBefore.get(i) && conceptGroupEl(conceptBefore.get(i)!)}
      <ProblemBlock p={items[i]} prev={items[i - 1]} idx={i} label={labels[i]} caption={caption(items[i])} themeMain={theme.main} dims={dims} onVideo={onVideo} wide={wide} cols={cols} />
    </>
  )
  const solveRowAt = (i: number, rowH: number, body?: ReactNode) => (
    <div key={items[i].id} style={{ display: 'flex', justifyContent: 'space-between', minHeight: `${rowH}mm`, marginBottom: `${S}mm` }}>
      <div style={{ width: `${G.colW}mm`, flex: 'none' }}>{body ?? problemAt(i)}</div>
      {/* 풀이칸: 상단 0.5pt 검정 실선 + '풀이' 라벨 9pt #777, 내부 완전 공백 */}
      <div style={{ width: `${G.solW}mm`, flex: 'none' }}>
        <div style={{ borderTop: '0.5pt solid #000000' }} />
        <div style={{ fontSize: '9pt', fontWeight: 700, color: '#777777', paddingLeft: '3.5mm', marginTop: '3mm' }}>풀이</div>
      </div>
    </div>
  )
  const qaRowAt = (r: number, isLast: boolean) => qaRows[r].length === 1 && longAns(items[qaRows[r][0]].answer) ? (
    // 칸 합친 줄 — 긴 답 하나가 표 너비 전체를 쓴다
    <div key={r} style={{
      minHeight: `${G.qaRowH}mm`, display: 'flex', alignItems: 'center', gap: '1.6mm',
      paddingLeft: '2mm', paddingRight: '1mm', paddingTop: '0.8mm', paddingBottom: '0.8mm',
      borderBottom: isLast ? 'none' : '0.25pt solid #bfbfbf',
    }}>
      <b style={{ fontSize: '10pt', color: theme.main, flex: 'none' }}>{String(qaRows[r][0] + 1).padStart(2, '0')}</b>
      <span style={{ fontSize: '9pt', lineHeight: 1.4, minWidth: 0 }}>
        <AnswerContent text={items[qaRows[r][0]].answer} dims={dims} capMm={60} />
      </span>
    </div>
  ) : (
    <div key={r} style={{
      display: 'grid', gridTemplateColumns: `repeat(3, ${G.qaColW}mm)`,
      borderBottom: isLast ? 'none' : '0.25pt solid #bfbfbf',
    }}>
      {[0, 1, 2].map(k => {
        const idx = qaRows[r][k]
        return (
          <div key={k} style={{
            minHeight: `${G.qaRowH}mm`, display: 'flex', alignItems: 'center', gap: '1.6mm',
            paddingLeft: '2mm', paddingRight: '1mm', paddingTop: '0.8mm', paddingBottom: '0.8mm',
            borderRight: k < 2 ? '0.5pt solid #bfbfbf' : 'none',
          }}>
            {idx != null && (
              <>
                <b style={{ fontSize: '10pt', color: theme.main, flex: 'none' }}>{labels[idx] ? (labels[idx].sub ? labels[idx].short : labels[idx].big) : String(idx + 1).padStart(2, '0')}</b>
                {/* 긴 서술형 답(30자 넘음)은 작은 글씨로 — 10pt 그대로면 좁은 칸에 세로로 흘러 단을 넘친다(11-07) */}
                <span style={{ fontSize: longAns(items[idx].answer) ? '7pt' : '10pt', lineHeight: longAns(items[idx].answer) ? 1.35 : undefined, minWidth: 0 }}>
                  <AnswerContent text={items[idx].answer} dims={dims} capMm={18} />
                </span>
              </>
            )}
          </div>
        )
      })}
    </div>
  )
  // 빠른정답 표 세그먼트: 최상·최하 1pt #3f3f3f, 좌우 바깥 테두리 없음(개방형)
  const qaSegment = (rows: number[], av: number) => rows.length === 0 ? null : (
    <div style={{ width: `${G.solW}mm`, borderTop: '1pt solid #3f3f3f', borderBottom: '1pt solid #3f3f3f' }}>
      {rows.map((r, k) => <div key={r}>{fitBox(qaRowAt(r, k === rows.length - 1), `q${r}`, G.solW, av)}</div>)}
    </div>
  )
  const solutionAt = (i: number) => (
    <SolutionBlock p={items[i]} idx={i} label={labels[i]} themeMain={theme.main} dims={dims} withBody={opts.solutionWithBody} />
  )
  // 「문제+정답」 한 장 — 문제 바로 아래에 정답을 붙인다(선생님 대조용·자습용)
  const probAnsAt = (i: number) => (
    <>
      {problemAt(i)}
      <InlineAnswer p={items[i]} themeMain={theme.main} dims={dims} />
    </>
  )

  const header1 = (
    <PageHeader1 theme={theme.main} grade={ws.tags?.[0] || ws.grade} title={ws.title} subtitle={subtitle}
      dateText={dateText} count={mainCount(items)} author={ws.author} studentName={studentName}
      qrText={opts.showQr === false ? null : qrLinkOf(ws.id, who?.id)}
      logo={academyProfile.logoOff ? null : academyProfile.logo ?? null} />
  )
  const headerN = <PageHeaderN title={ws.title} subtitle={subtitle} />

  // 🔴 2026-11-07 «문제가 잘려서 출제됨» 전수조사: 한 문항이 단 높이(한 쪽)보다 긴 서술형·자료형이 있다
  //    (예: 화학·지구과학 «t51» 문항 352mm > 쪽 265mm). 어디에 놓아도 잘리므로, 그런 블록만
  //    잰 폭 그대로 그린 뒤 단 높이에 맞게 비율대로 줄인다(글자 배치는 잰 것과 같다).
  const availOf = (pg: PageDef) => !pg.first ? BODYN_H
    : BODY1_H - ('conceptsFirst' in pg && pg.conceptsFirst ? (measured?.['concepts'] ?? 0) + 5 : 0)
  const fitBox = (node: ReactNode, key: string, wMm: number, availMm: number): ReactNode => {
    const h = measured?.[key] ?? 0
    if (!(h > availMm)) return node
    const z = (availMm / h) * 0.99
    return (
      <div style={{ width: `${wMm * z}mm`, height: `${h * z}mm`, overflow: 'hidden' }}>
        <div style={{ width: `${wMm}mm`, transform: `scale(${z})`, transformOrigin: '0 0' }}>{node}</div>
      </div>
    )
  }

  const renderBody = (pg: PageDef) => {
    if (pg.kind === 'rows') return (
      <div style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
        {pg.conceptsFirst && <div style={{ marginBottom: '5mm' }}>{conceptsEl}</div>}
        <div style={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
          {pg.rows.map(i => {
            const av = availOf(pg), h = measured?.[`p${i}`] ?? 0
            return solveRowAt(i, Math.min(av, Math.max(h, G.minSolveH)), fitBox(problemAt(i), `p${i}`, G.colW, av))
          })}
        </div>
      </div>
    )
    if (pg.kind === 'cols' || pg.kind === 'socols' || pg.kind === 'sacols') {
      const isS = pg.kind === 'cols'
      const isSA = pg.kind === 'sacols'
      const gap = isS || isSA ? S : G.soGap
      // 🔴 2026-11-07: 오른쪽 단이 «문제+정답»(sacols)인데도 해설 블록(solutionAt)을 그려,
      //    잰 높이(a)와 그린 것이 달라 넘쳤다 → 두 단이 같은 블록을 그린다.
      const av = availOf(pg)
      const cell = (i: number) => isSA ? fitBox(probAnsAt(i), `a${i}`, G.colW, av)
        : isS ? fitBox(problemAt(i), `p${i}`, G.colW, av)
        : fitBox(solutionAt(i), `s${i}`, G.colW, av)
      return (
        <div style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
          {pg.kind === 'cols' && pg.conceptsFirst && <div style={{ marginBottom: '5mm' }}>{conceptsEl}</div>}
          <div style={{ position: 'relative', flex: 1, minHeight: 0, overflow: 'hidden' }}>
            {/* 중앙 세로 구분선 1pt #e7e7e7 — 기본 2단(문제지)에만, 해설지엔 없음 */}
            {(isS || isSA) && <div style={{ position: 'absolute', left: '50%', top: 0, bottom: 0, width: '1px', background: '#e7e7e7' }} />}
            <div style={{ position: 'absolute', left: 0, top: 0, width: `${G.colW}mm` }}>
              {pg.cols[0].map(i => <div key={i} style={{ marginBottom: `${gap}mm` }}>{cell(i)}</div>)}
            </div>
            <div style={{ position: 'absolute', right: 0, top: 0, width: `${G.colW}mm` }}>
              {pg.cols[1].map(i => <div key={i} style={{ marginBottom: `${gap}mm` }}>{cell(i)}</div>)}
            </div>
          </div>
        </div>
      )
    }
    if (pg.kind === 'bands') return (
      <div style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
        {pg.conceptsFirst && <div style={{ marginBottom: '5mm' }}>{conceptsEl}</div>}
        <div style={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
          {pg.bands.map((b, k) => 'wide' in b && b.piece != null
            ? (
              <div key={k} style={{ width: `${CONTENT_W}mm`, height: `${b.pieceH}mm`, overflow: 'hidden' }}>
                <div style={{ width: `${CONTENT_W}mm`, height: `${b.pieceH}mm`, columnCount: 2, columnGap: `${G.colGap}mm`, columnFill: 'auto', transform: `translateX(-${b.piece * (CONTENT_W + G.colGap)}mm)` }}>
                  {problemAt(b.wide)}
                </div>
              </div>
            )
            : 'wide' in b
            ? <div key={k} style={{ marginBottom: `${S}mm` }}>{(() => { const c = measured ? wideColsOf(measured, b.wide) : 2; return fitBox(problemAt(b.wide, true, c), c === 3 ? `x${b.wide}` : `w${b.wide}`, CONTENT_W, availOf(pg)) })()}</div>
            : (
              <div key={k} style={{ position: 'relative', height: `${b.h}mm`, marginBottom: `${S}mm` }}>
                <div style={{ position: 'absolute', left: '50%', top: 0, bottom: 0, width: '1px', background: '#e7e7e7' }} />
                <div style={{ position: 'absolute', left: 0, top: 0, width: `${G.colW}mm` }}>
                  {b.cols[0].map(i => <div key={i} style={{ marginBottom: `${S}mm` }}>{fitBox(problemAt(i), `p${i}`, G.colW, availOf(pg))}</div>)}
                </div>
                <div style={{ position: 'absolute', right: 0, top: 0, width: `${G.colW}mm` }}>
                  {b.cols[1].map(i => <div key={i} style={{ marginBottom: `${S}mm` }}>{fitBox(problemAt(i), `p${i}`, G.colW, availOf(pg))}</div>)}
                </div>
              </div>
            ))}
        </div>
      </div>
    )
    if (pg.kind === 'split') {
      const { two, rows: nrows, scale } = splitSpec(opts.layout)
      const dense = nrows >= 3 && two            // 6분할부터는 글씨를 조금 줄인다
      const slotH = availOf(pg) / nrows - 3      // 칸 아래 여백 2mm + 점선
      return (
        <div style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
          {pg.conceptsFirst && <div style={{ marginBottom: '5mm' }}>{conceptsEl}</div>}
          <div className={dense ? 'text-[92%]' : ''}
            style={{
              flex: 1, minHeight: 0, display: 'grid', columnGap: `${G.colGap}mm`,
              gridTemplateColumns: two ? '1fr 1fr' : '1fr', gridTemplateRows: `repeat(${nrows}, 1fr)`, gridAutoFlow: 'column',
            }}>
            {pg.slots.map(i => (
              <div key={i} style={{ overflow: 'hidden', borderBottom: '1px dotted #e3e8ef', paddingBottom: '2mm' }}>
                {/* 4·6분할 칸은 단 폭(colW)과 같아 잰 높이를 그대로 쓴다 — 칸보다 긴 문항은 칸에 맞춰 줄인다 */}
                {two ? fitBox(problemAt(i), `p${i}`, G.colW, slotH)
                  : scale !== 1
                    // 초등 확대 — 문항을 단 폭으로 그린 뒤 통째로 키운다(글씨·그림이 같이 커진다)
                    ? <div style={{ width: `${CONTENT_W / scale}mm`, transform: `scale(${scale})`, transformOrigin: 'top left' }}>{problemAt(i)}</div>
                    : problemAt(i)}
              </div>
            ))}
          </div>
        </div>
      )
    }
    // OMR (§7-bis): 2단 표(전체 셀 테두리 0.5pt #cccccc), 행 13.6mm = 번호칸 14.1mm + 답칸,
    // 번호 13pt bold 테마색, 객관식 = ①~⑤ 세로 알약형 빈 버블(윤곽선만), 주관식 = 빈칸
    if (pg.kind === 'omr') {
      const omrCol = (rows: number[], xMm: number) => rows.length === 0 ? null : (
        <div style={{ position: 'absolute', left: `${xMm - G.mx}mm`, top: 0, width: `${G.omrColW}mm` }}>
          {rows.map((i, k) => (
            <div key={i} className="omr-row" style={{
              display: 'flex', height: `${G.omrRowH}mm`, boxSizing: 'border-box',
              border: '0.5pt solid #cccccc', borderTop: k === 0 ? '0.5pt solid #cccccc' : 'none',
            }}>
              <div style={{
                width: `${G.omrNoW}mm`, flex: 'none', borderRight: '0.5pt solid #cccccc',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: labels[i]?.sub ? '9pt' : '13pt', fontWeight: 800, color: theme.main,
              }}>
                {labels[i]?.short ?? i + 1}
              </div>
              <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '5.5mm' }}>
                {items[i].kind === '객관식' && [1, 2, 3, 4, 5].map(n => (
                  <span key={n} className="omr-bubble" style={{
                    width: '4.2mm', height: '8.6mm', boxSizing: 'border-box',
                    border: '0.5pt solid #b5b5b5', borderRadius: '2.1mm',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    fontSize: '6.5pt', lineHeight: 1, color: '#b5b5b5',
                  }}>{n}</span>
                ))}
              </div>
            </div>
          ))}
        </div>
      )
      return (
        <div style={{ position: 'relative', height: '100%' }}>
          {omrCol(pg.left, G.omrColXL)}
          {omrCol(pg.right, G.omrColXR)}
        </div>
      )
    }
    // 빠른정답
    return (
      <div style={{ position: 'relative', height: '100%' }}>
        <div style={{ position: 'absolute', left: 0, top: 0, width: `${G.solW}mm` }}>
          {pg.first && (
            <div style={{ height: `${G.qaLabelH}mm`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <div style={{
                padding: '1.6mm 5mm', borderTop: '0.5pt solid #bfbfbf', borderBottom: '0.5pt solid #bfbfbf',
                fontSize: '10pt', fontWeight: 800, color: '#231916',
              }}>빠른정답</div>
            </div>
          )}
          {qaSegment(pg.left, pg.first ? BODY1_H - G.qaLabelH : BODYN_H)}
        </div>
        <div style={{ position: 'absolute', left: `${G.colW + G.colGap}mm`, top: pg.first ? `${G.qaLabelH}mm` : 0, width: `${G.solW}mm` }}>
          {qaSegment(pg.right, pg.first ? BODY1_H - G.qaLabelH : BODYN_H)}
        </div>
      </div>
    )
  }

  const visibleIdx = (pagesAll ?? []).map((pg, gi) => ({ pg, gi })).filter(({ pg }) => show[pg.part])
  const lastVisible = visibleIdx.length ? visibleIdx[visibleIdx.length - 1].gi : -1
  const ready = pagesAll != null
  // 한글(HWPX) 내려받기 (2026-11-10) — 매쓰플랫 «한글 다운로드» 대응. 글 문항은 글로, 그림·수식은 문항 그림으로 (lib/worksheetHwpx.ts)
  async function downloadHwpx() {
    if (!ws || hwpx) return
    const withSolution = confirm('한글 파일에 «정답과 해설»도 넣을까요?\n(확인 = 넣기 · 취소 = 문제와 빠른 정답만)')
    setHwpx('한글 파일 만드는 중…')
    try {
      const { worksheetHwpx } = await import('../lib/worksheetHwpx')
      const bytes = await worksheetHwpx({
        title: ws.title, meta: `${ws.tags?.[0] || ws.grade} · ${mainCount(items)}문제${ws.author ? ` · ${ws.author}` : ''}    이름 ____________`,
        items, labels, bodyOf: (p, i) => zbBodyFor(p, items[i - 1]), withSolution,
        // 화면에 조판된 문항 칸을 그대로 찍는다(수식·그림이 인쇄본과 같다). 못 찾으면 문항 그림 함수로.
        shotOf: async p => {
          const el = document.querySelector<HTMLElement>(`.mf-page [data-hwpx-pid="${CSS.escape(p.id)}"]`)
          if (!el) return null
          const { captureNode } = await import('../lib/domShot')
          return (await captureNode(el, 2.5)).toDataURL('image/jpeg', 0.9).split(',')[1]
        },
        onProgress: (d, t) => setHwpx(`한글 파일 만드는 중… ${d}/${t}`),
      })
      const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/hwp+zip' }))
      const a = document.createElement('a'); a.href = url; a.download = `${ws.title.replace(/[\\/:*?"<>|]/g, '_')}.hwpx`; a.click()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
    } catch (e) {
      alert('한글 파일을 만들지 못했습니다.\n' + String(e).slice(0, 120))
    }
    setHwpx(null)
  }

  return (
    <div>
      {/* WorksheetView 전용 @page 오버라이드: 여백 0 → 크롬이 머리말·꼬리말(URL·날짜)을 안 찍음.
          다른 화면(보고지 등)의 @page 12mm는 index.css 기본값 그대로 유지된다. */}
      <style>{`@page { size: A4; margin: 0; }`}</style>

      {studentMode ? (
        <div className="no-print mb-3 flex flex-wrap items-center gap-3">
          <button onClick={() => nav('/student')} className="rounded-lg border border-line px-4 py-2 text-sm">← 돌아가기</button>
          <div className="grow" />
          <button onClick={() => printPart('문제지', '문제지')} disabled={!ready}
            className="rounded-lg bg-pine px-5 py-2.5 text-sm font-bold text-paper hover:bg-pine-dark disabled:opacity-40">
            📄 학습지 PDF 받기
          </button>
        </div>
      ) : (
      <div className="no-print mb-2 flex flex-wrap items-center gap-3">
        <button onClick={() => nav('/')} className="rounded-lg border border-line px-4 py-2 text-sm">← 목록</button>
        <button onClick={() => nav(`/make?edit=${ws.id}`)} className="rounded-lg border border-line px-4 py-2 text-sm hover:border-pine hover:text-pine">✏ 수정</button>
        <div className="grow" />
        {/* 매쓰플랫 분류 용어: 문제지 / 빠른정답 / 정답해설 / OMR */}
        <span className="text-sm font-bold text-ink2">따로 다운로드</span>
        <div className="flex items-center gap-1 rounded-lg border border-line p-1">
          <button onClick={() => printPart('문제지', '문제지')} disabled={!ready}
            className="rounded-md px-3 py-1.5 text-sm font-semibold text-ink2 hover:bg-pine-soft hover:text-pine-dark disabled:opacity-40">📄 문제지</button>
          <button onClick={() => printPart('빠른정답', '빠른정답')} disabled={!ready}
            className="rounded-md px-3 py-1.5 text-sm font-semibold text-ink2 hover:bg-pine-soft hover:text-pine-dark disabled:opacity-40">🔑 빠른정답</button>
          <button onClick={() => printPart('정답해설', '정답해설')} disabled={!ready}
            className="rounded-md px-3 py-1.5 text-sm font-semibold text-ink2 hover:bg-pine-soft hover:text-pine-dark disabled:opacity-40">📝 정답해설</button>
          <button onClick={() => printPart('OMR', 'OMR')} disabled={!ready}
            className="rounded-md px-3 py-1.5 text-sm font-semibold text-ink2 hover:bg-pine-soft hover:text-pine-dark disabled:opacity-40">🅾 OMR</button>
          <button onClick={() => printPart('문제+정답', '문제+정답')} disabled={!ready}
            className="rounded-md px-3 py-1.5 text-sm font-semibold text-ink2 hover:bg-pine-soft hover:text-pine-dark disabled:opacity-40">🧾 문제+정답</button>
          <button onClick={downloadHwpx} disabled={!items.length || !!hwpx} title="한컴 한글에서 열어 고칠 수 있는 .hwpx 파일"
            className="rounded-md px-3 py-1.5 text-sm font-semibold text-ink2 hover:bg-pine-soft hover:text-pine-dark disabled:opacity-40">{hwpx ?? '📘 한글'}</button>
        </div>
        <button onClick={printAll} disabled={!ready}
          className="rounded-lg bg-pine px-5 py-2.5 text-sm font-bold text-paper hover:bg-pine-dark disabled:opacity-40">🖨 전체 인쇄</button>
      </div>
      )}
      {!studentMode && (
      <p className="no-print mb-6 text-[11px] text-ink2">
        버튼을 누르면 <b>PDF 파일로 만들어져</b> 저장(따로 다운로드) 또는 바로 인쇄창이 열립니다.
        PDF라서 어떤 프린터·브라우저에서도 화면 그대로, 여백·배율 설정과 무관하게 출력됩니다.
      </p>
      )}

      {/* PDF 생성 중 오버레이 — 페이지 캡처 동안 화면 조작 방지 */}
      {making && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-ink/40">
          <div className="flex items-center gap-3 rounded-2xl bg-white px-8 py-6 text-sm font-bold shadow-xl">
            <span className="inline-block h-5 w-5 animate-spin rounded-full border-2 border-line border-t-pine" />
            PDF 만드는 중… ({job?.label}{job?.who ? ` · ${job.who.name}` : ''}{prog ? ` · ${prog}` : ''})
          </div>
        </div>
      )}

      {/* 끝까지 못 찾은 문항 — 빼고 인쇄한다는 것을 알린다 */}
      {poolsSettled && missingIds > 0 && items.length > 0 && (
        <div className="no-print mb-3 rounded-xl border border-amber/50 bg-amber-soft/40 px-4 py-2 text-xs text-ink">
          ⚠️ 이 학습지 문항 {ws.problemIds.length}개 중 <b>{missingIds}개</b>를 문제은행에서 찾지 못해 빼고 만들었습니다.
        </div>
      )}
      {poolsSettled && items.length === 0 && (
        <div className="no-print mx-auto max-w-md rounded-2xl border border-line bg-white p-10 text-center text-sm text-ink2">
          이 학습지의 문항을 문제은행에서 찾지 못했습니다. 새로고침한 뒤에도 같으면 학습지를 다시 만들어 주세요.
        </div>
      )}

      {/* 조판 중 스피너 (문제은행 → 이미지·폰트 로드 → 실측 → 페이지 분배) */}
      {!ready && !(poolsSettled && items.length === 0) && (
        <div className="no-print mx-auto flex max-w-md items-center justify-center gap-3 rounded-2xl border border-line bg-white p-10 text-sm text-ink2">
          <span className="inline-block h-5 w-5 animate-spin rounded-full border-2 border-line border-t-pine" />
          {poolsSettled
            ? '조판 중… (문항 이미지를 불러와 A4 페이지에 배치하고 있습니다)'
            : `문항 불러오는 중… (문제은행 ${Math.min(stage + 1, stages.length)}/${stages.length}단계)`}
        </div>
      )}

      {/* 숨김 측정 컨테이너 — 정확한 단 폭에서 블록 높이 실측
          flow-root: 블록 끝 그림의 아래 여백(my-2)이 상자 밖으로 새면 오답노트 행(flex)에서 2mm씩 넘쳤다(11-07) */}
      {imgDims && !measured && (
        <div ref={measRef} aria-hidden
          style={{ position: 'fixed', left: '-9999px', top: 0, visibility: 'hidden', pointerEvents: 'none' }}>
          {conceptsEl && <div data-mk="concepts" style={{ display: 'flow-root', width: `${CONTENT_W}mm` }}>{conceptsEl}</div>}
          {items.map((_, i) => (
            <div key={`p${i}`} data-mk={`p${i}`} style={{ display: 'flow-root', width: `${G.colW}mm` }}>
              {problemAt(i)}
            </div>
          ))}
          {/* 넓은 교재 크롭 문항 — 전폭 띠로 실을 때의 높이 */}
          {items.map((p, i) => (isWideCrop(dims, p.imageUrl) || isWideTextCand(p, items[i - 1])) && (
            <div key={`w${i}`} data-mk={`w${i}`} style={{ display: 'flow-root', width: `${CONTENT_W}mm` }}>
              {problemAt(i, true)}
            </div>
          ))}
          {items.map((p, i) => !p.imageUrl && isWideTextCand(p, items[i - 1]) && (
            <div key={`x${i}`} data-mk={`x${i}`} style={{ display: 'flow-root', width: `${CONTENT_W}mm` }}>
              {problemAt(i, true, 3)}
            </div>
          ))}
          {items.map((_, i) => (
            <div key={`a${i}`} data-mk={`a${i}`} style={{ display: 'flow-root', width: `${G.colW}mm` }}>
              {probAnsAt(i)}
            </div>
          ))}
          {items.map((p, i) => (
            <div key={`s${i}`} data-mk={`s${i}`} style={{ display: 'flow-root', width: `${G.colW}mm` }}>
              <SolutionBlock p={p} idx={i} label={labels[i]} themeMain={theme.main} dims={dims} withBody={opts.solutionWithBody} />
            </div>
          ))}
          {qaRows.map((_, r) => (
            <div key={`q${r}`} data-mk={`q${r}`} style={{ display: 'flow-root', width: `${G.solW}mm` }}>{qaRowAt(r, false)}</div>
          ))}
        </div>
      )}

      {/* ══ A4 실물 페이지 (문제지 → 빠른정답 → 해설지, 페이지 번호 부 전체 연속) ══ */}
      {/* 표지 쪽(옵션) — 문제지를 뽑을 때 맨 앞에 한 장. 쪽 번호는 매기지 않는다 */}
      {ready && opts.cover && show.s && (
        <div className="mf-page" data-cover>
          <div style={{ position: 'absolute', left: 0, top: 0, width: '100%', height: '92mm', background: theme.main }} />
          <div style={{ position: 'absolute', left: 0, top: '92mm', width: '100%', height: '3mm', background: theme.soft }} />
          <div style={{ position: 'absolute', left: '22mm', right: '22mm', top: '30mm', color: '#ffffff' }}>
            <div style={{ fontSize: '13pt', fontWeight: 700, opacity: 0.9 }}>{ws.tags?.[0] || ws.grade}{ws.tags?.[0] ? ` · ${ws.grade}` : ''}</div>
            <div className="line-clamp-3" style={{ marginTop: '5mm', fontSize: '30pt', fontWeight: 800, lineHeight: 1.25, letterSpacing: '-0.01em' }}>{ws.title}</div>
          </div>
          <div style={{ position: 'absolute', left: '22mm', right: '22mm', top: '112mm', color: '#1c1b18' }}>
            {subtitle && <div style={{ fontSize: '14pt', color: '#5c5c5c', lineHeight: 1.5 }}>{subtitle}</div>}
            <div style={{ marginTop: '10mm', display: 'grid', gridTemplateColumns: '24mm 1fr', rowGap: '5mm', fontSize: '12pt' }}>
              <span style={{ color: '#8a8a84' }}>문항 수</span><b>{items.length}문제</b>
              <span style={{ color: '#8a8a84' }}>날짜</span><b>{dateText ?? new Date(ws.createdAt).toLocaleDateString('ko-KR')}</b>
              <span style={{ color: '#8a8a84' }}>출제</span><b>{ws.author}</b>
            </div>
          </div>
          <div style={{ position: 'absolute', left: '22mm', right: '22mm', bottom: '52mm', display: 'grid', gridTemplateColumns: '1fr 1fr', columnGap: '10mm', fontSize: '12pt' }}>
            <div style={{ borderBottom: '1pt solid #1c1b18', paddingBottom: '3mm' }}><span style={{ color: '#8a8a84', marginRight: '4mm' }}>이름</span><b>{studentName ?? ''}</b></div>
            <div style={{ borderBottom: '1pt solid #1c1b18', paddingBottom: '3mm' }}><span style={{ color: '#8a8a84' }}>점수</span></div>
          </div>
          <div style={{ position: 'absolute', left: '22mm', right: '22mm', bottom: '22mm', display: 'flex', justifyContent: 'center' }}>
            {academyProfile.logo && !academyProfile.logoOff
              ? <img src={academyProfile.logo} alt="" style={{ maxWidth: '70mm', maxHeight: '15mm', objectFit: 'contain' }} />
              : <div style={{ fontSize: '14pt', fontWeight: 800, color: '#333333' }}>{academyProfile.academyName ?? ws.author}</div>}
          </div>
        </div>
      )}

      {ready && pagesAll!.map((pg, gi) => show[pg.part] && (
        <div key={gi} className={`mf-page ${gi === lastVisible ? 'mf-last' : ''}`}>
          {pg.first ? header1 : headerN}
          <div style={{
            position: 'absolute', left: `${G.mx}mm`, right: `${G.mx}mm`,
            top: `${pg.first ? G.body1Top : G.bodyNTop}mm`, height: `${pg.first ? BODY1_H : BODYN_H}mm`,
            overflow: 'hidden',
          }}>
            {renderBody(pg)}
          </div>
          {/* 푸터 구분선(전폭 1pt #f4f4f4) + 페이지 번호(하단 중앙 10pt, 2자리 0패딩, 전체 연속) */}
          <div style={{ position: 'absolute', left: 0, right: 0, top: `${G.bodyBottom}mm`, borderTop: '1pt solid #f4f4f4' }} />
          <div style={{ position: 'absolute', left: 0, right: 0, top: '286.5mm', textAlign: 'center', fontSize: '10pt', lineHeight: 1, color: '#000000' }}>
            {String(gi + 1).padStart(2, '0')}
          </div>
        </div>
      ))}

      {video && <VideoModal src={video.src} subtitle={video.subtitle} title={video.title} onClose={() => setVideo(null)} />}
    </div>
  )
}

/* ── 1p 헤더 (매쓰플랫 §5-2): 앞머리(태그 또는 학년)+제목 16pt 인라인 / 부제 13pt / 메타 11pt+이름 / 우상단 학원명
   실측(2026-08-06 원본 PDF): 앞머리는 **태그**("학습지 오답"), 메타줄은 `26문제 | 출제자  이름 ___`(날짜 없음) ── */
function PageHeader1({ theme, grade, title, subtitle, dateText, count, author, studentName, qrText, logo }: {
  theme: string; grade: string; title: string; subtitle: string
  dateText: string | null; count: number; author: string; studentName?: string | null
  qrText?: string | null; logo?: string | null
}) {
  return (
    <>
      <div style={{ position: 'absolute', left: `${G.mx}mm`, right: `${G.mx}mm`, top: 0, height: '60mm', overflow: 'hidden' }}>
        {/* 우상단 — 학원 로고 그림(46.6×8.8mm 안에 맞춤), 없으면 학원명 글자 */}
        {logo
          ? <img src={logo} alt="" style={{ position: 'absolute', right: 0, top: '13mm', maxWidth: '46.6mm', maxHeight: '10mm', objectFit: 'contain' }} />
          : <div style={{ position: 'absolute', right: 0, top: '13mm', fontSize: '11pt', fontWeight: 800, color: '#333333' }}>{author}</div>}
        {/* QR(14.8mm) + 안내 말풍선 — 찍으면 학생은 답 입력, 선생님은 채점 화면 */}
        {qrText && <HeaderQr text={qrText} theme={theme} />}
        <h1 className="line-clamp-2" style={{
          position: 'absolute', left: 0, right: '50mm', top: '11.6mm',
          fontSize: '16pt', fontWeight: 800, lineHeight: '22.4pt', color: '#000000', letterSpacing: '-0.01em',
        }}>
          <span style={{ color: theme }}>{grade} </span>{title}
        </h1>
        {subtitle && (
          <div style={{ position: 'absolute', left: 0, right: '40mm', top: '30mm', fontSize: '13pt', color: '#5c5c5c', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {subtitle}
          </div>
        )}
        <div style={{ position: 'absolute', left: 0, top: '45.2mm', fontSize: '11pt', color: '#333333' }}>
          {dateText && <>{dateText} | </>}{count}문제{author && <> | <span style={{ color: '#707070' }}>{author}</span></>}
          <span style={{ marginLeft: '6mm', color: '#000000' }}>
            이름 {studentName ? <b>{studentName}</b> : '________________'}
          </span>
        </div>
      </div>
      {/* 헤더 구분선 y=60mm, 전폭 1pt #f4f4f4 */}
      <div style={{ position: 'absolute', left: 0, right: 0, top: '60mm', borderTop: '1pt solid #f4f4f4' }} />
    </>
  )
}

/* 머리말 QR — 오른쪽 끝 14.8mm 정사각 + 왼쪽 말풍선(25.4×12.7mm, 꼬리는 오른쪽) */
function HeaderQr({ text, theme }: { text: string; theme: string }) {
  const m = qrMatrix(text)
  if (!m) return null
  const { d, n } = qrPath(m, 1)
  return (
    <>
      <div style={{
        position: 'absolute', right: '18.6mm', top: '39.6mm', width: '25.4mm', height: '12.6mm', borderRadius: '2mm',
        background: `${theme}1f`, display: 'flex', alignItems: 'center', justifyContent: 'center', textAlign: 'center',
        fontSize: '7pt', lineHeight: 1.35, fontWeight: 600, color: '#333333',
      }}>
        QR을 찍으면<br />답을 바로 입력해요
        <span style={{
          position: 'absolute', right: '-1.6mm', top: '4.7mm', width: 0, height: 0,
          borderTop: '1.6mm solid transparent', borderBottom: '1.6mm solid transparent', borderLeft: `1.8mm solid ${theme}1f`,
        }} />
      </div>
      <svg viewBox={`0 0 ${n} ${n}`} shapeRendering="crispEdges"
        style={{ position: 'absolute', right: 0, top: '38.5mm', width: '14.8mm', height: '14.8mm', background: '#ffffff' }}>
        <path d={d} fill="#000000" />
      </svg>
    </>
  )
}

/** QR 에 담는 주소 — 이 앱의 #/qr/<학습지 id>[?s=<학생 id>] */
export function qrLinkOf(wsId: string, studentId?: string | null): string {
  const base = typeof window === 'undefined' ? '' : `${window.location.origin}${window.location.pathname}`
  return `${base}#/qr/${wsId}${studentId ? `?s=${encodeURIComponent(studentId)}` : ''}`
}

/* ── 연속 페이지 축약 헤더 (§5-3): 구분선 y=17.6mm, 좌 학습지명 11pt, 우 부제 10pt #5c5c5c ── */
function PageHeaderN({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <>
      <div style={{ position: 'absolute', left: '7mm', top: '10.4mm', maxWidth: '110mm', fontSize: '11pt', lineHeight: 1, fontWeight: 600, color: '#000000', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
        {title}
      </div>
      <div style={{ position: 'absolute', right: '7mm', top: '10.8mm', maxWidth: '80mm', fontSize: '10pt', lineHeight: 1, color: '#5c5c5c', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
        {subtitle}
      </div>
      <div style={{ position: 'absolute', left: 0, right: 0, top: '17.6mm', borderTop: '1pt solid #f4f4f4' }} />
    </>
  )
}

/* ── 지면 머리글 (MakeWizard STEP3 축소 미리보기용 flow 버전 — 1p 헤더와 같은 구성) ── */
export function SheetHeader({ ws, subtitle, dateText, count, theme }: {
  ws: { grade: string; title: string; author: string; tags?: string[] }
  subtitle: string; dateText: string | null; count: number; theme: string
}) {
  const lead = ws.tags?.[0] || ws.grade   // 매쓰플랫 실측: 앞머리는 태그, 없으면 학년
  return (
    <div style={{ position: 'relative' }}>
      <div style={{ position: 'absolute', right: 0, top: 0, fontSize: '11pt', fontWeight: 800, color: '#333333' }}>{ws.author}</div>
      <h1 className="line-clamp-2" style={{ paddingRight: '42mm', fontSize: '16pt', fontWeight: 800, lineHeight: '22.4pt', color: '#000000' }}>
        <span style={{ color: theme }}>{lead} </span>{ws.title}
      </h1>
      {subtitle && <div style={{ marginTop: '2.5mm', fontSize: '13pt', color: '#5c5c5c' }}>{subtitle}</div>}
      <div style={{ marginTop: '6mm', fontSize: '11pt', color: '#333333' }}>
        {dateText && <>{dateText} | </>}{count}문제{ws.author && <> | <span style={{ color: '#707070' }}>{ws.author}</span></>}
        <span style={{ marginLeft: '6mm', color: '#000000' }}>이름 ________________</span>
      </div>
      <div style={{ marginTop: '4mm', borderTop: '1pt solid #f4f4f4' }} />
    </div>
  )
}

/* ── 「문제+정답」 한 장짜리용 인라인 정답 (문항 바로 아래 한 줄) ──
   정답이 이미지(서술형·표)면 작게 얹고, 텍스트면 굵게. 없으면 「해설 참조」. */
function InlineAnswer({ p, themeMain, dims }: { p: Problem; themeMain: string; dims?: Dims }) {
  const a = (p.answer ?? '').trim()
  const none = !a || ['.', '-'].includes(a)
  return (
    <div style={{
      marginTop: '1.8mm', marginLeft: `${G.indent}mm`, paddingTop: '1.2mm',
      borderTop: `1pt solid ${themeMain}22`, display: 'flex', alignItems: 'flex-start', gap: '2mm',
    }}>
      <span style={{ fontSize: '7.5pt', fontWeight: 800, color: themeMain, whiteSpace: 'nowrap', paddingTop: '0.4mm' }}>정답</span>
      {none
        ? <span style={{ fontSize: '9pt', color: '#9a9a9a' }}>해설 참조</span>
        : isImageUrl(a)
          ? <img src={a} alt="" style={scaledImgStyle(dims, a, G.probImgW * 0.55)}
              /* 못 불러온 정답 이미지는 빈칸으로 남는다 — 안내로 바꾼다 */
              onError={e => {
                const el = e.currentTarget
                el.style.display = 'none'
                const tip = document.createElement('span')
                tip.textContent = '해설 참조'
                tip.style.cssText = 'font-size:9pt;color:#9a9a9a'
                el.parentElement?.appendChild(tip)
              }} />
          : <span style={{ fontSize: '10pt', fontWeight: 700, lineHeight: 1.5 }}>
              {p.kind === '객관식' && /^[1-5](\s*,\s*[1-5])*$/.test(a)
                ? a.split(',').map(x => '①②③④⑤'[Number(x.trim()) - 1] ?? x.trim()).join(', ')
                : <MathText text={a} />}
            </span>}
    </div>
  )
}

/* ── 문항 블록 (§5-5): 번호 20pt bold 테마색 2자리 0패딩 + 본문 hanging indent 11.6mm,
      문제 이미지 폭 73.2mm(930px 원본 기준, 작으면 비례) ── */
export function ProblemBlock({ p, prev, idx, label, caption, themeMain, onVideo, dims, wide, cols = 2 }: {
  label?: NoLabel         // ✍️ 서술형 묶음 번호 — 없으면 idx+1
  prev?: Problem          // 📒 바로 앞 문항 — 족보 문항이 같은 지문이면 지문을 다시 싣지 않는다(zbBodyFor)
  p: Problem; idx: number; caption: string; themeMain: string
  onVideo?: (p: Problem, idx: number) => void; dims?: Dims
  /** 전폭 띠(넓은 교재 크롭) — 그림을 한 단 폭에 가두지 않는다 */
  wide?: boolean
  cols?: number   // 전폭 글 문항의 단 수(2·3)
}) {
  return (
    <div style={{ position: 'relative', paddingLeft: `${G.indent}mm` }}>
      <NoMark idx={idx} label={label} themeMain={themeMain} />
      {(caption || (onVideo && p.videoUrl)) && (
        <div style={{ fontSize: '7pt', lineHeight: 1.3, color: '#949494', marginBottom: '1mm' }}>
          {caption}
          {onVideo && p.videoUrl && (
            <button onClick={() => onVideo(p, idx)}
              className="no-print ml-1.5 rounded-full border border-pine px-1.5 py-0 text-[10px] font-bold text-pine hover:bg-pine-soft">▶</button>
          )}
        </div>
      )}
      {/* data-hwpx-pid — 한글(HWPX) 내려받기가 이 칸을 그대로 찍어 문항 그림으로 넣는다 */}
      <div data-hwpx-pid={p.id}>
      {p.imageUrl
        ? <img src={p.imageUrl} alt="" style={scaledImgStyle(dims, p.imageUrl, G.probImgW, wide ? WIDE_IMG_W : G.probImgW)} />
        : <>
            {/* wide(전폭 띠) 글 문항은 본문을 2단으로 흘린다 — 한 단 폭(글씨 크기)을 그대로 두고 높이를 절반으로 */}
            <div className={wide ? 'zb-wide' : undefined} style={wide ? { columnCount: cols, columnGap: `${G.colGap}mm`, columnFill: 'balance' } : undefined}>
            <div style={{ fontSize: '10.5pt', lineHeight: 1.7 }}><MathText text={zbBodyFor(p, prev)} /></div>
            {p.choices && !bareChoices(p.choices) && (
              <div style={{ marginTop: '1.5mm', display: 'grid', gap: '0.5mm', fontSize: '10pt', lineHeight: 1.6, breakInside: 'avoid' }}>
                {p.choices.map((c, ci) => (
                  <span key={ci}>{'①②③④⑤'[ci]} <MathText text={c} /></span>
                ))}
              </div>
            )}
            </div>
            {/* 매쓰플랫 원본에는 주관식 아래 점선(답 쓰는 줄)이 없다 — 실측 2026-08-06 */}
          </>}
      </div>
    </div>
  )
}

/* ── 해설 블록 (§7): 번호 20pt + '정답' 9pt #231916 + 답(자연 크기, items-start로 침범 방지)
      → 괘선 0.5pt #414141 → '해설' 9pt #777 → 본문(폭 64.4mm) ── */
function SolutionBlock({ p, idx, label, themeMain, dims, withBody }: {
  p: Problem; idx: number; label?: NoLabel; themeMain: string; dims?: Dims; withBody?: boolean
}) {
  return (
    <div style={{ position: 'relative', paddingLeft: `${G.indent}mm` }}>
      <NoMark idx={idx} label={label} themeMain={themeMain} solution />
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: '2.6mm', minHeight: '7mm', paddingBottom: '1mm' }}>
        <span style={{ fontSize: '9pt', fontWeight: 800, color: '#231916', paddingTop: '1mm', flex: 'none' }}>정답</span>
        <div style={{ fontSize: '10pt', fontWeight: 700, minWidth: 0 }}>
          <AnswerContent text={p.answer} dims={dims} capMm={G.colW - G.indent - 10} />
        </div>
      </div>
      <div style={{ borderTop: '0.5pt solid #414141' }} />
      {withBody && (
        <div style={{ marginTop: '2.5mm', background: '#f7f7f7', borderRadius: '1mm', padding: '2mm' }}>
          {p.imageUrl
            ? <img src={p.imageUrl} alt="" style={scaledImgStyle(dims, p.imageUrl, G.solImgW)} />
            : <>
                <div style={{ fontSize: '9.5pt', lineHeight: 1.6 }}><MathText text={p.body} /></div>
                {p.choices && (
                  <div style={{ marginTop: '1mm', display: 'flex', flexWrap: 'wrap', columnGap: '4mm', fontSize: '9pt', color: '#5c5c5c' }}>
                    {p.choices.map((c, ci) => <span key={ci}>{'①②③④⑤'[ci]} <MathText text={c} /></span>)}
                  </div>
                )}
              </>}
        </div>
      )}
      <div style={{ fontSize: '9pt', fontWeight: 800, color: '#777777', marginTop: '4mm' }}>해설</div>
      <div style={{ marginTop: '1.5mm' }}>
        {!p.solution
          ? <div style={{ fontSize: '9.5pt', color: '#9a9a9a' }}>해설이 없는 문항입니다.</div>
          : isImageUrl(p.solution)
            ? <img src={p.solution} alt="" style={scaledImgStyle(dims, p.solution, G.solImgW)} />
            : <div style={{ fontSize: '9.5pt', lineHeight: 1.7 }}><MathText text={p.solution} /></div>}
      </div>
    </div>
  )
}

/* ✍️ 문항 번호 — 보통·본문제는 20pt 두 자리, 하위문제는 13pt «(1)» (해설지는 «3(1)») */
function NoMark({ idx, label, themeMain, solution }: { idx: number; label?: NoLabel; themeMain: string; solution?: boolean }) {
  const sub = !!label?.sub
  const text = !label ? String(idx + 1).padStart(2, '0') : sub && solution ? label.short : label.big
  return (
    <span style={{ position: 'absolute', left: 0, top: sub ? '0.6mm' : 0, fontSize: sub ? '13pt' : '20pt', lineHeight: 1, fontWeight: 800, color: themeMain, letterSpacing: '-0.02em' }}>
      {text}
    </span>
  )
}
