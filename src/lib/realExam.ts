/**
 * ⏱ 실전 모드 기록 (2026-11-23 유튜브 조사 반영 · 근거 영상 2편: «시간을 재고 답을 가린 채 풀기»)
 *
 * 🔴 기존 채점 기록(hj_gradings)·승강제(masteries)는 **건드리지 않는다.** 실전 모드는 연습용 별도 모드라
 *    이 기기 localStorage 의 `real-exam:<학생>:<학습지>` 한 칸에만 적는다(새로고침해도 시계·답·이탈이 이어진다).
 */
export const REAL_MINUTES = [40, 50, 65, 80, 100] as const
export const REAL_DEFAULT_MIN = 65
export const RETRY_MIN = 30

export interface RealRound {
  kind: '본시험' | '다시풀기'
  ids: string[]                      // 이 판에서 푸는 문항
  minutes: number
  startedAt: number                  // ms — 기기에 못 박아 새로고침해도 시계가 이어진다
  endedAt?: number                   // 제출(또는 시간 끝 잠금 뒤 채점)한 때
  locked?: boolean                   // 시간이 끝나 답 고치기·제출이 잠김
  answers: Record<string, string>
  leaves: number                     // 화면 이탈(다른 앱·탭·창으로 나감) 횟수
  results?: Record<string, boolean | null>   // null = 기계 채점 불가(선생님 확인)
}
export interface RealRecord {
  feedback: boolean                  // 풀이 중 «맞음·틀림만» 알려 주기
  rounds: RealRound[]
}

export const realKey = (studentId: string, wsId: string) => `real-exam:${studentId}:${wsId}`

export function readReal(studentId: string, wsId: string): RealRecord | null {
  try {
    const o = JSON.parse(localStorage.getItem(realKey(studentId, wsId)) ?? 'null') as RealRecord | null
    return o && Array.isArray(o.rounds) ? o : null
  } catch { return null }
}
export function writeReal(studentId: string, wsId: string, r: RealRecord | null): void {
  try {
    if (r) localStorage.setItem(realKey(studentId, wsId), JSON.stringify(r))
    else localStorage.removeItem(realKey(studentId, wsId))
  } catch { /* 저장 못 해도 화면은 계속 */ }
}

export const leftSecOf = (r: RealRound, now = Date.now()) =>
  Math.max(0, Math.ceil((r.startedAt + r.minutes * 60_000 - now) / 1000))

/** 결과지 한 줄 — «이탈 n회» */
export const leaveLine = (rec: RealRecord) => {
  const n = rec.rounds.reduce((a, r) => a + (r.leaves || 0), 0)
  return `이탈 ${n}회`
}
