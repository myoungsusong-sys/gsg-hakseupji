// 🧾 해설 칸(순서 통일) · 문항 고유번호 (2026-12-02 유튜브 조사 반영)
import type { Problem } from '../../types'
import { subjectOfType } from '../../data/curriculum'
import MathText from '../MathText'
import { explainParts } from '../../lib/studyAid'
import { useEffect, useState } from 'react'
import { useStore } from '../../lib/store'
import { NOTE_MAX, cleanNote, noteOf } from '../../lib/studyHint'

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

// ✏️ «다음에 볼 점 한 줄» (2026-12-06 유튜브 조사 반영) — 틀린 문항 해설 아래. 비워도 넘어간다.
//    저장은 studyNotes 칸(키 `학생id|문항id`)에만. 승강제·재확인·회독·채점 기록은 안 건드린다.
export function NoteLine({ studentId, problemId, disabled = false }: { studentId: string; problemId: string; disabled?: boolean }) {
  const { studyNotes, saveStudyNote } = useStore()
  const saved = noteOf(studyNotes, studentId, problemId)
  const [draft, setDraft] = useState(saved)
  const [touched, setTouched] = useState(false)
  const [msg, setMsg] = useState('')
  // 클라우드 저장분이 늦게 오면 손대기 전 칸을 그 값으로 맞춘다(12/06 제미나이 검수)
  useEffect(() => { if (!touched) setDraft(saved) }, [saved, touched])
  const dirty = (cleanNote(draft) ?? '') !== saved
  return (
    <div className="grid gap-1 rounded-xl border border-amber/40 bg-amber-soft/40 px-3 py-2" data-note-line={problemId}>
      <label className="text-[11px] font-bold text-ink2" htmlFor={`note-${problemId}`}>✏️ 다음에 볼 점 한 줄 <span className="font-normal">(비워도 돼요 · {NOTE_MAX}자까지)</span></label>
      <div className="flex gap-1.5">
        <input id={`note-${problemId}`} value={draft} maxLength={NOTE_MAX} disabled={disabled} data-note-input
          onChange={(e) => { setDraft(e.target.value); setTouched(true); setMsg('') }}
          placeholder="예: 부호 바뀌는 곳에 동그라미 치기"
          className="min-h-[44px] min-w-0 grow rounded-lg border border-line bg-white px-2 py-1 text-xs" />
        <button type="button" disabled={disabled || !dirty} data-note-save
          onClick={() => { saveStudyNote(studentId, problemId, draft); setMsg(cleanNote(draft) ? '저장했어요' : '지웠어요') }}
          className="min-h-[44px] min-w-[44px] shrink-0 rounded-lg bg-amber px-2.5 py-1 text-xs font-bold text-white disabled:opacity-40">저장</button>
      </div>
      {(msg || (saved && !dirty)) && <span className="text-[10px] text-ink2" data-note-saved>{msg || '저장됨'} · «틀린 것만 다시 풀기» 때 문제 위에 보여 줘요</span>}
    </div>
  )
}

/** 다시 풀 때 문제 위 한 줄 — 정답·해설 없이 지난번 쓴 점만 */
export function LastNote({ studentId, problemId }: { studentId: string; problemId: string }) {
  const { studyNotes } = useStore()
  const n = noteOf(studyNotes, studentId, problemId)
  if (!n) return null
  return <p className="mb-2 rounded-lg bg-amber-soft px-3 py-1.5 text-xs font-bold text-amber" data-last-note>📝 지난번에 적은 점: {n}</p>
}
