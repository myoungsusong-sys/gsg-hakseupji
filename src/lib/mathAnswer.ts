// 수식 답안 정규화·대조 엔진
// ─────────────────────────────────────────────────────────────────────────────
// 문제: 교재 정답은 LaTeX·조합문자(㎠ ㎝)·수학기호(√ π ± ≤ ∠)로 저장돼 있는데,
// 학생은 키보드로 그런 문자를 칠 수 없다. (등록 교재 주관식 80만 문항 중 13.7%가
// "학생이 물리적으로 입력할 수 없는" 정답 — 중등은 18.6%)
// 해결: ① 정답·학생답을 같은 표준형(canonical)으로 접고
//       ② 학생이 쓸 법한 대체표기(루트2, pi, cm2, <=, +-)를 표준형으로 흡수하고
//       ③ 그래도 다르면 "값"으로 비교한다(4/8 = 1/2 = 0.5, 2√2 = √8).
// 입력 UI 쪽 보조는 components/student/MathKeypad.tsx 참고.

// ── 1. 조합문자 단위 → ASCII ────────────────────────────────────────────────
const SQUARE_UNITS: [RegExp, string][] = [
  [/[㎠]/g, 'cm^2'], [/[㎤]/g, 'cm^3'], [/[㎝]/g, 'cm'], [/[㎜]/g, 'mm'],
  [/[㎡]/g, 'm^2'], [/[㎥]/g, 'm^3'], [/[㎢]/g, 'km^2'], [/[㎞]/g, 'km'],
  [/[㎏]/g, 'kg'], [/[㎎]/g, 'mg'], [/[㎍]/g, 'ug'], [/[㎖]/g, 'ml'],
  [/[㎗]/g, 'dl'], [/[ℓℒ]/g, 'l'], [/[㏄]/g, 'cc'], [/[㎉]/g, 'kcal'],
  [/[㎈]/g, 'cal'], [/[㎧]/g, 'm/s'], [/[㎨]/g, 'm/s^2'], [/[㎩]/g, 'pa'],
  [/[㎛]/g, 'um'], [/[㎳]/g, 'ms'], [/[㎐]/g, 'hz'], [/[㎑]/g, 'khz'], [/[㎒]/g, 'mhz'],
]

// ── 2. 위첨자·아래첨자 문자 → ^n ────────────────────────────────────────────
const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹'
const SUB = '₀₁₂₃₄₅₆₇₈₉'

// ── 3. LaTeX 명령 → 기호 ────────────────────────────────────────────────────
// ⚠️ 명령 끝은 \b 가 아니라 (?![a-zA-Z]) 로 판정해야 한다.
// "x\leq10" 은 q 와 1 이 둘 다 단어문자라 \b 가 성립하지 않아 \leq 가 안 잡힌다.
const E = '(?![a-zA-Z])'
const cmd = (body: string) => new RegExp('\\\\(?:' + body + ')' + E, 'g')
const LATEX_SYM: [RegExp, string][] = [
  [cmd('times'), '*'], [cmd('div'), '/'], [cmd('cdot'), '*'],
  [cmd('pm'), '±'], [cmd('mp'), '∓'],
  [cmd('leq?'), '≤'], [cmd('geq?'), '≥'], [cmd('neq?'), '≠'],
  [cmd('fallingdotseq|doteq'), '='],
  [cmd('pi'), 'π'], [cmd('theta'), 'θ'], [cmd('alpha'), 'α'], [cmd('beta'), 'β'],
  [cmd('angle'), '∠'], [cmd('triangle'), '△'], [cmd('square'), '□'],
  [cmd('bigcirc|circledcirc'), '○'],
  [cmd('cdots|dots|ldots|vdots'), '…'],
  [cmd('rightarrow|to|longrightarrow'), '→'],
  [cmd('infty'), '∞'], [cmd('perp'), '⊥'], [cmd('parallel'), '∥'],
  [cmd('equiv'), '≡'], [cmd('sim'), '∽'], [cmd('propto'), '∝'],
]

// 값을 바꾸지 않는 장식 명령 — 안쪽만 남긴다 (\overline{AB} → AB)
const DECOR = /\\(?:overline|underline|overrightarrow|overleftarrow|vec|widehat|hat|bar|boxed|mathrm|mathbf|mathit|text|textbf|mbox|rm|bf|it|operatorname)\s*\{([^{}]*)\}/g
// 순환소수 \dot{3} → 3 (0.\dot{3} → 0.3 으로 관대하게 대조)
const DOT = /\\(?:dot|ddot)\s*\{([^{}]*)\}/g

// ── 4. 학생이 칠 법한 대체표기 → 기호 ───────────────────────────────────────
const TYPED_ALIAS: [RegExp, string][] = [
  [/루\s*트|sqrt|√/gi, '√'],
  [/파\s*이(?![가-힣])|(?<![a-z])pi(?![a-z])/gi, 'π'],
  [/<=|=</g, '≤'], [/>=|=>/g, '≥'],
  [/!=|=\/=|<>|≒/g, '≠'],
  [/\+\/-|\+-|-\+/g, '±'],
  [/÷/g, '/'],
  [/\.\.\.|···|⋯/g, '…'],
  [/각\s*도?(?=[A-Z])/g, '∠'],   // "각ABC" → ∠ABC
  // "각 abc" → ∠abc — 소문자 꼭짓점도 받는다(폰 입력은 대개 소문자. 2026-10-06 명수쌤)
  // ⚠️ 한글 바로 뒤의 '각'은 빼야 한다 — 서술형 "각각 d/v" 가 "각∠d/v" 로 바뀌었다(정답 8,328개 전수 대조).
  [/(?<![가-힣])각\s*도?(?=[a-z])/g, '∠'],
  [/삼각형\s*(?=[A-Za-z])/g, '△'], // "삼각형ABC" → △ABC
  [/사각형\s*(?=[A-Za-z])/g, '□'], // "사각형ABCD" → □ABCD
  [/무한대/g, '∞'],
]

// ── 4-bis. 도형 용어 오타 교정 (선분AB ← 선문AB) ────────────────────────────
// 🔴 **일반 한글 오타 보정은 절대 하지 않는다.** 2026-08-06 실측:
//    교재 주관식 정답 61,443종 가운데 **자모 하나 차이인 서로 다른 정답이 4,383쌍** 있었다.
//    ('10만 배'↔'10만 개' · '12마리'↔'12마디' · '(가) 그래프'↔'(나) 그래프' ·
//     '작습니다에 ○표'↔'적습니다에 ○표') 느슨하게 풀면 오답이 통째로 정답이 된다.
// 그래서 **① 닫힌 용어 사전에 있고 ② 바로 뒤에 라틴 라벨(AB·O·ABC)이 붙은 꼴**로만 고친다.
// 그런 자리의 한글은 도형 이름이지 답 자체가 아니라서(답은 라벨 쪽) 안전하다.
const GEOM_TERMS = [
  '선분', '직선', '반직선', '각', '호', '현', '원', '중점', '중심',
  '지름', '반지름', '꼭짓점', '대각선', '수선', '접선', '삼각형', '사각형',
  // ⚠️ 아래는 "고칠 대상"이 아니라 **고쳐지지 않게 지키는 낱말**이다.
  //    사전에 없으면 밑면→밑변, 곡선→직선처럼 다른 용어로 교정돼 오답이 정답이 된다.
  '변', '면', '밑변', '빗변', '밑면', '옆면', '윗면', '빗면',
  '곡선', '중선', '접점', '교점', '교선', '정점',
]
const J_CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ'
const J_JUNG = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ'
const J_JONG = ' ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ'
/** 한글 낱말을 음절별 [초성, 중성, 종성] 로 분해 (한글이 아니면 null) */
function toJamo(w: string): string[][] | null {
  const out: string[][] = []
  for (const ch of w) {
    const c = ch.codePointAt(0)! - 0xac00
    if (c < 0 || c > 11171) return null
    out.push([J_CHO[Math.floor(c / 588)], J_JUNG[Math.floor((c % 588) / 28)], J_JONG[c % 28]])
  }
  return out
}
/** 음절 수가 같고 **자모 딱 하나만 바뀐**(빠지거나 더해진 건 제외) 사이인가 */
function oneJamoApart(a: string, b: string): boolean {
  const x = toJamo(a), y = toJamo(b)
  if (!x || !y || x.length !== y.length) return false
  let diff = 0
  for (let i = 0; i < x.length; i++) {
    for (let k = 0; k < 3; k++) {
      if (x[i][k] === y[i][k]) continue
      // 종성이 있고/없고의 차이는 제외 — '삼각형'과 '사각형'이 한 끗 차이가 돼 버린다
      if (x[i][k] === ' ' || y[i][k] === ' ') return false
      if (++diff > 1) return false
    }
  }
  return diff === 1
}
/** 라틴 라벨 앞의 한글이 도형 용어 오타면 바로잡는다. 후보가 둘 이상이면 손대지 않는다. */
function fixGeomTypo(t: string): string {
  if (!/[가-힣]/.test(t)) return t
  return t.replace(/([가-힣]{1,4})(?=[A-Za-z])/g, (m, w: string) => {
    if (GEOM_TERMS.includes(w)) return m                      // 제대로 쓴 건 그대로
    const hit = GEOM_TERMS.filter(term => oneJamoApart(term, w))
    return hit.length === 1 ? hit[0] : m                      // 애매하면 고치지 않는다
  })
}

// ── 5. 단위 (값 비교 시 분리) ───────────────────────────────────────────────
// 길이·넓이·부피·무게 등 "학생이 생략해도 정답으로 볼" 단위. 시간(시간/분/초)처럼
// 서로 혼동하면 안 되는 단위도 목록에 넣되, 서로 다른 단위끼리는 오답 처리한다.
const UNITS = [
  'cm\\^3', 'cm\\^2', 'm\\^3', 'm\\^2', 'km\\^2', 'mm\\^2', 'mm\\^3',
  'cm3', 'cm2', 'm3', 'm2', 'km2', 'mm2', 'mm3',
  'cm', 'mm', 'km', 'kg', 'mg', 'ug', 'ml', 'dl', 'kcal', 'cal', 'cc',
  'khz', 'mhz', 'hz', 'pa', 'm/s', 'kmh', 'm', 'g', 'l', 't',
  '％', '%', '원', '개', '명', '권', '자루', '쪽', '번', '살', '장', '병', '마리',
  '대', '켤레', '벌', '송이', '줄', '모둠', '인분', '회', '배', '판', '판', '통',
  '그루', '상자', '봉지', '컵', '조각', '도막', '바퀴', '점', '문제', '가지',
  '시간', '분', '초', '일', '주', '주일', '달', '개월', '년', '도', '옴',
].join('|')
const UNIT_RE = new RegExp('(?:' + UNITS + ')$')

// 괄호로 감싼 단위 — 문제은행 정답이 "110[°]"·"6[cm]"·"6(cm)"처럼 단위를 괄호로 감싸 저장돼 있어
// 학생이 "110°"·"110도"·"6cm"로 쓰면 오답이 됐다(2026-10-05 챌린지 실사례). 괄호를 벗겨 같은 표준형으로 접는다.
// ⚠️ 영문자 없는 수식(숫자·π·√·)로 끝나는) 바로 뒤의 (단위)·[단위]만 벗긴다.
//    f(t)·g(m) 같은 함수 표기, CO₂(g)·H₂O(l) 같은 화학 상태 표시는 그대로 둔다
//    (벗기면 "CO2"만 써도 "CO₂(g)" 정답이 됐다 — 정답 8,328개 전수 대조).
// ⚠️ 소문자로 접기 «전»에 대소문자 무시로 잡고, 대문자 한 글자(L 빼고)는 이름표로 보고 남긴다 —
//    "129(G), 130(E)" 의 (G) 가 그램으로 벗겨졌다(2026-11-16 정답 31,428개 전수 대조). 3(L)·6[CM] 은 그대로 벗긴다.
const BRACKET_UNIT = new RegExp(
  '(?<=(?:^|[,=:])[^,=:a-z]*[\\d.π√)])(?:\\((°|' + UNITS + ')\\)|\\[(°|' + UNITS + ')\\])(?=,|$)', 'gi',
)

/** 조합문자·LaTeX·대체표기를 하나의 표준형으로 접는다. */
export function normMath(input: string): string {
  let t = (input ?? '').toString()
  if (!t.trim()) return ''

  // 전각 → 반각, KaTeX 구분자 제거
  t = t.replace(/[！-～]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
  // 도 기호 닮은꼴 → ° (맥 option+k 의 ˚ · 서수 º · 반각 ﾟ)
  t = t.replace(/[˚ºﾟ]/g, '°')
  t = t.replace(/\$/g, '')
  // 책·작품 이름 괄호와 둥근따옴표는 답의 일부가 아니다 — 『삼국사기』·「시천주」·‘독립 협회’ 를 쳐도 맞게.
  // (2026-09-28: 한국사·사회 단답이 괄호 때문에 오답 처리될 뻔했다. ASCII ' " 는 수학 기호(f'(x))라 건드리지 않는다)
  t = t.replace(/[『』「」《》〈〉‘’“”]/g, '')
  // 원문자 ①②③… → 1,2,3 — 교재 정답은 '4', 학생앱 객관식 버튼은 '④'로 들어온다.
  // (이 변환이 빠지면 객관식 전 문항이 오답 처리된다)
  t = t.replace(/[①-⑳]/g, ch => String(ch.charCodeAt(0) - 0x245f))
  // 표(배열) 답안 껍데기 제거
  t = t.replace(/\\begin\{[a-z*]+\}(?:\{[^{}]*\})?|\\end\{[a-z*]+\}|\\hline/g, ' ')
  // LaTeX 간격 명령
  t = t.replace(/\\(?:quad|qquad|space|hspace\{[^{}]*\}|[;,!:> ])|~/g, ' ')

  // 장식 명령은 여러 겹일 수 있어 반복 적용 (\overline{\mathrm{AB}})
  for (let i = 0; i < 4 && DECOR.test(t); i++) t = t.replace(DECOR, '$1')
  t = t.replace(DOT, '$1')

  // 근호 \sqrt[n]{a} · \sqrt{a} · \sqrt a
  //
  // ⚠️ 분수보다 **먼저** 풀어야 한다. 아래 분수 정규식의 {…} 는 [^{}]* 라서 중괄호가
  // 겹치면 못 잡는다. \frac{\sqrt{10}}{3} 의 분자에 \sqrt{10} 의 중괄호가 들어 있어
  // 분수로 인식되지 않았고, 그래서 학생이 √10/3 이라고 제대로 써도 전부 오답이 됐다.
  // (2026-07-28 발견 — 라이트쎈 3(상) 분모의 유리화 51문항이 통째로 걸려 있었다)
  // 근호를 먼저 √(…) 로 바꾸면 분자에 중괄호가 없어져 분수 변환이 정상 동작한다.
  t = t.replace(/\\sqrt\s*\[([^\]]*)\]\s*\{([^{}]*)\}/g, '(($2)^(1/($1)))')
  t = t.replace(/\\sqrt\s*\{([^{}]*)\}/g, '√($1)')
  t = t.replace(/\\sqrt\s*/g, '√')

  // 분수 — 대분수(앞이 숫자)면 덧셈으로, 아니면 나눗셈으로 괄호 씌워 보존
  // (반복: 중첩 분수는 안쪽이 괄호꼴로 바뀐 뒤 바깥이 잡힌다)
  for (let i = 0; i < 6; i++) {
    const next = t.replace(
      /(\d*)\s*\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g,
      (_m, whole: string, a: string, b: string) =>
        whole ? `(${whole}+(${a})/(${b}))` : `((${a})/(${b}))`,
    )
    if (next === t) break
    t = next
  }

  for (const [re, s] of LATEX_SYM) t = t.replace(re, s)
  t = t.replace(/\\circ(?![a-zA-Z])/g, '°')
  // 30^{\circ} → 30° (지수가 아니라 도 기호)
  t = t.replace(/\^\s*\{?\s*°\s*\}?/g, '°')
  // 남은 LaTeX 명령의 백슬래시만 제거 (\left( → ( )
  t = t.replace(/\\left|\\right/g, '').replace(/\\([a-zA-Z]+)/g, '$1').replace(/\\/g, '')

  for (const [re, s] of SQUARE_UNITS) t = t.replace(re, s)
  t = t.replace(new RegExp(`[${SUP}]+`, 'g'), m =>
    '^' + [...m].map(c => SUP.indexOf(c)).join(''))
  t = t.replace(new RegExp(`[${SUB}]`, 'g'), c => String(SUB.indexOf(c)))
  t = fixGeomTypo(t)                 // 선문AB → 선분AB (아래 '각ABC → ∠ABC' 별칭보다 먼저)
  for (const [re, s] of TYPED_ALIAS) t = t.replace(re, s)
  // ×는 피연산자 사이일 때만 곱셈 — 그 밖에는 "틀림 표시(✕)"이므로 건드리지 않는다
  t = t.replace(/(?<=[\d a-zπθ)])\s*[×✕]\s*(?=[\d a-zπθ(√])/gi, '*')

  // 문제은행 대분수·분수 표기 — 2{2/3} = 2와 2/3, {26/5} = 26/5 (12/02 점검: 중괄호만 지워 2{2/3} 을 22/3 으로 읽었다 — 1,940문항)
  t = t.replace(/(\d+)\s*\{\s*(\d+)\s*\/\s*(\d+)\s*\}/g, '($1+($2)/($3))').replace(/\{\s*([^{}/]+)\s*\/\s*([^{}/]+)\s*\}/g, '(($1)/($2))')
  // 대분수 — 학생이 "2 4/7" 처럼 띄어 쓴 것도 2+4/7 로 (공백 제거 전에 처리)
  t = t.replace(/(?<![\d.)])(\d+)\s+(\d+)\s*\/\s*(\d+)/g, '($1+($2)/($3))')
  // 지시문 접두어 제거 — "(위에서부터)3,5" · "(예)…" · "(순서대로)…"
  t = t.replace(/^\s*\((?:위에서부터|왼쪽에서부터|순서대로|차례로|예|답)\)\s*/g, '')
  // 중괄호는 그룹 표시일 뿐 — 지수 표기 ^{2} 는 ^2 로
  t = t.replace(/\^\s*\{([^{}]*)\}/g, '^($1)').replace(/[{}]/g, '')
  // 천단위 쉼표는 한 수의 일부 — 떼어낸다. "1,200" = "1200".
  // ⚠️ 공백을 지우기 전에 처리해야 한다. 붙여 쓴 "1,200"만 한 수로 보고,
  //    띄어 쓴 "1, 200"은 답 두 개(1과 200)로 남긴다.
  // 안 하면 1,200을 답 두 개로 읽어 "200,1"까지 정답이 되고, 정작 "1200"이라 쓴 학생이 오답 처리된다.
  t = t.replace(/(\d),(\d{3})(?!\d)/g, '$1$2')
  t = t.replace(/\s+/g, '')
  t = t.replace(BRACKET_UNIT, (m, a, b) => {           // 110[°] → 110° · 6(cm) → 6cm
    const u: string = a || b
    return /^[A-KM-Z]$/.test(u) ? m : u                 // (G)·(C) 같은 이름표는 남긴다
  })
  t = t.toLowerCase()
  // 정답 데이터에 섞여 들어온 꼬리 마침표 제거 ("3., 4" → "3,4") — 소수점은 뒤에 숫자가 있어 무사
  t = t.replace(/(\d)\.(?=,|$)/g, '$1')
  // O/X 통일 — 다중답("×,○")도 각 칸마다 적용
  return t.split(',').map(tok =>
    /^[oο○◯〇]$/i.test(tok) ? 'O'
      : /^[xχ×✕✗╳]$/i.test(tok) ? 'X'
        : tok).join(',')
}

// "( )( ○ )( )" 처럼 빈 괄호가 자리(칸)를 뜻하는 문항 — 괄호를 지우면 자리가 뒤바뀌어도
// 정답이 돼 버리므로 괄호를 보존한다. ("1/4에 ○표"처럼 빈 칸이 없으면 해당 없음)
const POSITIONAL = /\(\)/

/**
 * 표준형에서 "표기 차이"만 더 지운 느슨한 형태 (x^2 = x2, 30° = 30).
 * 분수 표기 차이(\frac{x+1}{2} = (x+1)/2)를 흡수하려고 괄호도 지우지만,
 * 자리 표시형 답에서는 괄호를 남긴다.
 */
export function looseMath(s: string): string {
  const n = normMath(s).replace(/[°·・]/g, '')
  if (POSITIONAL.test(n)) return n.replace(/\^/g, '')
  // 🔴 2026-11-28 점검: 괄호를 **모두** 지우면 2(x+3) 과 2x+3 이 같아져 오답이 정답이 됐다.
  //    곱셈을 뜻하는 괄호(숫자·문자·닫는 괄호 바로 뒤에 오는 괄호: 2(x+3)·x(x+1)·(a)(b))는 남기고,
  //    분수·거듭제곱 표기에서 생긴 괄호((x+1)/2 · x^(2) · √(2))만 지운다. ^ 는 괄호를 다 정리한 뒤에 지운다.
  return stripGroupingParens(n).replace(/\^/g, '')
}

/** 곱셈이 아닌 괄호만 안쪽부터 벗긴다 — 여는 괄호 바로 앞이 숫자·문자·π·닫는 괄호면 곱셈 괄호로 보고 남긴다. */
function stripGroupingParens(n: string): string {
  let prev: string
  do {
    prev = n
    n = n.replace(/(^|[^0-9a-zA-Zπ)])\(([^()]*)\)/g, '$1$2')
    // 답 전체를 감싼 바깥 괄호 한 겹((5xy(2x+3)))도 벗긴다 — 안에 곱셈 괄호가 있어 위 정규식이 못 잡는다
    if (n.startsWith('(') && n.endsWith(')') && closingOf(n, 0) === n.length - 1) n = n.slice(1, -1)
  } while (n !== prev)
  return n
}

/** n[i] 의 '(' 와 짝인 ')' 위치 (없으면 -1) */
function closingOf(n: string, i: number): number {
  let d = 0
  for (let k = i; k < n.length; k++) {
    if (n[k] === '(') d++
    else if (n[k] === ')' && --d === 0) return k
  }
  return -1
}

/** 맨 바깥 쉼표에서만 자른다 — 괄호 안 쉼표(좌표 (2, 3)·구간 [1, 5))는 한 덩어리로 둔다. */
function splitTopComma(s: string): string[] {
  const out: string[] = []
  let depth = 0, cur = ''
  for (const ch of s) {
    if (ch === '(' || ch === '[' || ch === '{') depth++
    else if ((ch === ')' || ch === ']' || ch === '}') && depth > 0) depth--
    if (ch === ',' && depth === 0) { out.push(cur); cur = '' } else cur += ch
  }
  out.push(cur)
  return out.map(x => x.trim()).filter(Boolean)
}

// ── 값 계산 ────────────────────────────────────────────────────────────────
/** 숫자·사칙연산·괄호·√·π·^ 로만 이뤄진 식이면 값을 계산한다. eval 미사용. */
export function mathValue(src: string): number | null {
  const s = src.replace(/\s+/g, '')
  if (!s || !/^[0-9+\-*/^().√π]+$/.test(s)) return null
  let i = 0
  const peek = () => s[i]
  function parseExpr(): number | null {
    let v = parseTerm()
    if (v === null) return null
    while (peek() === '+' || peek() === '-') {
      const op = s[i++]
      const r = parseTerm()
      if (r === null) return null
      v = op === '+' ? v + r : v - r
    }
    return v
  }
  function parseTerm(): number | null {
    let v = parseUnary()
    if (v === null) return null
    while (peek() === '*' || peek() === '/') {
      const op = s[i++]
      const r = parseUnary()
      if (r === null) return null
      if (op === '/' && r === 0) return null
      v = op === '*' ? v * r : v / r
    }
    return v
  }
  function parseUnary(): number | null {
    if (peek() === '+') { i++; return parseUnary() }
    if (peek() === '-') { i++; const v = parseUnary(); return v === null ? null : -v }
    if (peek() === '√') {
      i++
      const v = parseUnary()
      return v === null || v < 0 ? null : Math.sqrt(v)
    }
    return parsePower()
  }
  function parsePower(): number | null {
    const base = parseAtom()
    if (base === null) return null
    if (peek() === '^') {
      i++
      const ex = parseUnary()
      if (ex === null) return null
      const r = Math.pow(base, ex)
      return Number.isFinite(r) ? r : null
    }
    // 2√3 · 3π 처럼 붙여 쓴 곱
    if (peek() === '√' || peek() === 'π' || peek() === '(') {
      const r = parseUnary()
      return r === null ? null : base * r
    }
    return base
  }
  function parseAtom(): number | null {
    if (peek() === '(') {
      i++
      const v = parseExpr()
      if (v === null || s[i] !== ')') return null
      i++
      return v
    }
    if (peek() === 'π') { i++; return Math.PI }
    const m = /^\d+(?:\.\d+)?/.exec(s.slice(i))
    if (!m) return null
    i += m[0].length
    return parseFloat(m[0])
  }
  const v = parseExpr()
  return v !== null && i === s.length && Number.isFinite(v) ? v : null
}

/** 표준형 토큰에서 뒤에 붙은 단위를 떼어 [식, 단위]로 나눈다. */
function splitUnit(tok: string): [string, string] {
  const m = UNIT_RE.exec(tok)
  if (!m || m.index === 0) return [tok, '']
  // cm^2 · cm2 는 같은 단위로 본다
  return [tok.slice(0, m.index), m[0].replace(/\^/g, '')]
}

// ── 입력칸 밖에 보여줄 단위 라벨 ──────────────────────────────────────────
// 정답이 `\sqrt{6}cm` 이면 학생에게 단위를 치게 하지 말고 칸 옆에 'cm' 을 적어 준다.
// (2026-07-31 명수쌤 지시 — 원본이 단위를 답과 분리해 갖고 있는 것을 보고 도입)
//
// 🔴 단위 목록은 **여기 UNIT_RE 하나만** 쓴다. 화면용으로 목록을 복사해 두면 채점이 보는
//    단위와 갈라져 "라벨엔 cm 이라 써놓고 채점은 단위로 안 보는" 조용한 불일치가 난다.
// 🔴 오탐이 무섭다. UNIT_RE 는 문자열 **끝**만 보므로 '지우개'(→개)·'공원'(→원)·'필통'(→통)
//    같은 낱말 정답이 값+단위로 쪼개진다. 그래서 **앞이 실제 수식일 때만** 단위로 인정한다.
const UNIT_LABEL: Record<string, string> = { cm2: 'cm²', cm3: 'cm³', m2: 'm²', m3: 'm³', km2: 'km²', mm2: 'mm²', mm3: 'mm³' }

export function answerUnit(answer: string | undefined | null): { unit: string; label: string } | null {
  const raw = (answer ?? '').trim()
  if (!raw) return null
  if (raw.includes(',')) return null            // 답이 여럿이면 칸 분리 쪽이 처리한다
  const tok = normMath(raw)
  const [head, unit] = splitUnit(tok)
  if (!unit || !head) return null
  // 앞이 값으로 읽히는 식일 때만 단위로 본다 — 낱말 정답('지우개')과 초등 '3 m 2 cm' 를 막는다
  if (!/^[0-9+\-*/^().√π\s]+$/.test(head)) return null
  if (mathValue(head) === null) return null
  return { unit, label: UNIT_LABEL[unit] ?? unit }
}

const near = (a: number, b: number) =>
  Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b))

/** 토큰 하나끼리 비교 — 표기·값·단위(학생 생략 허용)를 모두 고려. */
function tokenEq(correct: string, student: string): boolean {
  if (!student) return false
  if (correct === student) return true
  const [ce, cu] = splitUnit(correct)
  const [se, su] = splitUnit(student)
  // 학생이 단위를 생략한 건 허용, 다른 단위를 쓴 건 오답
  if (su && cu && su !== cu) return false
  if (ce === se) return true
  const cv = mathValue(ce), sv = mathValue(se)
  if (cv !== null && sv !== null && near(cv, sv)) return true
  // 🔴 2026-11-28 점검: 둘 다 값이 나오는데 다르고, 그 차이가 ^·숫자 뒤 괄호(곱셈) 때문이면 오답이다.
  //    아래 느슨한 비교는 ^ 를 지우므로 2^5(=32) 와 25, 10^3 과 103 을 같게 봤다.
  if (cv !== null && sv !== null && (/\^/.test(ce + se) || /[0-9)]\(/.test(ce + se))) return false
  // 값이 다르거나 값으로 못 읽는 식(변수 포함) — 표기 차이만 무시하고 비교.
  // ("5/6 / 1/6"처럼 /가 나눗셈이 아니라 답 구분자로 쓰인 데이터가 있어 값 비교만으론 부족)
  const cl = looseMath(ce), sl = looseMath(se)
  return cl !== '' && cl === sl
}

// 답 앞에 붙는 라벨을 [라벨, 본문]으로 나눈다 — "x=3"의 x=, (가)·가)·가:·가= 같은 소문항 표기.
// ⚠️ 라벨을 떼서 빈 문자열이 되면(정답 자체가 "(가)"인 기호 고르기 문항) 떼지 않는다.
//    안 그러면 정답 (가) 와 학생 답 (나) 가 둘 다 ''가 되어 오답이 정답으로 뒤집힌다.
function splitLabel(t: string): [label: string, body: string] {
  let m = /^\(?\s*([가-아])\s*[):=]\s*/.exec(t)
  if (m && t.slice(m[0].length).trim()) return [m[1], t.slice(m[0].length).trim()]
  m = /^([a-zπθ가-힣]{1,4})=/.exec(t)
  if (m && t.slice(m[0].length).trim()) return [m[1], t.slice(m[0].length).trim()]
  return ['', t]
}

/** 라벨을 뗀 뒤 본문끼리 비교. `(가) D` 와 `가=D` 는 같은 답, 학생이 값만 써도 정답.
 *  🔴 단, **양쪽 다 라벨이 있고 그 라벨이 서로 다르면 오답**이다 — 그 자리에선 라벨이 곧 답이다.
 *  (2026-08-06 발견: 정답 `(가) 그래프` 에 학생이 `(나) 그래프` 라고 써도 정답 처리되고 있었다) */
function labelEq(correct: string, student: string): boolean {
  const [cl, cb] = splitLabel(correct)
  const [sl, sb] = splitLabel(student)
  if (cl && sl && cl !== sl) return false
  return tokenEq(cb, sb)
}

/** "A(또는B)" · "A또는B" 형태의 대안 정답을 모두 펼친다. */
function alternatives(raw: string): string[] {
  const out = new Set<string>()
  const base = raw.replace(/\s+/g, ' ').trim()
  const push = (s: string) => { if (s.trim()) out.add(s.trim()) }
  // 괄호 안 대안: "∠DOE(또는 ∠EOD)" → ∠DOE / ∠EOD
  const paren = /\((?:또는|혹은|=)\s*([^()]*)\)/g
  let m: RegExpExecArray | null
  const alts: string[] = []
  while ((m = paren.exec(base))) alts.push(m[1])
  push(base.replace(paren, ''))
  for (const a of alts) push(a)
  // "또는"/"/"으로 나뉜 대안 (쉼표 답안과 섞이지 않도록 또는가 있을 때만)
  for (const s of [...out]) {
    if (/또는|혹은/.test(s)) for (const p of s.split(/또는|혹은/)) push(p)
  }
  return [...out]
}

/**
 * 학생 답이 정답과 같은지 판정한다.
 * 표기(LaTeX·조합문자·루트/파이 한글표기)·단위 생략·다중답 순서·값 동치를 모두 허용.
 */
/** 채점 전 양쪽 답 다듬기 — 뜻이 같은 글자 통일 (2026-12-02 점검)
 *  굽은 따옴표(’ “)·긴 빼기표(−)·문장 끝 마침표 때문에 맞는 답이 오답 처리되던 것. */
function preClean(x: string): string {
  let t = (x ?? '').trim().replace(/[’‘`´]/g, "'").replace(/[“”]/g, '"').replace(/[−–－]/g, '-').replace(/＝/g, '=')
    // 자판으로 못 치는 글자를 칠 수 있는 글자와 같게 본다 — ⓑ=b · ㉮=가 · ℃=도 · Ω=옴 · Na⁺=Na+
    .replace(/[ⓐ-ⓩ]/g, c => String.fromCharCode(97 + c.charCodeAt(0) - 0x24d0))
    .replace(/[㉮-㉻]/g, c => '가나다라마바사아자차카타파하'[c.charCodeAt(0) - 0x326e])
    .replace(/℃|[°˚]\s*[Cc]\b/g, '도').replace(/[ΩΩ]/g, '옴').replace(/⁺/g, '+').replace(/⁻/g, '-')
  if (t.length > 1) t = t.replace(/[.。!?]+$/, '').trim()
  // 🔴 2026-12-06 표기 변형 시험(V13·V14·V17·V27·V28): 휴대폰으로 분수를 말하듯 «2분의 39»·«11분의10» 으로 치면 오답이던 것 → 39/2·10/11.
  //    («분의» 앞뒤가 모두 숫자일 때만 — «6시 10분»의 분(시간)은 건드리지 않는다. 전각 숫자도 받는다)
  t = t.replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
  t = t.replace(/(\d+)\s*분\s*의\s*(\d+)(?![\d./])/g, '$2/$1')
  // 🔴 같은 시험 V15: 대분수를 «10과 10/11»(과·와)로 쓴 답과 가분수 «120/11» 을 같은 꼴로 — 양쪽 다 가분수로 접는다.
  //    (붙인 말 «6시 …분»은 그대로 두고 수 부분만 바꾼다. 앞이 숫자·소수점이면 안 건드림)
  t = t.replace(/(?<![\d.])(\d+)\s*[과와]\s*(\d+)\s*\/\s*(\d+)(?![\d.])/g, (_m, w: string, a: string, b: string) =>
    Number(b) > 0 ? `${Number(w) * Number(b) + Number(a)}/${b}` : _m)
  return t
}

/** 부등식을 뒤집어 쓴 꼴 — «-5<=x» ↔ «x>=-5». 부등호가 하나일 때만. */
function flipIneq(v: string): string | null {
  const m = /^([^<>≤≥=]+?)\s*(<=|>=|≤|≥|<|>)\s*([^<>≤≥=]+)$/.exec(v.trim())
  if (!m) return null
  const op = ({ '<': '>', '>': '<', '<=': '>=', '>=': '<=', '≤': '≥', '≥': '≤' } as Record<string, string>)[m[2]]
  return `${m[3].trim()}${op}${m[1].trim()}`
}

/**
 * 학생 답이 정답과 같은지 판정한다 — 정답의 표기 변형을 펼쳐 하나라도 맞으면 정답.
 * 🔴 2026-12-02 점검: «정답 글자 그대로»는 다 맞는데 «학생이 실제로 치는 모양»이 오답이던 것들.
 *  · 대괄호 낱말: 45[세]·[x=]5·[제]4[사분면]·2[시]42[분]31[초] → 값만(45·5·4) 써도, 낱말을 붙여(45세·x=5) 써도 정답 (약 5,860문항)
 *  · «x=0또는x=2»(근이 둘)는 «x=0, x=2»와 같은 답 — 하나만 쓰면 오답 (296문항)
 *  · «x>2ㅣ2<x»처럼 ㅣ 로 적은 대안은 한쪽만 써도 정답 · 맨 앞 @ 표시는 뗀다 · 부등식은 뒤집어 써도 정답
 */
/** «㉠ 증가, ㉡ 감소» · «(1)○ (2)×» · «ⓐ A ⓑ B» 꼴이면 기호를 뗀 값 목록, 아니면 null (기호 2개 이상일 때만) */
function labeledValues(v: string): string[] | null {
  const LBL = /(?:[㉠-㉭]|[ⓐ-ⓩ]|\(\s*\d{1,2}\s*\)|[①-⑳](?=\s*\S))/g
  const marks = v.match(LBL)
  if (!marks || marks.length < 2) return null
  if (!/^\s*(?:[㉠-㉭]|[ⓐ-ⓩ]|\(\s*\d{1,2}\s*\)|[①-⑳])/.test(v)) return null
  const vals = v.split(LBL).slice(1).map(x => x.replace(/^[\s:：.=]+|[\s,，、/]+$/g, '').trim())
  return vals.length === marks.length && vals.every(Boolean) ? vals : null
}

export function mathEqual(correct: string, student: string): boolean {
  // 맨 앞 @ = 문제은행의 «빈칸 순서대로» 표시(@8,33 = 8시 33분) — 떼고, 자리 순서대로 비교한다(33,8 은 오답)
  const ordered = /^@/.test(preClean(correct))
  let c = preClean(correct).replace(/^@\s*/, '')
  let s = preClean(student).replace(/^@\s*/, '')
  if (!c || !s) return false
  // 근이 둘인 답: 문자=값 또는 문자=값 → 쉼표 나열 (학생이 «또는»으로 써도 같은 꼴로)
  const ROOTS = /^[a-zA-Z]\s*=[^,]+(?:또는|혹은)\s*[a-zA-Z]\s*=/
  if (ROOTS.test(c)) { c = c.replace(/\s*(?:또는|혹은)\s*/g, ', '); s = s.replace(/\s*(?:또는|혹은)\s*/g, ', ') }
  const cands = new Set<string>()
  for (const alt of c.includes('ㅣ') ? [c, ...c.split('ㅣ')] : [c]) {
    const a = alt.trim(); if (!a) continue
    cands.add(a)
    // 숫자가 없는 대괄호(낱말·단위·x=)만 꼬리표로 본다 — [1, 3] 같은 구간·좌표는 건드리지 않는다
    if (/\[[^\]\d]*\]/.test(a)) {
      cands.add(a.replace(/\s*\[[^\]\d]*\]\s*/g, ' ').replace(/\s+,/g, ',').trim())
      cands.add(a.replace(/\[([^\]\d]*)\]/g, '$1').trim())
    }
  }
  // 세 자리 수가 낀 숫자 나열(«135, 589, 375» · «110[°],120[°],175[°]») — 천 단위 쉼표로 붙어 읽혀 띄어쓰기에 따라 오답이던 것.
  //   정답이 숫자 셋 이상의 나열이면 같은 숫자를 같은 순서로 쓴 답은 정답으로 본다(쉼표·띄어쓰기 무관).
  { const nums = (v: string) => v.replace(/\[[^\]]*\]|[°˚]/g, '').split(/[,\s]+/).filter(Boolean)
    const cn = nums(c), sn = nums(s)
    if (cn.length >= 3 && cn.length === sn.length && cn.every(x => /^-?\d+(\.\d+)?$/.test(x)) && cn.join(',') === sn.join(',')) return true }
  // 🔴 2026-12-05 «이현서 학생 과학 문제풀이에서 화살표 표시가 없어 오답처리함» — 정답이 «ㄹ → ㄴ → ㄱ → ㄷ» 같은 순서 나열이면
  //    학생이 화살표 없이(«ㄹㄴㄱㄷ»·«ㄹ ㄴ ㄱ ㄷ»·«ㄹ,ㄴ,ㄱ,ㄷ»·«ㄹ->ㄴ»·«ㄹ>ㄴ») 같은 순서로만 쓰면 정답으로 본다. 순서가 다르면 오답.
  { const ARW = /\s*(?:→|⟶|⇒|->|=>|>|-|,|，|、)\s*/
    if (/→|⟶|⇒/.test(c)) {
      const tok = (x: string) => x.replace(/^[\s(（]+|[\s)）]+$/g, '').trim()
      const ct = c.split(/\s*(?:→|⟶|⇒)\s*/).map(tok).filter(Boolean)
      if (ct.length >= 2) {
        let st = s.split(ARW).map(tok).filter(Boolean)
        if (st.length !== ct.length) st = s.split(/\s+/).map(tok).filter(Boolean)
        if (st.length !== ct.length && ct.every(x => x.length === 1)) st = [...s.replace(/[\s()（）→⟶⇒\->=,，、]/g, '')]
        if (st.length === ct.length && ct.every((x, i) => x === st[i] || mathEqual1(x, st[i]))) return true
      }
    } }
  // 🔴 2026-12-05 윤자혜 선생님 «박태민 공통과학2 정답을 입력했는데 계속 오답» — 정답이 «㉠ 증가, ㉡ 증가, ㉢ 감소»·«(1)○ (2)×»처럼
  //    기호가 붙은 나열이면, 학생이 기호 없이 값만 차례로 써도(«증가, 증가, 감소») 정답으로 본다. 기호를 붙여 써도 된다.
  { const lv = labeledValues(c)
    if (lv) {
      const eq = (sv: string[]) => sv.length === lv.length && lv.every((v, i) => v === sv[i] || mathEqual1(v, sv[i]))
      const own = labeledValues(s)
      const bits = (re: RegExp) => s.split(re).map(x => x.trim()).filter(Boolean)
      if (own ? eq(own) : (eq(bits(/\s*[,，、/]\s*/)) || eq(bits(/\s*[,，、/]\s*|\s+/)))) return true
    } }
  // 🔴 2026-12-06 표기 변형 시험 V26: 정답 «20[cm]» 에 «20m»(다른 단위)가 맞음이 되던 것 — 대괄호를 떼고 «20» 으로 비교했기 때문.
  //    정답이 한 덩어리이고 대괄호 안이 단위이면, 학생이 다른 단위를 붙인 답은 오답(단위를 빼거나 같은 단위는 그대로 정답).
  if (!c.includes(',')) {
    const bu = [...c.matchAll(/\[([^\]\d]+)\]/g)].map(m => splitUnit('1' + normMath(m[1]))[1]).filter(Boolean)
    if (bu.length) { const [sh, su] = splitUnit(normMath(s)); if (su && sh && mathValue(sh) !== null && !bu.includes(su)) return false }
  }
  const sFlip = flipIneq(s)
  for (const cc of cands) {
    if (!cc) continue
    if (ordered) { if (orderedEq(cc, s)) return true; continue }
    if (mathEqual1(cc, s) || (sFlip !== null && mathEqual1(cc, sFlip))) return true
  }
  return false
}

/** 자리 순서대로 비교 — 조각 수가 같고 같은 자리끼리 같아야 한다 */
function orderedEq(correct: string, student: string): boolean {
  const ct = splitTopComma(normMath(correct)), st = splitTopComma(normMath(student))
  if (ct.length <= 1) return mathEqual1(correct, student)
  return ct.length === st.length && ct.every((x, i) => tokenEq(x, st[i]) || labelEq(x, st[i]))
}

function mathEqual1(correct: string, student: string): boolean {
  let sRaw = student
  if (!sRaw || !(correct ?? '').trim()) return false

  // ○× 를 차례로 적는 답(«O, X, X, O») — 자리가 답이다. 순서를 바꾸면 오답, 쉼표 없이 «OXXO»로 써도 정답.
  const ox = normMath(correct)
  if (/^[OX](,[OX])+$/.test(ox)) {
    return sRaw.replace(/[\s,]/g, '').replace(/[oοо○◯〇]/gi, 'O').replace(/[xχх×✕✗╳]/gi, 'X') === ox.replace(/,/g, '')
  }

  // 보기 기호 답 — 정답이 ㄱㄴㄷ·㉠㉡·ⓐⓑ 낱글자 묶음이면(「ㄱ, ㄷ」) 쉼표·순서와 상관없이 고른 묶음이 같은지 본다.
  //   («ㄱㄷ»처럼 붙여 쓰거나 «ㄱ.ㄷ»처럼 써도 정답)
  const SYM = /[ㄱ-ㅎ㉠-㉭ⓐ-ⓩ]/g
  if (/^[ㄱ-ㅎ㉠-㉭ⓐ-ⓩ\s,·.]+$/.test(correct) && SYM.test(correct)) {
    if (!/^[ㄱ-ㅎ㉠-㉭ⓐ-ⓩ\s,·.]+$/.test(sRaw)) return false
    // 정답 기호가 가나다 순이 아니면(㉢, ㉠, ㉡) 순서가 답이다 — 그 순서대로 써야 정답
    const seq = (v: string) => (v.match(SYM) ?? []).join('')
    if (seq(correct).length >= 3 && seq(correct) !== [...seq(correct)].sort().join('')) return seq(correct) === seq(sRaw)
    const key = (v: string) => [...new Set(v.match(SYM) ?? [])].sort().join('')
    return key(correct) === key(sRaw)
  }

  // 객관식 번호 답 — 정답이 원문자뿐이면(「②③」·「②, ③」·「② ③」) 고른 번호 묶음이 같은지만 본다.
  // 🔴 2026-12-02 전 문항 점검: 쉼표 없이 «②③»으로 적힌 복수 정답 398문항은 둘 다 골라도(«②,③») 오답이었다.
  const cRaw = (correct ?? '').trim()
  if (/^[①-⑩\s,·]+$/.test(cRaw) && /[①-⑩]/.test(cRaw)) {
    if (!/^[①-⑩0-9\s,·]+$/.test(sRaw)) return false
    const num = (v: string) => [...new Set((v.match(/[①-⑩]|\d+/g) ?? []).map(t => (/\d/.test(t) ? Number(t) : '①②③④⑤⑥⑦⑧⑨⑩'.indexOf(t) + 1)))].sort((a, b) => a - b).join(',')
    // 정답 번호가 오름차순이 아니면(③,②,④,①,⑤) 순서 배열 문제다 — 그 순서대로 써야 정답
    const ord = (v: string) => (v.match(/[①-⑩]|\d+/g) ?? []).map(t => (/\d/.test(t) ? Number(t) : '①②③④⑤⑥⑦⑧⑨⑩'.indexOf(t) + 1))
    const co = ord(cRaw)
    if (co.length >= 3 && co.some((x, i) => i > 0 && x < co[i - 1])) return co.join(',') === ord(sRaw).join(',')
    return num(cRaw) === num(sRaw)   // 학생이 «2, 4»처럼 숫자로 써도 같은 번호면 정답
  }
  // 번호가 다른 값과 섞인 답(«②, 200») — 번호를 숫자로 쳐도 같게 본다
  const unCirc = (v: string) => v.replace(/[①-⑩]/g, c => String('①②③④⑤⑥⑦⑧⑨⑩'.indexOf(c) + 1))
  correct = unCirc(correct); sRaw = unCirc(sRaw)

  const sAlts = alternatives(sRaw).map(normMath).filter(Boolean)
  if (!sAlts.length) return false
  // 답이 여러 개인 문항(정답 "E, 이자")을 학생이 쉼표 없이 "E 이자"로 띄어 쓴 경우 —
  // 조각 수가 정답과 같을 때만 쉼표를 넣은 것으로 보고 다중답 비교에 태운다.
  // (조각 수가 다르면 그대로 오답. "15.4 kg, 1.1 kg"를 띄어 쓰면 4조각이라 매칭 안 됨)
  // ⚠️ 천단위 쉼표("1,200")는 답이 두 개가 아니라 한 수이므로 제외한다.
  if (!sRaw.includes(',') && /\s/.test(sRaw) && !/\d\s*,\s*\d{3}(?!\d)/.test(correct ?? '')) {
    const cn = splitTopComma(correct ?? '').length
    const toks = sRaw.split(/\s+/).filter(Boolean)
    if (cn > 1 && toks.length === cn) {
      for (const a of alternatives(toks.join(','))) {
        const n = normMath(a)
        if (n) sAlts.push(n)
      }
    }
  }

  // 학생이 답 전체를 괄호 한 겹으로 감싼 경우(「(백, 십, 일)」) — 정답이 괄호로 시작하지 않을 때만 벗겨서도 비교한다.
  //   (괄호 안 쉼표를 한 덩어리로 보게 바꾼 뒤(2026-11-28) 이런 답이 다중답 비교에서 빠지지 않게)
  const unwrapped = sAlts.flatMap(s => (s.startsWith('(') && closingOf(s, 0) === s.length - 1 ? [s.slice(1, -1).trim()] : []))
  for (const cAlt of alternatives(correct)) {
    const c = normMath(cAlt)
    if (!c) continue
    for (const s of c.startsWith('(') ? sAlts : [...sAlts, ...unwrapped]) {
      if (c === s) return true
      if (tokenEq(c, s)) return true
      // 다중 답 — 맨 바깥 쉼표로 나눠 순서 무관 비교 (개수는 같아야 함)
      // 🔴 2026-11-28 점검: 예전엔 괄호 안 쉼표까지 잘라 좌표 (2, 3) 에 (3, 2) 를 써도 정답이었다.
      //    이제 (2, 3) 은 한 덩어리 — 그 안은 순서대로 비교된다. 덩어리끼리(점 여러 개)는 여전히 순서 무관.
      const ct = splitTopComma(c)
      const st = splitTopComma(s)
      if (ct.length > 1 && ct.length === st.length) {
        const pool = [...st]
        const ok = ct.every(x => {
          const hit = pool.findIndex(y => tokenEq(x, y) || labelEq(x, y))
          if (hit < 0) return false
          pool.splice(hit, 1)
          return true
        })
        if (ok) return true
      }
      if (ct.length === 1 && st.length === 1 && labelEq(c, s)) return true
    }
  }
  return false
}
