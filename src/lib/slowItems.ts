// ⏱ «오래 걸린 문제» — 결과지에서 문제당 걸린 시간과 가장 오래 고민한 문항 1~2개를 골라 준다.
// (유튜브 조사 반영 2026-12-01 «써밋온 빈칸 채우기·교재»: 학생이 스스로 표시하지 않아도
//  망설인 문제를 드러내 «헷갈린 문제» 표시 후보로 제안한다.)
//
// 고르는 규칙(한곳에서만 정한다 — 다시 풀기 결과지·학습지 결과지가 같이 쓴다):
//  ① 걸린 시간이 기록된 문항(sec > 0)만 센다. 기록된 문항이 2개 미만이면 고르지 않는다(비교할 평균이 없다).
//  ② 평균 = 기록된 문항 시간의 평균(반올림).
//  ③ 후보 = SLOW_MIN_SEC(30초) 이상이면서 평균의 SLOW_RATIO(1.5)배 이상인 문항.
//  ④ 후보 중 오래 걸린 순서로 최대 SLOW_MAX(2)개. 시간이 같으면 앞 번호 먼저.
export const SLOW_MIN_SEC = 30
export const SLOW_RATIO = 1.5
export const SLOW_MAX = 2
export const SLOW_MSG = '이 문제에서 오래 멈췄어요. 다음에 다시 풀어 보시기 바랍니다.'

export type Timed<K> = { key: K; sec?: number }

export function slowPicks<K>(items: Timed<K>[]): { avg: number; timed: number; picks: { key: K; sec: number }[] } {
  const rows = items
    .map((x, i) => ({ key: x.key, sec: Math.round(Number(x.sec) || 0), i }))
    .filter((x) => x.sec > 0)
  if (rows.length < 2) return { avg: rows[0]?.sec ?? 0, timed: rows.length, picks: [] }
  const avg = Math.round(rows.reduce((a, x) => a + x.sec, 0) / rows.length)
  const picks = rows
    .filter((x) => x.sec >= SLOW_MIN_SEC && x.sec >= avg * SLOW_RATIO)
    .sort((a, b) => b.sec - a.sec || a.i - b.i)
    .slice(0, SLOW_MAX)
    .map(({ key, sec }) => ({ key, sec }))
  return { avg, timed: rows.length, picks }
}

/** 125 → «2분 5초», 40 → «40초» */
export function secLabel(sec: number): string {
  const s = Math.max(0, Math.round(sec))
  const m = Math.floor(s / 60)
  return m ? `${m}분${s % 60 ? ` ${s % 60}초` : ''}` : `${s}초`
}

/** 문항 화면이 열린(답 칸이 풀린) 시각부터 채점까지 — 한 시간 넘게 켜 둔 것은 한 시간으로 자른다 */
export function elapsedSec(fromMs: number, toMs: number): number | undefined {
  if (!(fromMs > 0) || !(toMs >= fromMs)) return undefined
  return Math.min(3600, Math.max(1, Math.round((toMs - fromMs) / 1000)))
}
