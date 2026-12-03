import MathText from './MathText'
import { engSolution, WHY_HEAD } from '../lib/engType3'

/**
 * 해설 글 — 영어 3유형(빈칸 추론·문장 삽입·함축 의미)은 «점검 줄 → 해설 → 왜 이 답» 순서로 보여 준다
 * (2026-12-01 유튜브 조사 반영). 다른 문항은 해설 그대로다. 그림 해설(http…)은 부르는 쪽이 따로 그린다.
 */
export default function SolutionText({ typeId, solution, className = 'mt-2 whitespace-pre-wrap text-xs leading-relaxed text-ink2', hideCheck = false }: {
  typeId: string; solution: string | undefined; className?: string
  /** 점검 줄을 부르는 쪽이 해설 칸 맨 위에 따로 그렸으면 true */
  hideCheck?: boolean
}) {
  const e = engSolution(typeId, solution)
  const s = hideCheck ? { ...e, check: undefined } : e
  if (!s.check && !s.why) return s.body ? <div className={className}><MathText text={s.body} /></div> : null
  return (
    <div className="mt-2" data-eng3-solution>
      {s.check && (
        <p className="rounded-lg bg-amber-soft px-2.5 py-1.5 text-xs font-bold text-amber" data-eng3-check>
          ✔ 먼저 점검 — {s.check}
        </p>
      )}
      {s.body && <div className={className}><MathText text={s.body} /></div>}
      {s.why && (
        <p className="mt-2 rounded-lg bg-pine-soft px-2.5 py-1.5 text-xs leading-relaxed text-pine-dark" data-eng3-why>
          <b>💡 {WHY_HEAD}? </b><MathText text={s.why} />
        </p>
      )}
    </div>
  )
}
