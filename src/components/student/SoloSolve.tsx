import { useState } from 'react'
import type { Problem } from '../../types'
import ProblemContent from '../ProblemContent'
import MathText from '../MathText'
import MathAnswerField, { levelFromCourse } from './MathAnswerField'
import { answerParts, joinAnswerParts, joinPlainParts, plainAnswerParts } from '../../lib/answers'
import { answerUnit } from '../../lib/mathAnswer'
import { autoCorrect, choiceAnswerCount, isImgAnswer, isSelfGraded, toggleChoice } from './AnswerInput'

/**
 * 🧍 혼자 풀기 — 힌트·해설 없이 같은 유형 1문제 (2026-11-23 유튜브 조사 반영)
 * «혼자 다시 풀어 보기»(오답 직후)와 «재확인»(1·3·7일 뒤)이 같이 쓴다.
 * 결과는 숙제 정답률·층 오르내림과 따로 기록된다(부르는 쪽이 solo 칸에 쌓는다).
 * 풀이 중에는 정답·해설을 절대 보여 주지 않는다. 채점이 끝나면 맞았는지만 알려 준다 —
 * 틀렸을 때의 정답은 «다음»으로 넘어가기 직전에 한 번 보여 준다(자동 채점이 안 되는 문항은 스스로 대조).
 */
export default function SoloSolve({ p, course, onDone, doneLabel = '다음' }: {
  p: Problem
  course?: string
  /** 풀이를 마치고 «다음»을 눌렀을 때 — 맞았는지 */
  onDone: (correct: boolean) => void
  doneLabel?: string
}) {
  const [picked, setPicked] = useState<number | null>(null)
  const [sel, setSel] = useState('')
  const [input, setInput] = useState('')
  const [partVals, setPartVals] = useState<string[]>([])
  const [judged, setJudged] = useState<boolean | null>(null)
  const [showSelf, setShowSelf] = useState(false)

  const isChoice = p.kind === '객관식' || !!p.choices
  const multi = isChoice && choiceAnswerCount(p.answer) > 1
  const labeled = !isChoice ? answerParts(p.answer) : null
  const plain = !isChoice && !labeled ? plainAnswerParts(p.answer) : null
  const nParts = labeled?.length ?? plain?.length ?? 0
  const joined = labeled ? joinAnswerParts(partVals, p.answer) : plain ? joinPlainParts(partVals) : ''
  const kp = levelFromCourse(course)
  const unit = !isChoice && nParts === 0 ? answerUnit(p.answer) : null
  const self = isSelfGraded(p)

  const judge = (a: string) => { if (judged === null) setJudged(autoCorrect(p, a)) }

  return (
    <div>
      <div className="rounded-xl border border-line p-4">
        <ProblemContent p={p} hideChoices />
        {isChoice && (
          <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2">
            {(p.choices ?? ['', '', '', '', '']).map((c, i) => (
              <button key={i} type="button" disabled={judged !== null}
                onClick={() => { if (multi) setSel((v) => toggleChoice(v, '①②③④⑤'[i])); else { setPicked(i); judge('①②③④⑤'[i]) } }}
                className={`rounded-lg border px-3 py-1.5 text-sm ${
                  (multi ? sel.split(',').includes('①②③④⑤'[i]) : picked === i) ? 'border-pine bg-pine-soft font-bold' : 'border-line hover:bg-paper2'}`}>
                {'①②③④⑤'[i]}{c ? <> <MathText text={c} /></> : null}
              </button>
            ))}
          </div>
        )}
      </div>

      {multi && judged === null && (
        <div className="mt-3 flex items-center gap-2">
          <span className="text-xs text-ink2">정답이 여러 개예요 — 번호를 모두 고른 뒤 제출해요</span>
          <button type="button" disabled={!sel} onClick={() => judge(sel)}
            className="ml-auto rounded-lg bg-pine px-5 py-2 text-sm font-bold text-paper disabled:opacity-40">제출</button>
        </div>
      )}

      {judged === null && !isChoice && !self && nParts > 0 && (
        <form className="mt-3 flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (joined) judge(joined) }}>
          <div className="grid flex-1 gap-1.5">
            <span className="text-[11px] text-ink2">답이 {nParts}개예요 — 칸마다 하나씩</span>
            {Array.from({ length: nParts }, (_, k) => (
              <div key={k} className="flex items-start gap-2">
                {labeled && <span className="mt-2 w-8 shrink-0 text-sm font-bold text-ink2">({labeled[k].label})</span>}
                <MathAnswerField value={partVals[k] ?? ''} level={kp} width="w-40" placeholder={`답 ${k + 1}`} defaultOpen={k === 0}
                  onChange={(v) => setPartVals((pv) => { const n = [...pv]; n[k] = v; return n })}
                  onSubmit={() => { if (joined) judge(joined) }} />
              </div>
            ))}
          </div>
          <button type="submit" disabled={!joined} className="rounded-lg bg-pine px-5 py-2.5 text-sm font-bold text-paper disabled:opacity-40">제출</button>
        </form>
      )}
      {judged === null && !isChoice && !self && nParts === 0 && (
        <form className="mt-3" onSubmit={(e) => { e.preventDefault(); if (input.trim()) judge(input) }}>
          <div className="flex flex-wrap items-start gap-2">
            <MathAnswerField value={input} onChange={setInput} level={kp} width="w-44" defaultOpen
              hideUnits={!!unit} placeholder={unit ? '숫자만' : '답 입력'} onSubmit={() => { if (input.trim()) judge(input) }} />
            {unit && <span className="mt-2 text-sm font-bold text-ink">{unit.label}</span>}
            <button type="submit" disabled={!input.trim()} className="mt-0.5 rounded-lg bg-pine px-5 py-2.5 text-sm font-bold text-paper disabled:opacity-40">제출</button>
          </div>
        </form>
      )}

      {/* 정답이 그림으로만 있는 문항 — 풀고 난 뒤 «스스로 대조». 풀기 전에는 정답을 가린다 */}
      {judged === null && !isChoice && self && (
        !showSelf ? (
          <button type="button" onClick={() => setShowSelf(true)}
            className="mt-3 w-full rounded-lg border border-pine py-2.5 text-sm font-bold text-pine hover:bg-pine-soft">
            다 풀었어요 — 내 풀이 확인하기
          </button>
        ) : (
          <div className="mt-3 rounded-xl border border-line bg-paper2/40 p-3">
            <p className="text-xs text-ink2">정답과 내 풀이를 비교해 솔직하게 눌러 주세요.</p>
            {isImgAnswer(String(p.answer ?? ''))
              ? <img src={String(p.answer)} alt="정답" className="mt-2 max-h-16" />
              : <div className="mt-2 whitespace-pre-wrap rounded-lg bg-white p-2 text-sm font-bold">{String(p.answer)}</div>}
            <div className="mt-3 flex gap-2">
              <button type="button" onClick={() => setJudged(true)} className="flex-1 rounded-lg bg-pine py-2.5 text-sm font-bold text-paper">맞았어요</button>
              <button type="button" onClick={() => setJudged(false)} className="flex-1 rounded-lg border border-amber py-2.5 text-sm font-bold text-amber">틀렸어요</button>
            </div>
          </div>
        )
      )}

      {judged !== null && (
        <div className={`mt-3 rounded-xl border p-3 ${judged ? 'border-pine bg-pine-soft/50' : 'border-clay/40 bg-red-50/60'}`}>
          <p className={`text-sm font-bold ${judged ? 'text-pine-dark' : 'text-clay'}`}>
            {judged ? '○ 혼자 풀어서 맞혔어요' : '✕ 이번엔 틀렸어요'}
          </p>
          {!judged && !self && (
            <div className="mt-1 text-sm"><b>정답</b> <MathText text={String(p.answer ?? '')} /></div>
          )}
          <button type="button" onClick={() => onDone(judged)}
            className="mt-3 w-full rounded-lg bg-pine py-2.5 text-sm font-bold text-paper hover:bg-pine-dark">{doneLabel}</button>
        </div>
      )}
    </div>
  )
}
