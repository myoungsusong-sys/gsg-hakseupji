import { useEffect, useState } from 'react'
import MasteryPage from '../MasteryPage'
import RetryRunner, { useRetryPlan } from '../../components/RetryRunner'
import type { RetryDueItem } from '../../lib/masteryRetry'
import { useStore } from '../../lib/store'
import { useStudentSelf } from './common'

// 학생 화면의 유형 마스터 — 진행상태를 **그 학생 이름으로** 저장해야 기기를 바꿔도 이어진다
//
// 🔁 2026-11-29 명수쌤 «유형정복을 했어도 틀린문제들 … 다음수업시간 시작할때 다시 풀어서 한번더 이해도를 확인» —
//    지난 승강제 날 틀린 문제가 남아 있으면 **오늘 사다리보다 먼저** 그것부터 다시 푼다(lib/masteryRetry.ts).
//    다 풀면 결과를 보여 주고 오늘 승강제로 넘어간다. 오늘 이미 다 풀었으면 곧바로 승강제다.
export default function StudentMastery() {
  const me = useStudentSelf()
  const { synced } = useStore()
  const plan = useRetryPlan(me.id)
  const [run, setRun] = useState<{ items: RetryDueItem[]; fromDay: string; easier: boolean } | null>(null)
  const [passed, setPassed] = useState(false)
  // 클라우드에서 기록이 다 온 뒤에 한 번만 정한다 — 풀던 사다리 화면 위로 갑자기 끼어들지 않게.
  // 인터넷이 느려 첫 읽기가 오래 걸려도 8초 뒤에는 이 기기에 있는 기록으로 정한다(학생을 붙잡아 두지 않는다)
  const [waited, setWaited] = useState(false)
  useEffect(() => { const t = setTimeout(() => setWaited(true), 8_000); return () => clearTimeout(t) }, [])
  useEffect(() => {
    if (!(synced || waited) || run || passed) return
    if (plan.due.length) setRun({ items: plan.due, fromDay: plan.fromDay, easier: plan.pace === 'easier' })
    else setPassed(true)
  }, [synced, waited, plan, run, passed])

  if (!passed && !run) return <div className="py-10 text-center text-sm text-ink2">불러오는 중…</div>
  if (run && !passed) {
    return <RetryRunner studentId={me.id} items={run.items} fromDay={run.fromDay} easier={run.easier} onFinish={() => setPassed(true)} />
  }
  return <MasteryPage studentId={me.id} />
}
