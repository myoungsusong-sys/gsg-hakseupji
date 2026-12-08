import { useMemo, useState } from 'react'
import MathText from './MathText'
import { buildBlankSheet, gradeBlank, blankClosing, type BlankSheet, type BlankLine } from '../lib/blankTest'

/**
 * 📝 백지 시험 — 유형 마스터 안의 «백지로 외워 보기» (2026-11-23 유튜브 조사 반영)
 *
 * 개념·공식 줄의 숫자와 식을 가리고 학생이 빈칸에 직접 적는다 → «채점하기» → 칸마다 ○✗ + 모범답안.
 * 승강제 사다리·기록(masteries)과는 따로 돈다 — 여기서 맞히거나 틀려도 층이 바뀌지 않는다.
 * 마지막 결과만 이 기기에 남겨(`blank-test:<학생>:<유형>`) 다음에 열면 «지난번 N칸 중 M칸»을 보여 준다.
 */
export default function BlankTest({ typeId, typeName, studentId, onClose, onPrint }: {
  typeId: string; typeName: string; studentId: string
  onClose: () => void; onPrint?: () => void
}) {
  const sheet = useMemo(() => buildBlankSheet(typeId), [typeId])
  const [vals, setVals] = useState<string[]>(() => sheet.items.map(() => ''))
  const [graded, setGraded] = useState<boolean[] | null>(null)
  const key = `blank-test:${studentId}:${typeId}`
  const [prev] = useState<{ right: number; total: number; at: string } | null>(() => {
    try { return JSON.parse(localStorage.getItem(key) ?? 'null') } catch { return null }
  })

  const grade = () => {
    const g = sheet.items.map((it) => gradeBlank(it, vals[it.i]))
    setGraded(g)
    const right = g.filter(Boolean).length
    try { localStorage.setItem(key, JSON.stringify({ right, total: g.length, at: new Date().toISOString() })) } catch { /* 저장 못 해도 채점은 보여 준다 */ }
  }
  const retry = () => { setVals(sheet.items.map(() => '')); setGraded(null) }
  const right = graded?.filter(Boolean).length ?? 0
  const filled = vals.filter((v) => v.trim()).length

  return (
    <div className="rounded-2xl border border-line bg-white p-5" data-testid="blank-test">
      <div className="mb-3 flex items-center gap-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-black">📝 백지로 외워 보기 · {typeName}</p>
          <p className="text-[11px] text-ink2">개념 정리에서 숫자와 식만 가렸어요. 보지 말고 빈칸 채우기 — 다 적으면 «채점하기».</p>
        </div>
        {onPrint && (
          <button type="button" onClick={onPrint} title="왼쪽 모범답안 · 오른쪽 빈칸 따라쓰기 양식"
            className="ml-auto shrink-0 rounded-lg border border-line px-2.5 py-1 text-xs font-bold text-ink2 hover:bg-paper2">
            🖨 백지 양식 출력
          </button>
        )}
        <button type="button" onClick={onClose} aria-label="닫기"
          className={`${onPrint ? '' : 'ml-auto '}rounded-lg px-2 py-1 text-ink2 hover:bg-paper2`}>✕</button>
      </div>

      {!sheet.items.length ? (
        <div className="py-8 text-center text-sm text-ink2">
          이 유형은 백지로 외울 개념 정리(숫자·식)가 아직 없습니다.
          <button type="button" onClick={onClose}
            className="mt-3 block w-full rounded-lg bg-pine py-2.5 text-sm font-bold text-paper">문제 풀기로 돌아가기</button>
        </div>
      ) : (
        <>
          {prev && !graded && (
            <p className="mb-2 text-[11px] text-ink2">지난번 백지 시험: {prev.total}칸 중 {prev.right}칸</p>
          )}
          <ol className="space-y-2">
            {sheet.lines.map((ln, li) => (
              <li key={li} className="rounded-xl border border-line bg-paper2/40 p-3 text-[15px] leading-loose">
                <LineView line={ln} vals={vals} graded={graded}
                  onType={(i, v) => setVals((a) => { const n = [...a]; n[i] = v; return n })} sheet={sheet} />
              </li>
            ))}
          </ol>

          {!graded ? (
            <button type="button" onClick={grade} disabled={!filled}
              className="mt-4 w-full rounded-lg bg-pine py-2.5 text-sm font-bold text-paper hover:bg-pine-dark disabled:opacity-40">
              채점하기 <span className="font-normal opacity-80">({filled}/{sheet.items.length}칸 적음)</span>
            </button>
          ) : (
            <div className="mt-4 rounded-xl border border-pine bg-pine-soft/60 p-4" data-testid="blank-result">
              <p className="text-base font-black text-pine-dark">📝 백지 시험 결과 — {sheet.items.length}칸 중 {right}칸 맞음</p>
              <p className="mt-1 text-sm text-ink">{blankClosing(right, sheet.items.length)}</p>
              <div className="mt-3 flex gap-2">
                <button type="button" onClick={retry}
                  className="flex-1 rounded-lg border border-pine py-2 text-sm font-bold text-pine hover:bg-white">다시 백지로</button>
                <button type="button" onClick={onClose}
                  className="flex-1 rounded-lg bg-pine py-2 text-sm font-bold text-paper">문제 풀기로</button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}

function LineView({ line, vals, graded, onType, sheet }: {
  line: BlankLine; vals: string[]; graded: boolean[] | null; sheet: BlankSheet
  onType: (i: number, v: string) => void
}) {
  return (
    <>
      {line.parts.map((p, k) => {
        if (p.t === 'text') return <MathText key={k} text={p.s} />
        const ok = graded?.[p.i]
        const ans = sheet.items[p.i].answer
        return (
          <span key={k} className="mx-0.5 inline-flex flex-col align-middle">
            <input value={vals[p.i]} onChange={(e) => onType(p.i, e.target.value)} disabled={!!graded}
              aria-label={`빈칸 ${p.i + 1}`} data-blank={p.i}
              placeholder={p.math ? '식' : '수'}
              className={`rounded border px-1.5 py-0.5 text-center text-sm ${p.math ? 'w-32' : 'w-14'} ${
                graded ? (ok ? 'border-pine bg-pine-soft text-pine-dark' : 'border-red-400 bg-red-50 text-red-700') : 'border-ink2/40 bg-white'}`} />
            {graded && (
              <span className={`text-[11px] font-bold ${ok ? 'text-pine-dark' : 'text-red-600'}`}>
                {ok ? '○' : <>✗ <MathText text={p.math ? `$${ans}$` : ans} /></>}
              </span>
            )}
          </span>
        )
      })}
    </>
  )
}
