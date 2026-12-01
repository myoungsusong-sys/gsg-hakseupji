// 정밀점검 S13 (12/01) — 학생 «의견 남기기» 도우미(학생앱·선생님 질문함 공용, 순수 함수)
import type { StudentOpinion } from '../types'

// 이 기기 localStorage 'stu-feedbacks' 에 남은 예전 의견 중 이 학생 몫 — id 를 고정해 두 번 올려도 한 칸
export function legacyOpinions(raw: string | null, me: { id: string; name: string }): StudentOpinion[] {
  try {
    const list = raw ? JSON.parse(raw) as { studentId?: string; name?: string; text?: string; at?: string }[] : []
    return list.filter(x => x && x.studentId === me.id && typeof x.text === 'string' && x.text.trim())
      .map((x, i) => ({ id: `op_old_${me.id}_${(x.at ?? '').replace(/\D/g, '')}_${i}`, studentId: me.id, name: x.name || me.name, text: x.text!.trim(), at: x.at || new Date().toISOString() }))
  } catch { return [] }
}

// 선생님 화면 — 이 지점 학생 의견만, 안 읽은 것·읽은 것 최신순
export function opinionView(all: Record<string, { id: string; studentId: string; at: string; readAt?: string }>, myStudentIds: Set<string>) {
  const mine = Object.values(all).filter(o => o && myStudentIds.has(o.studentId))
  const unread = mine.filter(o => !o.readAt).sort((a, b) => b.at.localeCompare(a.at))
  const read = mine.filter(o => !!o.readAt).sort((a, b) => b.at.localeCompare(a.at))
  return { unread, read }
}
