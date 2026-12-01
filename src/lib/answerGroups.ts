/**
 * 🔴 정밀점검 T8 (2026-12-01): 기본과제 정답·해설지를 «학년·과목당 한 벌»로 묶으면
 * 학생별 교재 지정(dailyBooks, 예: 같은 고2인데 대수/미적분1)·과학·사회 개별 지정이 있을 때
 * 두 번째 학생부터 남의 문제 정답지가 인쇄된다. 이제 «과목 + 문제 id 목록(순서 포함)»이
 * 같은 학생끼리만 한 벌로 묶는다. 같은 학년·과목에 묶음이 둘 이상이면 이름표에 학생 이름을 붙인다.
 */
export type AnswerGroup<T> = { label: string; first: T; names: string[] }

export function groupAnswerSheets<T>(
  made: T[],
  f: { grade: (m: T) => string; subject: (m: T) => string; ids: (m: T) => string[]; name: (m: T) => string },
): AnswerGroup<T>[] {
  const groups = new Map<string, { gs: string; first: T; names: string[] }>()
  for (const m of made) {
    const gs = `${f.grade(m)} ${f.subject(m)}`
    const k = `${f.subject(m)}|${f.ids(m).join(',')}`
    const g = groups.get(k)
    if (g) { if (!g.names.includes(f.name(m))) g.names.push(f.name(m)) }
    else groups.set(k, { gs, first: m, names: [f.name(m)] })
  }
  const perGs = new Map<string, number>()
  for (const g of groups.values()) perGs.set(g.gs, (perGs.get(g.gs) || 0) + 1)
  return [...groups.values()].map(g => {
    const many = (perGs.get(g.gs) || 0) > 1
    const who = g.names.length <= 3 ? g.names.join('·') : `${g.names.slice(0, 3).join('·')} 외 ${g.names.length - 3}명`
    return { label: many ? `${g.gs} (${who})` : g.gs, first: g.first, names: g.names }
  })
}
