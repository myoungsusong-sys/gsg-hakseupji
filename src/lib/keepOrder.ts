// 정밀점검 T7: 원래 순서(order)를 기준으로 빠진 것(missing)을 제자리에 끼운다.
//   cur 에 이미 있는 건 건너뛰고, cur 안에서 순서가 바뀐 것(선생님이 옮긴 것)은 그대로 둔다.
export function insertByOrder<T>(cur: T[], missing: T[], key: (x: T) => string, order: string[]): T[] {
  const pos = new Map(order.map((k, i) => [k, i]))
  const out = [...cur]
  const have = new Set(cur.map(key))
  for (const m of missing) {
    const k = key(m)
    if (have.has(k)) continue
    const want = pos.get(k) ?? Infinity
    let at = out.findIndex(x => (pos.get(key(x)) ?? Infinity) > want)
    if (at < 0) at = out.length
    out.splice(at, 0, m); have.add(k)
  }
  return out
}
