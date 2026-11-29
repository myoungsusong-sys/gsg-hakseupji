import { useMemo, useState } from 'react'
import type { Problem, Student } from '../../types'
import { useStore } from '../../lib/store'
import { dateKey } from '../../lib/dates'
import { FLOOR_NAME, type Floor } from '../../lib/mastery'
import { retryPlan, sessionsOf, dayLabelKo, paceOf, RETRY_MISS_LIMIT, type RetryItem } from '../../lib/masteryRetry'
import { useRetryProblems, KIND_LABEL, cardLine } from '../RetryRunner'
import { stripCountTag, typeName } from '../../data/curriculum'
import ProblemContent from '../ProblemContent'
import MathText from '../MathText'

/**
 * 🔁 지난 시간 틀린 문제 재확인 결과 — 선생님 «수업 › ❌ 틀린 문제» 탭 맨 위 (2026-11-29 명수쌤 지시)
 *
 * 학생이 수업을 시작하며 지난 승강제에서 틀린 문제를 다시 푼 결과를 날짜별로 보여 준다.
 *  · 다시 풀기 기록(날짜별): 몇 문제 중 몇 개 맞았나 · 문항별 ○ 맞음 / ✕ 또 틀림 / 모름 · 학생 답 · 문제 원문(펼치기)
 *  · 아직 안 푼 다시 풀기: 학생이 다음에 들어오면 풀게 될 문제 수
 *  · 선생님 설명 필요: 다시 풀기에서 RETRY_MISS_LIMIT 번 틀려 학생 앞을 더는 막지 않는 문제 — 불러서 설명해 주세요
 * 규칙·저장 형식은 lib/masteryRetry.ts.
 */

const floorName = (f: number) => FLOOR_NAME[(Math.min(4, Math.max(0, f)) as Floor)]

export default function RetryReviewPanel({ student }: { student: Student }) {
  const { masteries, masteryRetries } = useStore()
  const [today] = useState(() => dateKey(new Date()))
  const plan = useMemo(() => retryPlan(masteries, masteryRetries, student.id, today), [masteries, masteryRetries, student.id, today])
  const sessions = useMemo(() => sessionsOf(masteryRetries, student.id).reverse().slice(0, 10), [masteryRetries, student.id])
  const items = useMemo(() => [
    ...sessions.flatMap((s) => s.items),
    ...plan.needTeacher,
  ], [sessions, plan.needTeacher])
  const { byId } = useRetryProblems(items)

  if (!sessions.length && !plan.due.length && !plan.needTeacher.length) {
    return (
      <section className="mb-4 rounded-2xl border border-line bg-white p-5">
        <h2 className="text-base font-black">🔁 지난 시간 틀린 문제 다시 풀기</h2>
        <p className="mt-1 text-xs text-ink2">
          학생이 승강제에서 틀린 문제는 다음 수업에 들어오면 승강제보다 먼저 한 번 더 풀게 됩니다. 아직 다시 푼 기록이 없습니다.
        </p>
      </section>
    )
  }

  return (
    <section className="mb-4 rounded-2xl border-2 border-amber/50 bg-white p-5">
      <div className="mb-1 flex flex-wrap items-baseline gap-2">
        <h2 className="text-base font-black">🔁 {student.name} — 지난 시간 틀린 문제 재확인 결과</h2>
        {plan.due.length > 0 && (
          <span className="rounded-full bg-amber-soft px-2.5 py-1 text-xs font-black text-amber">
            아직 안 푼 다시 풀기 {plan.due.length}문제 — {cardLine(plan)}
          </span>
        )}
        {plan.pace !== 'normal' && plan.paceRate !== undefined && (
          <span className={`rounded-full px-2.5 py-1 text-xs font-black ${plan.pace === 'easier' ? 'bg-red-100 text-red-700' : 'bg-pine-soft text-pine-dark'}`}>
            지난 첫 회독 {Math.round(plan.paceRate * 100)}% — {plan.pace === 'easier' ? '쉬운 단계(기본)부터 다시 권장' : '복습 줄임(사흘·일주일)'}
          </span>
        )}
      </div>
      <p className="mb-3 text-xs text-ink2">
        승강제에서 틀린 문제를 다음 수업 시작할 때 다시 풀린 결과입니다. 또 틀린 문제는 다음 수업에 한 번 더 나오고,
        다시 풀기에서 {RETRY_MISS_LIMIT}번 틀리면 «선생님 설명 필요»로 올라옵니다.
        맞힌 문제도 하루·사흘·일주일 뒤 한 번씩 복습으로 나오고, 학생이 «헷갈렸어요»로 표시한 문제는 맞혔어도 다음 시간에 다시 나옵니다.
        첫 회독 정답률 80% 이상이면 복습을 줄이고, 40% 미만이면 쉬운 단계부터 다시 풀도록 안내합니다.
      </p>

      {plan.needTeacher.length > 0 && (
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50/60 p-3">
          <p className="mb-2 text-sm font-black text-red-700">🙋 선생님 설명 필요 — 다시 풀기에서 {RETRY_MISS_LIMIT}번 틀린 문제 {plan.needTeacher.length}개</p>
          <div className="grid gap-2">
            {plan.needTeacher.map((it) => (
              <ItemRow key={it.problemId} p={byId.get(it.problemId)} typeId={it.typeId} floor={it.floor}
                badge={<span className="rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-bold text-red-700">{it.misses}번 틀림</span>} />
            ))}
          </div>
        </div>
      )}

      <div className="grid gap-4">
        {sessions.map((s) => {
          const ok = s.items.filter((x) => x.correct).length
          const pct = s.items.length ? Math.round((ok / s.items.length) * 100) : 0
          const pv = paceOf(s.items)
          return (
            <div key={s.day}>
              <div className="mb-2 flex flex-wrap items-baseline gap-2 border-b border-line/60 pb-1">
                <b className="text-sm">{dayLabelKo(s.day)} 다시 풀기</b>
                {s.fromDay && <span className="text-xs text-ink2">{dayLabelKo(s.fromDay)} 수업에서 틀린 문제</span>}
                <span className={`ml-auto rounded-full px-2.5 py-0.5 text-xs font-black ${ok === s.items.length ? 'bg-pine-soft text-pine-dark' : 'bg-amber-soft text-amber'}`}>
                  {s.items.length}문제 중 {ok}개 맞음 · {pct}%
                </span>
                {pv.rate !== undefined && <span className="text-[11px] text-ink2">첫 회독 {Math.round(pv.rate * 100)}%</span>}
              </div>
              <div className="grid gap-2">
                {[...s.items].sort((a, b) => Number(a.correct) - Number(b.correct) || a.at.localeCompare(b.at)).map((it) => (
                  <ItemRow key={it.problemId} p={byId.get(it.problemId)} typeId={it.typeId} floor={it.floor} result={it}
                    badge={<ResultBadge it={it} />} />
                ))}
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}

function ResultBadge({ it }: { it: RetryItem }) {
  if (it.correct) return <span className="rounded-full bg-pine-soft px-2 py-0.5 text-[11px] font-bold text-pine-dark">○ 맞음</span>
  if (it.unknown) return <span className="rounded-full bg-amber-soft px-2 py-0.5 text-[11px] font-bold text-amber">모름</span>
  return <span className="rounded-full bg-clay/10 px-2 py-0.5 text-[11px] font-bold text-clay">✕ 또 틀림</span>
}

function ItemRow({ p, typeId, floor, result, badge }: {
  p?: Problem; typeId: string; floor: number; result?: RetryItem; badge: React.ReactNode
}) {
  // 또 틀린 문제는 원문을 펼쳐 둔다 — 학생을 부르기 전에 바로 볼 수 있게. 맞은 문제는 접어 둔다
  const [open, setOpen] = useState(!!result && !result.correct)
  const ans = p ? String(p.answer ?? '') : ''
  return (
    <div className="rounded-xl border border-line p-3">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {badge}
        <span className="font-bold">{stripCountTag(typeName(typeId))}</span>
        <span className="text-ink2">승강제 {floorName(floor)} 단계에서 틀림</span>
        {result?.kind && result.kind !== 'wrong' && <span className="rounded bg-paper2 px-1.5 py-0.5 text-[11px]">{KIND_LABEL[result.kind]}</span>}
        {result?.confused && <span className="rounded bg-amber-soft px-1.5 py-0.5 text-[11px] font-bold text-amber">헷갈림</span>}
        {!!result?.hints && <span className="text-[11px] text-ink2">단서 {result.hints}단계 봄</span>}
        {result?.memo && <span className="text-[11px]">✍️ «{result.memo}»</span>}
        {result && !result.correct && !result.unknown && result.answer && (
          <span className="text-ink2">· 학생 답 <b className="text-clay">{result.answer}</b></span>
        )}
        <button type="button" onClick={() => setOpen((v) => !v)} className="ml-auto text-[11px] font-bold text-pine hover:underline">
          {open ? '문제 접기' : '문제 보기'}
        </button>
      </div>
      {open && (p ? (
        <div className="mt-2 border-t border-line/40 pt-2">
          <ProblemContent p={p} />
          <div className="mt-2 rounded-lg bg-paper2 px-3 py-2 text-sm">
            정답: <b className="text-pine-dark">{/^https?:/.test(ans) ? '해설 그림 참고' : (ans ? <MathText text={ans} /> : '—')}</b>
          </div>
          {p.solution && (/^https?:/.test(p.solution)
            ? <img src={p.solution} alt="해설" loading="lazy" className="mt-2 w-full max-w-[465px]" />
            : <MathText text={p.solution} className="mt-2 block text-[13px] leading-relaxed" />)}
        </div>
      ) : <p className="mt-2 text-xs text-ink2">문제를 불러오는 중…</p>)}
    </div>
  )
}
