import type { MasteryState } from './mastery'

/** 승강제에서 «틀렸습니다»가 뜬 뒤 아직 [해설을 봤습니다]를 안 누른 문제(정밀점검 S11).
 *  예전엔 그 단추를 눌러야만 오답이 기록돼, 그냥 나가거나 새로고침하면 오답이 사라지고
 *  같은 층·같은 문제로 다시 시작해 맞힐 때까지 고를 수 있었다. */
export type PendingWrong = { pid: string; floor: number; n: number }

export function makePendingWrong(state: MasteryState, pid: string): PendingWrong {
  return { pid, floor: state.floor, n: state.servedIds.length }
}

/** 남겨 둔 오답이 지금 상태에 아직 반영 안 됐는가 — 같은 층·같은 진행 수일 때만(이미 넘어갔으면 버린다) */
export function pendingWrongApplies(p: PendingWrong | undefined | null, state: MasteryState): p is PendingWrong {
  return !!p && typeof p.pid === 'string' && p.pid !== '' && !state.mastered &&
    p.floor === state.floor && p.n === state.servedIds.length
}
