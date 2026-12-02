import { useEffect, useMemo, useRef, useState } from 'react'
import type { GradeResult, Grading, WBItem, Workbook } from '../../types'
import { useStore, uid } from '../../lib/store'
import { dateKey, todayKey } from '../../lib/dates'
import { wbAnswerImg, normAnswer, isEssayAnswer, isHeavyMathAnswer, answerParts, joinAnswerParts, splitAnswerParts, plainAnswerParts, joinPlainParts, splitPlainParts } from '../../lib/answers'
import { answerUnit, mathEqual } from '../../lib/mathAnswer'
import MathAnswerField, { levelFromCourse, type KeypadLevel } from '../../components/student/MathAnswerField'
import { typeName, typeUnitName } from '../../data/curriculum'
import { loadLectures, hasLectures, type Lecture, type LectureUnit } from '../../data/lectures'
import MathText from '../../components/MathText'
import ZoomImage from '../../components/ZoomImage'
import VideoModal from '../../components/VideoModal'
import { useStudentSelf, usePreview, useStickyState, PREVIEW_LOCK_TITLE } from './common'
import { useNavigate } from 'react-router-dom'
import { wrongTypesOf } from '../../lib/wrongTypes'
import { isSentWorkbookName } from '../../lib/sentences'
import { fileToScaledJpeg, scanAnswersFromPhoto, type ScanResult } from '../../lib/scanAnswers'

// ── 교재 탭 (매쓰플랫 학생앱 교재 구조) ──
// 목록: 출제일 | [시중교재] 교재명 | 진척도 % 게이지 (채점된 문항/전체 문항)
// 상세: 페이지 네비([←] NP [→], 시작=마지막 채점 쪽) + 오답/모름만 토글 + 문항 카드 3열
//   · [보기 모드] 번호 밴드 ○/✕/?/미채점 + 유형명 + 내 답 (정답은 공개설정 따름, 기본 비공개)
//   · [채점 모드] "✏️ 직접 풀고 채점하기" — 학생이 페이지 문항 답을 입력→[채점하기]로 자동채점
//     (매쓰플랫 교재 채점 동일). 정답은 노출하지 않고 ○/✕만 매긴다. 정답이 이미지(서술형)인
//     문항은 대조에 정답 노출이 필요하므로 자동채점 대상에서 빼고 '선생님 채점' 문항으로 둔다.

type Mark = '정답' | '오답' | '모름'
const MARK_ICON: Record<Mark, string> = { 정답: '○', 오답: '✕', 모름: '?' }

// 자동채점 가능 문항 여부 — 정답이 텍스트(객관식·단답·OX)일 때만. 풀이참조·이미지 정답은 제외.
function wbGradable(item: WBItem, elementary = false): boolean {
  const a = (item.answer ?? '').trim()
  if (!a || ['.', '-'].includes(a)) return false
  if (wbAnswerImg(a)) return false   // 이미지 정답 = 자동대조하려면 정답을 보여줘야 함 → 선생님 채점
  if (isEssayAnswer(a)) return false // 서술형·예시답안 = 글자 대조 불가 → 모범답안 보고 자기채점
  if (item.kind !== '객관식' && isHeavyMathAnswer(a, elementary)) return false // 긴 수식 = 입력 부담 → 자기채점
  return true
}
// 학생 답 ↔ 정답 대조는 lib/mathAnswer 의 mathEqual 에 위임한다.
// (LaTeX·조합문자 ㎠·루트/파이 한글표기·단위 생략·다중답 순서·값 동치 4/8=1/2 를 모두 흡수)
const autoCorrectWB = (item: WBItem, ans: string) => mathEqual(item.answer ?? '', ans)
type WbInputKind = '객관식' | 'OX' | '주관식'
function wbInputKind(item: WBItem): WbInputKind {
  const n = normAnswer((item.answer ?? '').trim())
  if (n === 'O' || n === 'X') return 'OX'
  if (item.kind === '객관식') return '객관식'
  return '주관식'
}

const CIRCLE5 = ['①', '②', '③', '④', '⑤']
// 교재 채점 모드 답 입력 (정답 비노출) — 객관식 ①~⑤ · OX · 단답 텍스트 + 모름
function WbAnswerInput({ item, value, onChange, level = '중등' }: {
  item: WBItem; value: string; onChange: (v: string) => void; level?: KeypadLevel
}) {
  const kind = wbInputKind(item)
  const unknownBtn = (
    <button type="button" onClick={() => onChange(value === '모름' ? '' : '모름')}
      className={`h-9 rounded-full border px-3 text-sm font-bold ${
        value === '모름' ? 'border-amber bg-amber text-white' : 'border-line bg-white text-ink2 hover:bg-paper2'}`}>
      모름
    </button>
  )
  if (kind === '객관식') {
    // 복수정답("정답 N개") 지원 — 여러 개 선택 가능. 값은 선택한 원문자를 번호순 쉼표 연결.
    const sel = value && value !== '모름' ? value.split(',') : []
    const toggle = (c: string) => {
      const next = sel.includes(c) ? sel.filter(x => x !== c) : [...sel, c]
      next.sort((a, b) => CIRCLE5.indexOf(a) - CIRCLE5.indexOf(b))
      onChange(next.join(','))
    }
    return (
      <div className="grid gap-1">
        <div className="flex flex-wrap gap-1.5">
          {CIRCLE5.map(c => (
            <button key={c} type="button" onClick={() => toggle(c)}
              className={`h-9 w-9 rounded-full border text-base font-bold ${
                sel.includes(c) ? 'border-pine bg-pine text-paper' : 'border-line bg-white text-ink hover:bg-paper2'}`}>
              {c}
            </button>
          ))}
          {unknownBtn}
        </div>
        <span className="text-[10px] text-ink2/70">정답이 여러 개면 해당 번호를 모두 눌러요</span>
      </div>
    )
  }
  if (kind === 'OX') {
    return (
      <div className="flex gap-1.5">
        {(['O', 'X'] as const).map(m => (
          <button key={m} type="button" onClick={() => onChange(value === m ? '' : m)}
            className={`h-9 w-9 rounded-full border text-base font-black ${
              value === m ? (m === 'O' ? 'border-pine bg-pine text-paper' : 'border-clay bg-clay text-white')
              : 'border-line bg-white text-ink hover:bg-paper2'}`}>
            {m}
          </button>
        ))}
        {unknownBtn}
      </div>
    )
  }
  // (가)·(나)를 함께 묻는 주관식 — 칸을 나눠 받는다.
  // 한 칸에 "가=D 위, 나=펩신"처럼 몰아 쓰면 표기가 달라 오답 처리되던 문제를 없앤다.
  const parts = answerParts(item.answer)
  if (parts) {
    const cur = splitAnswerParts(value, parts.length)
    const setPart = (idx: number, v: string) =>
      onChange(joinAnswerParts(parts.map((_, i) => (i === idx ? v : cur[i] ?? '')), item.answer))
    const blanks = parts.filter((_, i) => !(cur[i] ?? '').trim())
    const partial = value !== '모름' && blanks.length > 0 && blanks.length < parts.length
    return (
      <div className="grid gap-1.5">
        <span className="text-[10px] text-ink2/70">답이 {parts.length}개인 문제예요 — 칸마다 하나씩 적어요</span>
        {parts.map((part, idx) => (
          <div key={part.label} className="flex items-start gap-2">
            <span className="mt-2 w-7 shrink-0 text-sm font-bold text-ink2">({part.label})</span>
            <MathAnswerField value={cur[idx] ?? ''} onChange={v => setPart(idx, v)} level={level} width="w-32" />
          </div>
        ))}
        {partial && (
          <span className="text-[10px] font-semibold text-amber">
            {blanks.map(b => `(${b.label})`).join(' ')} 칸이 아직 비었어요 — 다 채워야 정답 처리돼요
          </span>
        )}
        <div>{unknownBtn}</div>
      </div>
    )
  }
  // 라벨 없이 쉼표로만 나열된 여러 답 — `2x, 5, 2, 5` 처럼 한 칸에 몰아 쓰던 것도 칸을 나눈다.
  // 합쳐서 저장하는 값은 원문과 같은 포맷이라 채점 결과는 달라지지 않는다.
  const plain = plainAnswerParts(item.answer)
  if (plain) {
    const cur = splitPlainParts(value, plain.length)
    const setPart = (idx: number, v: string) =>
      onChange(joinPlainParts(plain.map((_, i) => (i === idx ? v : cur[i] ?? ''))))
    const blanks = plain.filter((_, i) => !(cur[i] ?? '').trim()).length
    const partial = value !== '모름' && blanks > 0 && blanks < plain.length
    return (
      <div className="grid gap-1.5">
        <span className="text-[10px] text-ink2/70">답이 {plain.length}개인 문제예요 — 칸마다 하나씩 적어요</span>
        <div className="flex flex-wrap items-start gap-1.5">
          {plain.map((_, idx) => (
            <div key={idx} className="flex items-start gap-1">
              <span className="mt-2 text-[11px] font-bold text-ink2/60">{idx + 1}</span>
              <MathAnswerField value={cur[idx] ?? ''} onChange={v => setPart(idx, v)} level={level} width="w-24" />
            </div>
          ))}
          {unknownBtn}
        </div>
        {partial && (
          <span className="text-[10px] font-semibold text-amber">
            아직 {blanks}칸이 비었어요 — 다 채워야 정답 처리돼요
          </span>
        )}
      </div>
    )
  }
  // 정답이 `\sqrt{6}cm` 처럼 단위로 끝나면 **단위는 칸 밖에 적어 주고 값만 받는다.**
  // 저장은 값 그대로 — 채점기가 단위 생략을 이미 허용하므로 합성하지 않는다(합성하면
  // 학생이 단위를 또 쳤을 때 '√6cmcm' 이 되어 오답이 난다). (2026-07-31)
  const u = answerUnit(item.answer)
  return (
    <div className="grid gap-1">
      <div className="flex flex-wrap items-start gap-1.5">
        <MathAnswerField value={value === '모름' ? '' : value} onChange={onChange} level={level} width="w-40"
          hideUnits={!!u} />
        {u && <span className="self-center text-sm font-bold text-ink">{u.label}</span>}
        {unknownBtn}
      </div>
      <span className="text-[10px] text-ink2/70">
        {u
          ? `단위 ${u.label}는 이미 적혀 있어요 — 숫자(값)만 넣으면 돼요 · 분수는 15/2 · 기호는 [√π] 버튼`
          : '분수는 15/2 · 여러 값은 쉼표로 (예: x=3, y=5) · 단위·°는 생략 가능 · 기호는 [√π] 버튼'}
      </span>
    </div>
  )
}
// ── 📷 사진 한 장으로 이 쪽 답 채우기 ──────────────────────────────────
// AI(/api/scan-answers)는 사진에서 번호별 답을 **읽기만** 한다. 채점은 기존 엔진이 그대로 하고,
// 읽은 값은 입력칸에 채워지므로 학생이 오독을 눈으로 잡아 고칠 수 있다. (2026-07-27 명수쌤 지시)

/** 이 문항이 몇 칸짜리인지 — AI에 "답이 몇 개인지"만 알려준다(정답 값은 보내지 않는다) */
function scanPartCount(item: WBItem): number {
  return answerParts(item.answer)?.length ?? plainAnswerParts(item.answer)?.length ?? 1
}

/** AI가 읽은 문자열을 입력칸이 기대하는 형식으로 맞춘다 */
function scanValueToInput(item: WBItem, raw: string): string {
  const v = (raw ?? '').trim()
  if (!v) return ''
  const kind = wbInputKind(item)
  if (kind === '객관식') {
    // 학생앱 객관식 값은 원문자 — AI가 읽은 "3" / "3,5" 를 ③ / ③,⑤ 로 바꾼다
    return v.split(',').map(t => t.trim()).filter(Boolean)
      .map(t => (/^[1-5]$/.test(t) ? CIRCLE5[+t - 1] : t)).join(',')
  }
  if (kind === 'OX') {
    const n = normAnswer(v)
    return n === 'O' || n === 'X' ? n : v
  }
  // (가)·(나) 라벨 문항은 정답 원문과 같은 포맷으로 합쳐야 채점된다
  const lp = answerParts(item.answer)
  if (lp && !v.includes('(')) {
    const vals = v.split(',').map(t => t.trim())
    return joinAnswerParts(lp.map((_, i) => vals[i] ?? ''), item.answer)
  }
  return v
}

function PhotoScanBar({ items, pageLabel, onFill }: {
  items: WBItem[]; pageLabel: string; onFill: (results: ScanResult[]) => void
}) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [note, setNote] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  async function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]
    e.target.value = ''            // 같은 사진을 다시 골라도 onChange 가 뜨게
    if (!f) return
    setErr(''); setNote(''); setBusy(true)
    try {
      const img = await fileToScaledJpeg(f)
      const res = await scanAnswersFromPhoto({
        dataUrl: img.dataUrl, mediaType: img.mediaType, pageLabel,
        items: items.map(i => ({
          no: String(i.label ?? i.no), kind: wbInputKind(i), parts: scanPartCount(i),
        })),
      })
      const read = res.filter(r => r.answer.trim())
      onFill(read)
      const low = read.filter(r => r.confidence === 'low').length
      setNote(read.length
        ? `${read.length}문항을 채웠어요 — 맞게 읽었는지 보고 고친 뒤 채점하세요.${low ? ` (헷갈린 ${low}문항은 특히 확인!)` : ''}`
        : '사진에서 답을 찾지 못했어요. 번호가 함께 보이게 다시 찍어보세요.')
    } catch (e: any) {
      setErr(String(e?.message ?? e))
    } finally {
      setBusy(false)
    }
  }

  if (!items.length) return null
  return (
    <div className="mb-3 grid gap-1.5 rounded-xl border border-line bg-paper2/50 px-3 py-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={busy} onClick={() => fileRef.current?.click()}
          className="rounded-lg border border-pine bg-white px-3 py-1.5 text-sm font-bold text-pine hover:bg-pine-soft disabled:opacity-50">
          {busy ? '사진 읽는 중…' : '📷 사진으로 답 채우기'}
        </button>
        <span className="text-[11px] text-ink2">
          공책에 쓴 답을 번호가 보이게 찍으면 이 쪽 {items.length}문항을 대신 채워줘요 (채점은 확인 후에)
        </span>
        <input ref={fileRef} type="file" accept="image/*" capture="environment"
          onChange={onPick} className="hidden" />
      </div>
      {note && <span className="text-[11px] font-semibold text-pine-dark">{note}</span>}
      {err && <span className="text-[11px] font-semibold text-clay">{err}</span>}
    </div>
  )
}

// 번호 밴드: 정답 연파랑(pine-soft, 결과 화면과 동일 팔레트)/오답 연분홍/모름 연노랑/미채점 회색
const BAND_CLASS: Record<Mark, string> = {
  정답: 'bg-pine-soft text-pine-dark',
  오답: 'bg-red-50 text-clay',
  모름: 'bg-amber-soft text-amber',
}
const BAND_UNMARKED = 'bg-paper2 text-ink2/60'

type MarkInfo = { mark: Mark; date: string; ans?: string; careless?: boolean; attempts?: number; gid: string; self?: boolean }
// 문항별 최신 채점 마크 (같은 문항을 여러 번 채점하면 최신 기록 우선)
function latestMarks(gradings: Grading[], studentId: string, workbookId: string): Map<string, MarkInfo> {
  const m = new Map<string, MarkInfo>()
  for (const g of gradings) {
    if (g.studentId !== studentId || g.workbookId !== workbookId) continue
    for (const r of g.results) {
      if (!r.itemId) continue
      const prev = m.get(r.itemId)
      if (prev && prev.date > g.date) continue
      m.set(r.itemId, {
        mark: r.unknown ? '모름' : r.correct ? '정답' : '오답',
        date: g.date, ans: r.studentAnswer, careless: r.careless, attempts: r.attempts ?? 1, gid: g.id, self: r.self,
      })
    }
  }
  return m
}

// WBItem 정답 표시 (채점판 AnswerLabel과 동일 규칙)
const CIRCLED = ['①', '②', '③', '④', '⑤']
function WbAnswer({ item }: { item: WBItem }) {
  const a = (item.answer ?? '').trim()
  const img = wbAnswerImg(a)
  if (img) return (
    <ZoomImage src={img} alt="정답" title="정답 · 해설"
      className="max-h-20 w-auto max-w-full rounded border border-line bg-white" />
  )
  if (!a || ['.', '-'].includes(a)) return <span className="text-ink2/70">풀이참조</span>
  if (item.kind === '객관식') {
    const t = a.split(',').map(s => {
      const n = Number(s.trim())
      return n >= 1 && n <= 5 ? CIRCLED[n - 1] : s.trim()
    }).join(', ')
    return <b>{t}</b>
  }
  if (a.includes('$')) return <MathText text={a} />
  if (/[\\{}^_]/.test(a)) return <MathText text={`$${a}$`} />
  return <b>{a}</b>
}

// 자기채점 입력 — 그래프 그리기·작도·서술형처럼 답을 기계로 대조할 수 없는 문항용.
// 학생이 공책에 풀고 → [정답 확인]으로 앱의 정답 그림(있으면)을 열어 맞춰본 뒤 스스로 ○/✕/모름 표시.
// 정답 그림이 없는 '풀이참조' 문항은 교재 뒤 해설로 맞추도록 안내한다.
// (정답을 먼저 보고 베끼는 걸 막으려고, 반드시 "다 풀었어요"를 누른 뒤에만 정답이 열린다)
function SelfCheckInput({ item, mark, revealed, onReveal, onMark, elementary = false, answer = '', onAnswer }: {
  item: WBItem
  mark?: Mark
  revealed: boolean
  onReveal: () => void
  onMark: (m: Mark) => void
  elementary?: boolean
  answer?: string                      // 학생이 쓴 답 (자기채점 문항도 답을 남긴다 — 2026-08-12)
  onAnswer?: (v: string) => void
}) {
  const a = (item.answer ?? '').trim()
  // 앱에 정답이 있는 문항(모범답안 문장 · 정답 그림)과, 정답 자체가 없는 '풀이참조' 문항을 구분
  const hasAnswer = !!a && !['.', '-'].includes(a)
  const essay = isEssayAnswer(a)
  // 서술형은 아니고 '치기엔 너무 긴 수식'이라 자기채점으로 돌린 문항 — 안내 문구가 달라야 한다
  const heavy = !essay && item.kind !== '객관식' && isHeavyMathAnswer(a, elementary)
  const MARKS: [Mark, string, string][] = [
    ['정답', '○ 맞았어요', 'border-pine bg-pine text-paper'],
    ['오답', '✕ 틀렸어요', 'border-clay bg-clay text-white'],
    ['모름', '? 모르겠어요', 'border-amber bg-amber text-white'],
  ]
  return (
    <div className="grid gap-2 rounded-lg bg-paper2/60 px-2.5 py-2.5">
      <span className="text-xs font-semibold text-ink2">
        {essay
          ? '✍️ 서술형이에요 — 공책에 답을 쓰고, 모범답안과 뜻이 같은지 보고 표시해요'
          : heavy
          ? '✍️ 식이 길어 입력 대신 자기채점이에요 — 공책에 풀고 정답과 맞춰본 뒤 표시해요'
          : '✍️ 그림·서술로 답하는 문항이에요 — 공책에 풀고 정답과 맞춰본 뒤 직접 표시해요'}
      </span>

      {!revealed ? (
        <button type="button" onClick={onReveal}
          className="w-fit rounded-lg border border-pine px-3 py-1.5 text-xs font-bold text-pine hover:bg-pine-soft">
          다 풀었어요 — {hasAnswer ? (essay ? '모범답안 보기' : '정답 확인') : '맞춰보기'}
        </button>
      ) : (
        <div className="grid gap-2">
          {hasAnswer ? (
            <div className="grid gap-1">
              <span className="text-[11px] font-semibold text-ink2">
                {essay ? '모범답안 — 표현이 달라도 뜻이 같으면 정답이에요' : '정답'}
              </span>
              <div className="rounded-lg bg-white px-2.5 py-2 text-sm leading-relaxed">
                <WbAnswer item={item} />
              </div>
            </div>
          ) : (
            <span className="text-[11px] text-ink2">
              앱에 정답이 없는 문항이에요 — 교재 뒤 <b>정답·해설</b>로 맞춰보세요.
            </span>
          )}
          <div className="flex flex-wrap gap-1.5">
            {MARKS.map(([m, label, on]) => (
              <button key={m} type="button" onClick={() => onMark(m)}
                className={`h-9 rounded-full border px-3 text-xs font-bold ${
                  mark === m ? on : 'border-line bg-white text-ink2 hover:bg-paper2'}`}>
                {label}
              </button>
            ))}
          </div>

          {/* ✍️ 내가 쓴 답 — 자기채점 문항도 **답을 남긴다** (2026-08-12 명수쌤 "답도 저장되게").
              전에는 ○/✕만 눌러서, 선생님 화면에 '몇 번을 틀렸다'만 보이고 무엇이라 썼는지는 알 수 없었다.
              강요하지 않는다(비워도 채점된다) — 틀렸을 때만 눈에 띄게 물어본다. */}
          {mark && mark !== '정답' && onAnswer && (
            <div className="grid gap-1">
              <span className="text-[11px] font-semibold text-clay">
                {mark === '오답'
                  ? <>내가 쓴 답을 <b>꼭</b> 적어주세요 — 선생님이 어디서 틀렸는지 보고 알려줍니다</>
                  : <>모르겠으면 비워도 돼요 — 어디까지 해봤는지 적으면 더 좋아요 <span className="text-ink2">(선택)</span></>}
              </span>
              <input
                id={`self-ans-${item.id}`}
                value={answer}
                onChange={e => onAnswer(e.target.value)}
                placeholder={mark === '오답' ? '내가 쓴 답 (예: 3, x=2, ②)' : '예: 3까지는 나왔어요'}
                className={`h-10 rounded-lg border bg-white px-3 text-sm outline-none focus:border-pine ${
                  mark === '오답' && !answer.trim() ? 'border-clay bg-clay/5' : 'border-line'}`}
              />
              {mark === '오답' && !answer.trim() && (
                <span className="text-[11px] font-bold text-clay">답을 적어야 채점됩니다</span>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export default function StudentWorkbooks() {
  const me = useStudentSelf()
  const { workbooks, wbItems, gradings } = useStore()
  const pv0 = usePreview()
  // 새로고침해도 열어 둔 교재로 돌아온다 (common.useStickyState)
  const [openId, setOpenId] = useStickyState<string | null>(pv0.on ? null : `${me.id}:wb-open`, null)
  const [tab, setTab] = useState<'일반교재' | '시그니처교재'>('일반교재')   // 매쓰플랫 동일 탭

  // 🧠 «영어문장 · …» 은 교재가 아니라 문장 외우기 기록 묶음이다 — 교재 목록에 빈 교재로 뜨지 않게 뺀다 (2026-11-29)
  const myBooks = useMemo(() => workbooks.filter(w => w.studentId === me.id && !isSentWorkbookName(w.name)), [workbooks, me.id])

  const rows = useMemo(() => {
    return myBooks.map(wb => {
      const items = wbItems.filter(i => i.workbookId === wb.id)
      const marks = latestMarks(gradings, me.id, wb.id)
      let graded = 0
      for (const i of items) if (marks.has(i.id)) graded++
      // 출제일: 배정 시각 기록이 없어 첫 채점일로 표시 (미채점이면 —)
      let first = ''
      for (const g of gradings) {
        if (g.studentId !== me.id || g.workbookId !== wb.id) continue
        if (!first || g.date < first) first = g.date
      }
      return { wb, total: items.length, graded, first }
    })
  }, [myBooks, wbItems, gradings, me.id])

  const open = openId ? myBooks.find(w => w.id === openId) : undefined
  if (open) return <WorkbookDetail wb={open} onBack={() => setOpenId(null)} />

  return (
    <div>
      <h1 className="mb-1 text-xl font-black">교재</h1>
      <p className="mb-4 text-sm text-ink2">교재를 열어 직접 풀고 채점할 수 있어요 — 답을 입력하면 자동으로 채점돼요.</p>

      {/* 일반교재 | 시그니처교재 탭 (매쓰플랫 동일) */}
      <div className="mb-5 flex justify-center gap-2">
        {(['일반교재', '시그니처교재'] as const).map(t => (
          <button key={t} onClick={() => setTab(t)}
            className={`rounded-lg px-5 py-2 text-sm font-bold transition ${
              tab === t ? 'bg-pine text-paper' : 'border border-line bg-white text-ink2 hover:text-ink'}`}>
            {t}
          </button>
        ))}
      </div>

      {tab === '시그니처교재' ? (
        <div className="rounded-2xl border border-dashed border-line bg-white/60 p-12 text-center text-sm text-ink2">
          📖<br />학원에서 구매한 시그니처 교재가 없어요.<br />선생님께 시그니처 교재 구매를 요청해보세요.
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line bg-white/60 p-12 text-center text-sm text-ink2">
          아직 배정된 교재가 없어요. 선생님이 교재를 배정하면 여기에 나타나요.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-line bg-white">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-ink2">
                <th className="px-4 py-2.5">출제일</th>
                <th className="py-2.5">교재명</th>
                <th className="py-2.5 pr-4">진척도</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ wb, total, graded, first }) => {
                const pct = total > 0 ? Math.round(graded / total * 100) : 0
                return (
                  <tr key={wb.id} className="border-b border-line/50 last:border-0">
                    <td className="px-4 py-3 whitespace-nowrap text-ink2">
                      {first ? dateKey(first).slice(2).replace(/-/g, '.') : '—'}
                    </td>
                    <td className="py-3 pr-3">
                      <button onClick={() => setOpenId(wb.id)} className="text-left hover:text-pine">
                        {wb.matchKey && (
                          <span className="mr-1.5 rounded bg-pine-soft px-1.5 py-0.5 text-[10px] font-bold text-pine-dark">시중교재</span>
                        )}
                        <span className="font-bold hover:underline">{wb.name}</span>
                        <span className="ml-2 text-xs text-ink2">{wb.publisher} · {wb.grade}</span>
                      </button>
                    </td>
                    <td className="py-3 pr-4">
                      <div className="flex items-center gap-2.5">
                        <div className="h-2 w-36 overflow-hidden rounded-full bg-paper2">
                          <div className="h-full rounded-full bg-pine" style={{ width: `${pct}%` }} />
                        </div>
                        <span className="w-20 whitespace-nowrap text-xs font-bold text-pine-dark">
                          {pct}% <span className="font-normal text-ink2">({graded}/{total})</span>
                        </span>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

// ── 교재 상세 — 페이지별 채점 (보기 / 직접 풀고 채점) ────────────────
function WorkbookDetail({ wb, onBack }: { wb: Workbook; onBack: () => void }) {
  const me = useStudentSelf()
  const { wbItems, gradings, upsertGrading, studentAppConfig: cfg, problems, masteries } = useStore()
  const nav = useNavigate()
  const pv = usePreview()
  const [onlyWrong, setOnlyWrong] = useState(false)
  const [pageList, setPageList] = useState(false)   // 페이지 리스트 모달
  // 새로고침해도 «채점 중이던 입력»과 쪽이 그대로 남는다 (common.useStickyState)
  const sk = pv.on ? null : `${me.id}:wb:${wb.id}`
  const [mode, setMode] = useStickyState<'view' | 'grade'>(sk && `${sk}:mode`, 'view')   // 보기 / 채점(직접 풀기)
  const [answers, setAnswers] = useStickyState<Record<string, string>>(sk && `${sk}:ans`, {})   // 채점 모드 입력값
  // 자기채점 — 그래프·작도·서술형처럼 기계 대조가 안 되는 문항을 학생이 직접 표시한 값
  const [selfMarks, setSelfMarks] = useStickyState<Record<string, Mark>>(sk && `${sk}:self`, {})
  const [revealed, setRevealed] = useState<Record<string, boolean>>({})  // 정답을 연 문항
  const [savedAt, setSavedAt] = useState('')
  // 클라우드에 아직 못 올린 상태 — 「저장됨」이라고 말하면 안 되는 경우다.
  // (데이터는 outbox 가 들고 있다가 다시 보낸다. 자세한 사정은 lib/outbox.ts 머리말)
  const [saveFailed, setSaveFailed] = useState(false)
  const [retryOpen, setRetryOpen] = useState<string | null>(null)      // 다시 풀기 인라인 입력 중인 문항
  const [retryAns, setRetryAns] = useState('')                          // 다시 풀기 입력값
  // 인강(풀이 강의) — 교재 course의 강의를 미리 로드해 문항별 유무를 바로 표시
  const [lecPick, setLecPick] = useState<{ unit: string; lectures: Lecture[] } | null>(null)
  const [lecUnits, setLecUnits] = useState<LectureUnit[] | null>(null)   // null=확인 중 · []=강의 없음
  const [video, setVideo] = useState<{ src: string; title: string } | null>(null)

  // 교재 진입 시 이 course의 개념강의를 미리 로드 (없는 과정이면 즉시 빈 배열)
  useEffect(() => {
    let alive = true
    const course = wb.course
    if (!course || !hasLectures(course)) { setLecUnits([]); return }
    setLecUnits(null)
    loadLectures(course).then(u => { if (alive) setLecUnits(u) })
    return () => { alive = false }
  }, [wb.course])

  // 문항의 단원에 맞는 강의 목록 (미리 로드된 lecUnits에서 매칭) — 없으면 빈 배열
  function lectureMatch(item: WBItem): { unit: string; lectures: Lecture[] } {
    const [unitName = '', midName = ''] = typeUnitName(item.typeId).split(' · ')
    const label = midName || unitName || wb.name
    if (!lecUnits || lecUnits.length === 0) return { unit: label, lectures: [] }
    const norm = (s: string) => s.replace(/\s/g, '')
    const u = lecUnits.find(x => norm(x.unit) === norm(unitName))
      ?? lecUnits.find(x => norm(x.unit).includes(norm(unitName)) || norm(unitName).includes(norm(x.unit)))
    if (!u) return { unit: label, lectures: [] }
    const ch = u.chapters.find(c => norm(c.name) === norm(midName))
      ?? u.chapters.find(c => norm(c.name).includes(norm(midName)) || norm(midName).includes(norm(c.name)))
    return { unit: label, lectures: ch ? ch.lectures : u.chapters.flatMap(c => c.lectures) }
  }

  const items = useMemo(
    () => wbItems.filter(i => i.workbookId === wb.id).sort((a, b) => a.page - b.page || a.no - b.no),
    [wbItems, wb.id],
  )
  // 정답표가 어느 개정 기준인지 — 개정은 교재명·학년·과정 세 군데에 흩어져 있다.
  // 🔴 이름만 보면 2015개정 116권 중 1권밖에 못 잡는다(나머지는 grade='중3-2(2015)' 에만 있다).
  const editionWarn =
    /\(2015개정\)/.test(wb.name) || /\(2015\)/.test(wb.grade ?? '') || /-2015$/.test(wb.course ?? '')
      ? '2015개정'
      : /^중3-2/.test(wb.grade ?? '') ? '22개정' : null   // 중3-2는 두 개정이 공존한다

  // 이 교재에 정답표가 사실상 없는가 — 있으면 "자동으로 채점돼요" 안내가 거짓말이 된다.
  const withAnswer = items.filter(i => {
    const a = (i.answer ?? '').trim()
    return a && a !== '.' && a !== '-'
  }).length
  const noAnswerBook = items.length > 0 && withAnswer / items.length < 0.05
  const marks = useMemo(() => latestMarks(gradings, me.id, wb.id), [gradings, me.id, wb.id])
  const pages = useMemo(() => [...new Set(items.map(i => i.page))].sort((a, b) => a - b), [items])

  // 시작 페이지 = 마지막(최신) 채점 쪽 — 채점된 문항 중 가장 최근 기록의 최대 쪽
  const [page, setPage] = useStickyState<number>(sk && `${sk}:page`, () => {
    let bestDate = ''
    let bestPage = pages[0] ?? 1
    for (const i of items) {
      const m = marks.get(i.id)
      if (!m) continue
      if (m.date > bestDate || (m.date === bestDate && i.page > bestPage)) { bestDate = m.date; bestPage = i.page }
    }
    return bestPage
  })
  // 📕 이 쪽을 채점한 기록(선생님·학생 모두)에서 **아직 정복 안 된 오답 유형** — 결과 화면에서 바로 사다리로 (2026-09-19)
  const pageWrong = useMemo(() => {
    const ids = gradings
      .filter((g) => g.studentId === me.id && g.workbookId === wb.id &&
        (g.pageFrom ?? -1) <= page && page <= (g.pageTo ?? g.pageFrom ?? -1))
      .map((g) => g.id)
    return { ids, rows: ids.length ? wrongTypesOf({ studentId: me.id, gradings, wbItems, problems, masteries, gradingIds: ids, pageRange: [page, page] }) : [] }
  }, [gradings, wbItems, problems, masteries, me.id, wb.id, page])

  const pageIdx = Math.max(0, pages.indexOf(page))
  const pageItems = items.filter(i => i.page === page)
  const shown = onlyWrong
    ? pageItems.filter(i => { const m = marks.get(i.id)?.mark; return m === '오답' || m === '모름' })
    : pageItems

  const gradedOnPage = pageItems.filter(i => marks.has(i.id)).length
  const wrongOnPage = pageItems.filter(i => { const m = marks.get(i.id)?.mark; return m === '오답' || m === '모름' }).length
  const carelessOnPage = pageItems.filter(i => marks.get(i.id)?.careless).length   // 실수(다시 풀어 맞힌) 수

  // 초등 교재는 긴 수식 자기채점 대상에서 뺀다 (lib/answers 의 isHeavyMathAnswer 주석 참고)
  const elem = levelFromCourse(wb.course) === '초등'
  // 이 페이지에서 자동채점 가능한 문항 (텍스트 정답) — 채점 모드 대상
  const gradableOnPage = pageItems.filter(i => wbGradable(i, elem))
  // 자동채점 불가 문항(그래프·작도·서술형·긴 수식) — 자기채점 대상
  const selfOnPage = pageItems.filter(i => !wbGradable(i, elem))
  // 사진에서 읽어온 답을 입력칸에 채운다 (채점은 학생이 확인한 뒤 [채점하기]로)
  const fillFromScan = (results: ScanResult[]) => setAnswers(prev => {
    const next = { ...prev }
    for (const r of results) {
      const it = gradableOnPage.find(i => String(i.label ?? i.no) === r.no)
      if (it) next[it.id] = scanValueToInput(it, r.answer)
    }
    return next
  })
  const answeredCount = gradableOnPage.filter(i => (answers[i.id] ?? '') !== '').length
  const selfCount = selfOnPage.filter(i => selfMarks[i.id]).length

  // 채점하기 — 입력한 답을 자동채점해 저장(같은 날·같은 쪽 학생 기록에 덮어쓰기)
  function submitGrade() {
    // ✍️ 틀렸다고 표시한 문항은 **내가 쓴 답이 있어야** 채점한다 (2026-08-12 명수쌤 "필수로").
    //    없으면 선생님 화면에 '몇 번 틀림'만 남아 무엇을 틀렸는지 알 수 없다.
    //    '모름'은 강요하지 않는다 — 아무것도 못 썼으니 적을 답이 없다.
    const missing = selfOnPage.filter(i => selfMarks[i.id] === '오답' && (answers[i.id] ?? '').trim() === '')
    if (missing.length > 0) {
      const nos = missing.map(i => String(i.label ?? i.no)).join(', ')
      alert(`틀렸다고 표시한 문제는 내가 쓴 답을 적어야 채점돼요.\n\n적어야 할 문제: ${nos}번`)
      document.getElementById(`self-ans-${missing[0].id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      ;(document.getElementById(`self-ans-${missing[0].id}`) as HTMLInputElement | null)?.focus()
      return
    }
    const results: GradeResult[] = gradableOnPage
      .filter(i => (answers[i.id] ?? '') !== '')
      .map(i => {
        const ans = answers[i.id]!
        const unknown = ans === '모름'
        return { itemId: i.id, studentAnswer: ans, correct: unknown ? false : autoCorrectWB(i, ans), unknown: unknown || undefined }
      })
    // 자기채점(그래프·작도·서술형) — self:true 로 자동채점과 구분해 기록
    for (const i of selfOnPage) {
      const m = selfMarks[i.id]
      if (!m) continue
      // 학생이 답을 적었으면 함께 저장한다 (관리앱 선생님 화면에 '내 답'으로 보인다)
      const typed = (answers[i.id] ?? '').trim()
      results.push({
        itemId: i.id, correct: m === '정답', unknown: m === '모름' || undefined, self: true,
        ...(typed ? { studentAnswer: typed } : {}),
      })
    }
    if (results.length === 0) return
    const today = todayKey()
    const exist = gradings.find(g =>
      g.studentId === me.id && g.workbookId === wb.id && g.by === 'student' &&
      g.pageFrom === page && g.pageTo === page && dateKey(g.date) === today)
    // 🔴 올라간 것을 확인한 뒤에만 「저장됨」이라고 말한다 — 예전에는 부르자마자 무조건 저장됐다고 했고,
    //    실패하면 학생이 푼 것이 다음 동기화에서 통째로 사라졌다.
    // 🔴 12/02 점검: 같은 날 같은 쪽을 나눠 채점하면(1~5번, 뒤에 6~10번) 뒤 것만 남고 앞 문항 기록이 사라졌다 → 앞 기록에 이어 붙인다
    const now = new Set(results.map(r => r.itemId))
    const merged = exist ? [...exist.results.filter(r => !r.itemId || !now.has(r.itemId)), ...results] : results
    void upsertGrading({
      id: exist?.id ?? uid('gr'),
      studentId: me.id, source: '교재', workbookId: wb.id, by: 'student',
      date: new Date().toISOString(), pageFrom: page, pageTo: page, results: merged,
    }).then(ok => {
      setSaveFailed(!ok)
      if (ok) setSavedAt(new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }))
    })
    setAnswers({})
    setSelfMarks({})
    setRevealed({})
    setMode('view')
    setOnlyWrong(false)
  }

  // 틀린 문제 다시 풀기 — 그 문항이 든 최신 기록을 찾아 결과를 갱신(2차 시도).
  //  · 다시 풀어 맞히면 careless=true(실수 — 아는데 틀렸던 것). 여전히 틀리면 attempts=2로 두고 강의 안내.
  function regradeOne(item: WBItem, ans: string) {
    const rec = marks.get(item.id)
    if (!rec) return
    const g = gradings.find(x => x.id === rec.gid)
    if (!g) return
    const ok = autoCorrectWB(item, ans)
    const results = g.results.map(r =>
      r.itemId === item.id
        ? { ...r, attempts: 2, retryAnswer: ans, careless: ok || undefined }
        : r)
    upsertGrading({ ...g, date: new Date().toISOString(), results })
    setRetryOpen(null); setRetryAns('')
  }

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <button onClick={() => (mode === 'grade' ? setMode('view') : onBack())}
          className="rounded-lg border border-line px-3 py-2 text-sm font-semibold hover:bg-paper2">
          {mode === 'grade' ? '← 채점 취소' : '← 교재'}
        </button>
        <div>
          <h1 className="text-lg font-black">
            {wb.matchKey && (
              <span className="mr-1.5 align-[2px] rounded bg-pine-soft px-1.5 py-0.5 text-[10px] font-bold text-pine-dark">시중교재</span>
            )}
            {wb.name}
          </h1>
          <div className="text-xs text-ink2">
            {wb.publisher} · {wb.grade} · 전체 {items.length}문항
            {mode === 'grade' ? ' — 직접 풀고 채점' : ''}
          </div>
        </div>
        <div className="grow" />
        {mode === 'view' && saveFailed && (
          <span className="text-xs font-bold text-clay">⚠ 아직 안 올라감 — 다시 보내는 중</span>
        )}
        {mode === 'view' && !saveFailed && savedAt && (
          <span className="text-xs font-bold text-pine">✓ 채점 저장됨 {savedAt}</span>
        )}
        {mode === 'view' && pageWrong.rows.length > 0 && (
          <button onClick={() => { if (!pv.on) nav(`/student/mastery?grading=${pageWrong.ids.join(',')}&p=${page}-${page}`) }}
            disabled={pv.on} title={pv.on ? PREVIEW_LOCK_TITLE : '이 쪽에서 지금 틀린 문제의 유형만 승강제로 정복합니다'}
            className="rounded-lg border-2 border-pine bg-pine-soft px-4 py-2 text-sm font-black text-pine-dark hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-60">
            🪜 이 쪽 오답 {pageWrong.rows.length}유형 바로 정복 →
          </button>
        )}
        {mode === 'view' && (
          <button onClick={() => { setMode('grade'); setAnswers({}); setOnlyWrong(false) }}
            className="rounded-lg bg-pine px-4 py-2 text-sm font-bold text-paper hover:brightness-110">
            {noAnswerBook ? '✏️ 직접 풀고 자기채점하기' : '✏️ 직접 풀고 채점하기'}
          </button>
        )}
      </div>

      {/* 🔴 개정이 다른 책으로 채점하면 "문제랑 답이 다르다"가 된다 — 실제 학생 민원(2026-07-31).
          정답표는 개정판마다 쪽·번호가 완전히 다르다(베이직쎈 3(상): 2015↔22 일치율 16.6%). */}
      {editionWarn && (
        <p className="mb-3 rounded-xl border border-clay/40 bg-red-50 px-3 py-2 text-sm font-semibold text-clay">
          ⚠️ 이 교재의 정답표는 <b>{editionWarn}</b> 기준이에요. 손에 든 책이 다른 개정판이면
          쪽·번호가 어긋나 <b>정답이 맞아도 틀리게 채점</b>돼요. 책 표지의 개정을 확인하고,
          다르면 선생님께 말해 주세요.
        </p>
      )}

      {/* 안내 문구 */}
      {mode === 'grade' ? (
        <>
          {noAnswerBook ? (
            <p className="mb-3 rounded-xl border border-amber/50 bg-amber-soft/60 px-3 py-2 text-sm text-ink">
              이 교재는 <b>앱에 정답표가 아직 없어요</b> — 자동채점이 안 돼요.
              교재 뒤 정답·해설을 보고 <b>스스로 ○/✕</b>를 표시하면 진도로 쌓여요.
            </p>
          ) : (
            <p className="mb-3 text-sm text-ink2">이 쪽 문항의 답을 입력하고 <b className="text-pine-dark">채점하기</b>를 누르면 자동으로 채점돼요. 정답은 공개되지 않아요.</p>
          )}
          <PhotoScanBar items={gradableOnPage} pageLabel={`${wb.name} ${page}쪽`} onFill={fillFromScan} />
        </>
      ) : !cfg.showAnswer ? (
        <p className="mb-3 text-sm text-ink2">채점 후 답과 해설이 비공개되어 있습니다. 선생님에게 문의해주세요.</p>
      ) : null}

      {/* 페이지 네비 + 토글 */}
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1.5">
          <button onClick={() => setPage(pages[pageIdx - 1] ?? page)} disabled={pageIdx <= 0}
            className="h-9 w-9 rounded-lg border border-line font-bold text-ink2 hover:bg-paper2 disabled:opacity-30">←</button>
          <select value={page} onChange={e => setPage(Number(e.target.value))}
            className="h-9 rounded-lg border border-line bg-white px-2 text-sm font-black text-pine-dark">
            {pages.map(p => <option key={p} value={p}>{p}P</option>)}
          </select>
          <button onClick={() => setPage(pages[pageIdx + 1] ?? page)} disabled={pageIdx >= pages.length - 1}
            className="h-9 w-9 rounded-lg border border-line font-bold text-ink2 hover:bg-paper2 disabled:opacity-30">→</button>
          <button onClick={() => setPageList(true)}
            className="h-9 rounded-lg border border-line px-2.5 text-sm font-semibold text-ink2 hover:bg-paper2">
            ≡ 페이지 리스트
          </button>
        </div>
        <span className="text-xs text-ink2">
          {mode === 'grade'
            ? <>이 쪽 채점 문항 {gradableOnPage.length} · 입력 <b className="text-pine-dark">{answeredCount}</b>{selfOnPage.length > 0 && <> · 자기채점 {selfOnPage.length} · 표시 <b className="text-pine-dark">{selfCount}</b></>}</>
            : <>이 쪽 {pageItems.length}문항 · 채점 {gradedOnPage} · 오답·모름 <b className="text-clay">{wrongOnPage}</b>{carelessOnPage > 0 && <> · 실수 <b className="text-amber">{carelessOnPage}</b></>}</>}
        </span>
        <div className="grow" />
        {mode === 'view' && (
          <label className="flex items-center gap-2 text-sm font-semibold">
            <input type="checkbox" checked={onlyWrong} onChange={e => setOnlyWrong(e.target.checked)}
              className="h-4 w-4 accent-pine" />
            오답/모르는 문제만 보기
          </label>
        )}
      </div>

      {/* ── 채점 모드: 답 입력 카드 ── */}
      {mode === 'grade' ? (
        pageItems.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-line bg-white/60 p-12 text-center text-sm text-ink2">
            이 쪽에는 문항이 없어요.
          </div>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {pageItems.map(i => {
                const gradable = wbGradable(i, elem)
                return (
                  <div key={i.id} className="overflow-hidden rounded-2xl border border-line bg-white">
                    <div className="flex items-center gap-2 bg-paper2 px-3.5 py-2 text-ink2/70">
                      <b className="text-ink">{i.label ?? i.no}번</b>
                      <span className="truncate text-[11px]">{typeName(i.typeId)}</span>
                    </div>
                    <div className="grid gap-2 p-3.5 text-sm">
                      {gradable ? (
                        <WbAnswerInput item={i} value={answers[i.id] ?? ''} level={levelFromCourse(wb.course)}
                          onChange={v => setAnswers(prev => ({ ...prev, [i.id]: v }))} />
                      ) : (
                        <SelfCheckInput item={i} mark={selfMarks[i.id]} revealed={!!revealed[i.id]} elementary={elem}
                          answer={answers[i.id] ?? ''}
                          onAnswer={v => setAnswers(prev => ({ ...prev, [i.id]: v }))}
                          onReveal={() => setRevealed(p => ({ ...p, [i.id]: true }))}
                          onMark={m => setSelfMarks(p => (p[i.id] === m
                            ? Object.fromEntries(Object.entries(p).filter(([k]) => k !== i.id))
                            : { ...p, [i.id]: m }))} />
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
            {/* 하단 채점 바 */}
            <div className="mt-4 flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-white px-5 py-4">
              <span className="text-sm text-ink2">
                채점 문항 <b className="text-ink">{gradableOnPage.length}</b> 중 <b className="text-pine-dark">{answeredCount}</b>개 입력함
                {selfOnPage.length > 0 && (
                  <> · 자기채점 <b className="text-ink">{selfOnPage.length}</b> 중 <b className="text-pine-dark">{selfCount}</b>개 표시함</>
                )}
              </span>
              <div className="grow" />
              <button onClick={() => setMode('view')}
                className="rounded-lg border border-line px-4 py-2 text-sm font-semibold text-ink2 hover:bg-paper2">취소</button>
              <button onClick={submitGrade} disabled={answeredCount + selfCount === 0}
                className="rounded-lg bg-pine px-5 py-2 text-sm font-bold text-paper hover:brightness-110 disabled:opacity-40">
                채점하기
              </button>
            </div>
          </>
        )
      ) : /* ── 보기 모드: 채점 결과 카드 ── */
      shown.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line bg-white/60 p-12 text-center text-sm text-ink2">
          {onlyWrong ? '이 쪽에는 오답·모르는 문제가 없어요 🎉' : '이 쪽에는 문항이 없어요.'}
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map(i => {
            const rec = marks.get(i.id)
            const m = rec?.mark
            const careless = !!rec?.careless
            const attempts = rec?.attempts ?? 1
            const wrongish = m === '오답' || m === '모름'
            const canRetry = wrongish && !careless && attempts < 2 && wbGradable(i, elem)
            const twiceWrong = wrongish && !careless && attempts >= 2
            const bandCls = careless ? BAND_CLASS['모름'] : m ? BAND_CLASS[m] : BAND_UNMARKED
            return (
              <div key={i.id} className="overflow-hidden rounded-2xl border border-line bg-white">
                <div className={`flex items-center gap-2 px-3.5 py-2 ${bandCls}`}>
                  <span className="text-lg font-black leading-none">{m ? MARK_ICON[m] : '·'}</span>
                  <b>{i.label ?? i.no}번</b>
                  {!m && <span className="text-[11px]">미채점</span>}
                  {careless && (
                    <span className="ml-auto rounded-full bg-white/80 px-2 py-0.5 text-[10px] font-bold text-amber">
                      ✏️ 실수 (다시 풀어 맞힘)
                    </span>
                  )}
                  {twiceWrong && (
                    <span className="ml-auto rounded-full bg-white/80 px-2 py-0.5 text-[10px] font-bold text-clay">
                      두 번 틀림
                    </span>
                  )}
                </div>
                <div className="grid gap-1.5 p-3.5 text-sm">
                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-ink2">
                    {typeName(i.typeId)}
                    {rec?.self && (
                      <span className="rounded-full bg-paper2 px-2 py-0.5 text-[10px] font-bold text-ink2">
                        ✍️ 자기채점
                      </span>
                    )}
                  </div>
                  {rec?.ans && (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-ink2">내 답 :</span>
                      <b className={m === '정답' ? 'text-pine-dark' : 'text-clay'}>
                        {rec.ans.includes('$') ? <MathText text={rec.ans} /> : rec.ans}
                      </b>
                      {careless && rec.ans && (
                        <span className="text-[11px] text-ink2">→ 다시 <b className="text-pine-dark">정답</b></span>
                      )}
                    </div>
                  )}

                  {/* 틀린 문제 다시 풀기 (재채점) */}
                  {canRetry && retryOpen !== i.id && (
                    <button onClick={() => { setRetryOpen(i.id); setRetryAns('') }}
                      className="mt-0.5 w-fit rounded-lg border border-pine px-3 py-1.5 text-xs font-bold text-pine hover:bg-pine-soft">
                      ✏️ 다시 풀기
                    </button>
                  )}
                  {canRetry && retryOpen === i.id && (
                    <div className="mt-0.5 grid gap-2 rounded-xl bg-paper2/50 p-2.5">
                      <span className="text-[11px] font-semibold text-ink2">다시 풀어서 답을 입력하세요 (맞히면 ‘실수’로 기록돼요)</span>
                      <WbAnswerInput item={i} value={retryAns} onChange={setRetryAns} level={levelFromCourse(wb.course)} />
                      <div className="flex gap-2">
                        <button onClick={() => regradeOne(i, retryAns)} disabled={retryAns === '' || retryAns === '모름'}
                          className="rounded-lg bg-pine px-3 py-1.5 text-xs font-bold text-paper disabled:opacity-40">채점</button>
                        <button onClick={() => { setRetryOpen(null); setRetryAns('') }}
                          className="rounded-lg border border-line px-3 py-1.5 text-xs font-semibold text-ink2 hover:bg-white">취소</button>
                      </div>
                    </div>
                  )}
                  {/* 두 번 틀림 → 풀이 강의 (없으면 '없음'으로 바로 표시) */}
                  {twiceWrong && (() => {
                    if (lecUnits === null)
                      return <span className="mt-0.5 text-xs text-ink2/50">📹 강의 확인 중…</span>
                    const lm = lectureMatch(i)
                    return lm.lectures.length > 0 ? (
                      <button onClick={() => setLecPick(lm)}
                        className="mt-0.5 w-fit rounded-lg bg-clay px-3 py-1.5 text-xs font-bold text-white hover:brightness-110">
                        📹 풀이 강의 다시보기
                      </button>
                    ) : (
                      <span className="mt-0.5 w-fit rounded-lg bg-paper2 px-3 py-1.5 text-xs font-bold text-ink2/60">
                        📹 풀이 강의 없음
                      </span>
                    )
                  })()}

                  {cfg.showAnswer ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-ink2">답 :</span>
                      <WbAnswer item={i} />
                    </div>
                  ) : (
                    <div className="rounded-lg bg-paper2/60 px-2.5 py-2 text-xs text-ink2">
                      🔒 정답 · 해설이 비공개 상태입니다.
                    </div>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* 페이지 리스트 모달 — 단원명 섹션별 페이지 행 (채점 완료 페이지 ✓) */}
      {pageList && (
        <PageListModal items={items} marks={marks} current={page}
          onPick={p => { setPage(p); setPageList(false) }} onClose={() => setPageList(false)} />
      )}

      {/* 풀이 강의 목록 모달 (2회 틀림 → 인강 시청) */}
      {lecPick && (
        <LecturePickModal unit={lecPick.unit} lectures={lecPick.lectures}
          onPlay={l => { setVideo({ src: l.videoUrl, title: l.title }); setLecPick(null) }}
          onClose={() => setLecPick(null)} />
      )}
      {video && <VideoModal src={video.src} title={video.title} badge="풀이 강의" onClose={() => setVideo(null)} />}
    </div>
  )
}

// ── 풀이 강의 목록 모달 — 그 문항 단원의 개념강의를 골라 재생 ──
function LecturePickModal({ unit, lectures, onPlay, onClose }: {
  unit: string; lectures: Lecture[]; onPlay: (l: Lecture) => void; onClose: () => void
}) {
  const fmt = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4" onClick={onClose}>
      <div className="max-h-[80vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-6 shadow-xl"
        onClick={e => e.stopPropagation()}>
        <div className="mb-1 flex items-start gap-3">
          <div>
            <h2 className="text-lg font-black">📹 풀이 강의</h2>
            <div className="text-xs text-ink2">{unit}</div>
          </div>
          <div className="grow" />
          <button onClick={onClose} className="rounded-lg px-2 py-0.5 text-lg text-ink2 hover:bg-paper2">✕</button>
        </div>
        {lectures.length === 0 ? (
          <div className="rounded-xl border border-dashed border-line bg-paper2/40 p-8 text-center text-sm text-ink2">
            이 단원의 풀이 강의는 아직 준비 중이에요.<br />선생님께 문의해 주세요.
          </div>
        ) : (
          <div className="mt-3 grid gap-1.5">
            {lectures.map(l => (
              <button key={l.id} onClick={() => onPlay(l)}
                className="flex items-center gap-3 rounded-xl border border-line px-3 py-2.5 text-left hover:border-pine hover:bg-pine-soft/30">
                <span className="text-lg">▶</span>
                <span className="min-w-0 grow text-sm font-semibold">{l.title}</span>
                <span className="shrink-0 text-xs tabular-nums text-ink2">{fmt(l.seconds)}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

// ── 페이지 리스트 모달 (매쓰플랫 "페이지 리스트" — 단원명 섹션 + 페이지 행 ✓) ──
function PageListModal({ items, marks, current, onPick, onClose }: {
  items: WBItem[]
  marks: Map<string, { mark: Mark; date: string }>
  current: number
  onPick: (page: number) => void
  onClose: () => void
}) {
  // 페이지 → 단원명(그 쪽 첫 문항의 대단원·중단원) 섹션으로 묶기
  const sections = useMemo(() => {
    const byPage = new Map<number, WBItem[]>()
    for (const i of items) {
      const arr = byPage.get(i.page)
      if (arr) arr.push(i); else byPage.set(i.page, [i])
    }
    const out: { unit: string; pages: { page: number; done: boolean }[] }[] = []
    for (const [page, arr] of [...byPage.entries()].sort((a, b) => a[0] - b[0])) {
      const unit = typeUnitName(arr[0].typeId) || '기타'
      const done = arr.length > 0 && arr.every(i => marks.has(i.id))
      const last = out[out.length - 1]
      if (last && last.unit === unit) last.pages.push({ page, done })
      else out.push({ unit, pages: [{ page, done }] })
    }
    return out
  }, [items, marks])

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4" onClick={onClose}>
      <div className="max-h-[80vh] w-full max-w-sm overflow-y-auto rounded-2xl bg-white p-6 shadow-xl"
        onClick={e => e.stopPropagation()}>
        <div className="mb-4 flex items-start gap-3">
          <h2 className="text-lg font-black">페이지 리스트</h2>
          <div className="grow" />
          <button onClick={onClose} className="rounded-lg px-2 py-0.5 text-lg text-ink2 hover:bg-paper2">✕</button>
        </div>
        <div className="grid gap-3">
          {sections.map((s, si) => (
            <section key={si}>
              <div className="mb-1.5 text-xs font-black text-ink2">{s.unit}</div>
              <div className="grid gap-1">
                {s.pages.map(({ page, done }) => (
                  <button key={page} onClick={() => onPick(page)}
                    className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm font-semibold hover:bg-paper2 ${
                      page === current ? 'border-pine bg-pine-soft/50 text-pine-dark' : 'border-line/70'}`}>
                    <span className="text-ink2">≡</span>
                    {done && <span className="font-black text-pine">✓</span>}
                    <span>{page}P</span>
                    <div className="grow" />
                    <span className="text-ink2">›</span>
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>
  )
}
