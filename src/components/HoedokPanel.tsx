import { useMemo, useState } from 'react'
import { useStore } from '../lib/store'
import { FLOOR_NAME, type Floor } from '../lib/mastery'
import { HOEDOK_PASS, canSkip, hoedokRows, problemNo, wrongOnly, type HoedokRow } from '../lib/hoedok'
import type { RetryDueItem } from '../lib/masteryRetry'
import { stripCountTag, typeName } from '../data/curriculum'
import RetryRunner from './RetryRunner'

/** 그 학생의 문항별 회독 — typeId 를 주면 그 유형만 */
export function useHoedok(studentId: string, typeId?: string): HoedokRow[] {
  const { masteries, masteryRetries, masteryHoedok } = useStore()
  return useMemo(
    () => (studentId && studentId !== 'me' ? hoedokRows(masteries, masteryRetries, masteryHoedok, studentId, typeId) : []),
    [masteries, masteryRetries, masteryHoedok, studentId, typeId],
  )
}

/**
 * 📒 문항별 풀이 기록 — 회독 칸(맞힘/푼 횟수)·문항번호·«🔁 틀린 것만 다시 풀기» (2026-12-01 유튜브 조사 반영)
 *
 * 승강제 풀기 화면 아래(그 유형 문항만)·결과 화면·정복할 유형 목록 아래(전체)에 같은 칸이 뜬다.
 * 여기서 다시 푼 결과는 회독 칸(masteryHoedok)에만 쌓인다 — 승강제 층·연속 정답·다음 수업 다시 풀기는 그대로다.
 */
export default function HoedokPanel({ studentId, typeId, title = '📒 문항별 풀이 기록', disabled = false, disabledTitle }: {
  studentId: string
  /** 주면 그 유형 문항만 */
  typeId?: string
  title?: string
  /** 선생님 학생앱 미리보기 — 보기만 */
  disabled?: boolean
  disabledTitle?: string
}) {
  const { saveHoedok } = useStore()
  const rows = useHoedok(studentId, typeId)
  const wrong = useMemo(() => wrongOnly(rows), [rows])
  const byId = useMemo(() => new Map(rows.map((r) => [r.problemId, r])), [rows])
  const [open, setOpen] = useState(false)
  const [run, setRun] = useState<RetryDueItem[] | null>(null)
  if (!rows.length) return null
  const okAll = rows.filter((r) => r.lastOk).length
  const shown = open ? rows : rows.slice(0, 5)

  return (
    <section className="mt-4 rounded-2xl border border-line bg-white p-4" data-hoedok-panel>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-black">{title}</h3>
        <span className="text-xs text-ink2">푼 문항 {rows.length}개 · 마지막에 맞힌 것 {okAll}개 · 틀린 것 {rows.length - okAll}개</span>
        <button type="button" disabled={!wrong.length || disabled} title={disabled ? disabledTitle : undefined} data-hoedok-retry
          onClick={() => setRun(wrong.map((r) => ({ problemId: r.problemId, typeId: r.typeId, floor: r.floor, wrongAt: r.lastAt, misses: 0 })))}
          className="ml-auto min-h-[44px] rounded-xl bg-amber px-3 py-1.5 text-xs font-black text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40">
          🔁 틀린 것만 다시 풀기{wrong.length ? ` (${wrong.length}문제)` : ''}
        </button>
      </div>
      <p className="mt-1 text-[11px] text-ink2">
        회독 = 맞힌 횟수/푼 횟수. 같은 문제를 {HOEDOK_PASS}번 맞히면 넘어가도 됩니다. 다시 풀어도 승강제 단계는 바뀌지 않아요.
      </p>
      <ul className="mt-2 divide-y divide-line text-xs">
        {shown.map((r) => (
          <li key={r.problemId} className="flex flex-wrap items-center gap-2 py-1.5" data-hoedok-row={r.problemId}>
            <span className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-black ${r.lastOk ? 'bg-pine-soft text-pine-dark' : 'bg-red-100 text-clay'}`}>{r.lastOk ? '○' : '✕'}</span>
            <span className="font-mono text-[11px] text-ink">{problemNo(r.problemId)}</span>
            {!typeId && r.typeId && <span className="max-w-[14rem] truncate text-ink2">{stripCountTag(typeName(r.typeId))}</span>}
            <span className="text-ink2">{FLOOR_NAME[(Math.min(4, Math.max(0, r.floor)) as Floor)]}</span>
            <span className="ml-auto rounded bg-paper2 px-2 py-0.5 font-bold tabular-nums" data-hoedok-count>회독 {r.ok}/{r.n}</span>
            {canSkip(r) && <span className="rounded bg-pine-soft px-2 py-0.5 font-bold text-pine-dark" data-hoedok-pass>이 문제는 넘어가도 됩니다</span>}
          </li>
        ))}
      </ul>
      {rows.length > 5 && (
        <button type="button" onClick={() => setOpen((v) => !v)} className="mt-1 text-[11px] font-bold text-ink2 underline-offset-2 hover:underline">
          {open ? '접기' : `나머지 ${rows.length - 5}개 더 보기`}
        </button>
      )}

      {run && (
        <div className="fixed inset-0 z-50 overflow-auto bg-black/40 p-3 sm:p-6" data-hoedok-run>
          <div className="mx-auto max-w-3xl">
            <div className="mb-2 flex justify-end">
              <button type="button" onClick={() => setRun(null)} className="min-h-[44px] min-w-[44px] rounded-lg bg-white px-3 py-1.5 text-xs font-bold text-ink2 shadow">✕ 닫기</button>
            </div>
            <RetryRunner studentId={studentId} items={run} fromDay="" finishLabel="풀이 기록으로 돌아가기"
              onFinish={() => setRun(null)}
              hoedok={{
                rowOf: (pid) => byId.get(pid),
                onRecord: (it, correct) => saveHoedok(studentId, it.problemId, it.typeId, it.floor, correct),
              }} />
          </div>
        </div>
      )}
    </section>
  )
}
