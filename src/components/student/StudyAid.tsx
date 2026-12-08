// 🧾 해설 칸(순서 통일) · 문항 고유번호 (2026-12-02 유튜브 조사 반영)
import type { Problem } from '../../types'
import { subjectOfType } from '../../data/curriculum'
import MathText from '../MathText'
import { explainParts } from '../../lib/studyAid'

/** 문항 고유번호 — 결과·이어서 풀기를 이 번호로 잇는다 */
export function PidTag({ id }: { id: string }) {
  return <span title="문항 고유번호" className="rounded bg-paper2 px-1.5 py-0.5 font-mono text-[10px] text-ink2">#{id}</span>
}

/** 해설 칸 — 정답 번호 → 보기별 사유 → 근거 낱말·공식 → 계산 과정(수학·과학만, 펼침). 비어 있는 칸은 그리지 않는다 */
export function ExplainBlock({ p, hideAnswer = false }: { p: Problem; hideAnswer?: boolean }) {
  const parts = explainParts(p, subjectOfType(p.typeId), hideAnswer)
  if (!parts.length) return null
  return (
    <div className="grid gap-1.5 text-xs leading-relaxed" data-explain="1">
      {parts.map((x) => x.key === '계산' ? (
        <details key={x.key} className="rounded border border-line/70 bg-white px-2 py-1" data-explain-part={x.key}>
          <summary className="cursor-pointer font-bold text-ink2">{x.title} 펼치기 ({x.lines.length}단계)</summary>
          <ol className="mt-1 list-decimal pl-5">{x.lines.map((t, i) => <li key={i}><MathText text={t} /></li>)}</ol>
        </details>
      ) : (
        <div key={x.key} data-explain-part={x.key}>
          <b className="mr-1 text-ink2">{x.title}</b>
          {x.lines.length === 1 ? <MathText text={x.lines[0]} /> : x.lines.map((t, i) => <div key={i} className="pl-2"><MathText text={t} /></div>)}
        </div>
      ))}
    </div>
  )
}
