// 🚨 30분마다 «도움 필요» 알림 (2026-12-06 명수쌤
//   «박성우 선생님창에 학생이 등원해서 문제를 풀면 30분마다 한번씩 틀린문제알림을 보내자! 싸이렌으로 표시해주고
//    누구학생~박성우선생님의 도움필요! 이런 메세지와 음성이 나오게해줘! 선생님이 설명이 끝나면 체크를 하게 해주고
//    학부모한테 보낼 보고서에도 이 내용 반영해줘»)
//
// 재료는 이미 있는 «오늘 틀린 문제» 행(wrong_<학생id>_<날짜>, lib/wrongFeed.ts)이다. 새로 쓰는 것은 «설명 완료» 한 행뿐.
// 30분 칸: 그 학생의 등원 시각(수업 > 보고서의 «등원 체크», 없으면 그날 처음 틀린 시각)부터 30분씩 자른다.
//   한 칸이 끝났을 때 그 칸에 틀린 수학·과학 문제가 하나라도 있으면 알림 1번. 없으면 알리지 않는다.
// 선생님별: 로그인한 선생님 이름으로 부르고, «담당 학생만» 권한이면 담당 반 학생 것만 울린다.

import { useEffect, useMemo, useState } from 'react'
import type { WrongEntry } from './wrongFeed'
import { CALL_SUBJECTS, GYEONGNAM_DEFAULT, entryKey, inPlace, placeReady, placeStudentIds, setPlace, setPlaceStudents, subjectOf, useWrongCalls, type HelpDone, type HelpDoneMap, type WrongRow } from './wrongCall'
import { notifyKakao } from './notify'
import { supabase } from './supabase'
import { useStore } from './store'
import { useAuth } from './auth'
import { teacherByEmail } from './role'

export const HELP_MIN = 30
const STEP = HELP_MIN * 60_000

export interface HelpAlert {
  id: string            // <학생id>|<날짜>|<칸 시작 HH:MM>
  studentId: string
  name: string
  day: string
  from: string          // 칸 시작 ISO
  to: string            // 칸 끝 ISO
  entries: WrongEntry[]
}

const hmOf = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
export const hm = (iso: string) => hmOf(new Date(iso))

/** 등원 HH:MM(없으면 첫 오답 시각)부터 30분 칸으로 나눠 «끝난 칸 중 틀린 문제가 있는 칸»만 돌려준다 */
export function helpAlerts(row: Pick<WrongRow, 'studentId' | 'name' | 'day' | 'entries'>, checkInHM: string | undefined, now: Date): HelpAlert[] {
  const es = row.entries.filter((e) => inPlace(e, row.studentId) && CALL_SUBJECTS.includes(subjectOf(e.course))).sort((a, b) => a.at.localeCompare(b.at))
  if (!es.length) return []
  const first = new Date(es[0].at).getTime()
  let anchor = first
  if (checkInHM && /^\d{1,2}:\d{2}$/.test(checkInHM)) {
    const [h, m] = checkInHM.split(':').map(Number)
    const [y, mo, d] = row.day.split('-').map(Number)
    const t = new Date(y, mo - 1, d, h, m).getTime()
    if (t <= first) anchor = t   // 등원 기록이 첫 풀이보다 늦게 잘못 찍혔으면 첫 풀이를 쓴다
  }
  const bins = new Map<number, WrongEntry[]>()
  for (const e of es) {
    const k = Math.floor((new Date(e.at).getTime() - anchor) / STEP)
    bins.set(k, [...(bins.get(k) ?? []), e])
  }
  const out: HelpAlert[] = []
  for (const [k, list] of [...bins].sort((a, b) => a[0] - b[0])) {
    const from = new Date(anchor + k * STEP), to = new Date(anchor + (k + 1) * STEP)
    if (to.getTime() > now.getTime()) continue   // 아직 30분이 안 찼다
    out.push({ id: `${row.studentId}|${row.day}|${hmOf(from)}`, studentId: row.studentId, name: row.name, day: row.day, from: from.toISOString(), to: to.toISOString(), entries: list })
  }
  return out
}

/** 보고서용 — 그날 도움 요청 수와 설명 완료 기록 */
export function helpSummary(row: WrongRow | null, checkInHM: string | undefined, done: HelpDoneMap, studentId: string, now = new Date()) {
  const asked = row ? helpAlerts(row, checkInHM, now) : []
  const fin = Object.values(done).filter((d) => d.studentId === studentId).sort((a, b) => a.at.localeCompare(b.at))
  return { asked: Math.max(asked.length, fin.length), done: fin }
}
export type HelpSummary = ReturnType<typeof helpSummary>

export const SIREN_TEACHERS = ['박성우', '윤지혜']
export const HELP_TEACHER = '박성우'

/** 선생님 화면 — 오늘 «도움 필요» 알림(내 담당 학생만) */
export function useHelpCalls() {
  const { rows, helpDone } = useWrongCalls()
  const { students, teachers, dailyNotes } = useStore()
  const { email } = useAuth()
  const me = teacherByEmail(teachers, email)
  // 🚨 사이렌은 박성우·윤지혜 선생님 화면에만(2026-12-06 명수쌤), 문구는 늘 «박성우 선생님의 도움 필요»
  const sirenOn = SIREN_TEACHERS.some((n) => !!me?.name?.includes(n))
  const [now, setNow] = useState(() => new Date())
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 30_000); return () => clearInterval(t) }, [])
  const alerts = useMemo(() => {
    // 경남 선생님(박성우·윤지혜)은 경남 학생 명단으로 이미 걸렀으니 담당 반으로 다시 거르지 않는다
    const mine = me?.scope === 'mine' && !sirenOn ? new Set(me.classes ?? []) : null
    const out: HelpAlert[] = []
    for (const r of rows) {
      const s = students.find((x) => x.id === r.studentId)
      if (mine && !(s?.klass && mine.has(s.klass))) continue
      const note = dailyNotes.find((n) => n.studentId === r.studentId && n.date === r.day)
      for (const a of helpAlerts({ ...r, name: s?.name || r.name }, note?.checkIn, now)) out.push(a)
    }
    return out.sort((a, b) => b.to.localeCompare(a.to))
  }, [rows, students, dailyNotes, me, now, sirenOn])
  const open = alerts.filter((a) => !helpDone[a.id])
  // 🏫 박성우 선생님 기기는 경남에 있다 → 그 기기 인터넷을 경남으로 저절로 등록(하루 한 번)
  useEffect(() => {
    if (!me?.name?.includes('박성우')) return
    const k = `gsg-place-auto-${new Date().toDateString()}`
    try { if (localStorage.getItem(k)) return; localStorage.setItem(k, '1') } catch { /* 무시 */ }
    void setPlace('add')
  }, [me?.name])
  // 🏫 경남 학생 명단이 비어 있으면 기본 명단(이름+학년)으로 학생을 찾아 한 번 저장
  const ready = placeReady()
  useEffect(() => {
    if (!ready || !email || placeStudentIds().length || !students.length) return
    const ids: string[] = []
    for (const g of GYEONGNAM_DEFAULT) {
      const same = students.filter((s) => (s.name || '').trim() === g.name)
      const pick = same.length === 1 ? same : same.filter((s) => (s.grade || '').startsWith(g.grade))
      if (pick.length === 1) ids.push(pick[0].id)
    }
    if (ids.length) void setPlaceStudents(ids)
  }, [ready, email, students])
  return { alerts, open, helpDone, teacherName: HELP_TEACHER, myName: me?.name ?? '', sirenOn }
}

export const helpMessage = (stu: string, teacher: string) => `${stu} 학생~ ${teacher ? `${teacher} 선생님의` : '선생님의'} 도움 필요!`

/** 음성 — 한국어 목소리로 읽는다(브라우저가 한 번이라도 눌린 뒤에만 소리가 난다) */
export function speakHelp(text: string) {
  try {
    const ss = window.speechSynthesis
    if (!ss) return
    const u = new SpeechSynthesisUtterance(text)
    u.lang = 'ko-KR'
    const ko = ss.getVoices().find((v) => v.lang?.toLowerCase().startsWith('ko'))
    if (ko) u.voice = ko
    u.rate = 1
    ss.speak(u)
  } catch { /* 무시 */ }
}

/** 사이렌 소리 — 높낮이를 오르내리는 경보음 2초 */
export function sirenSound() {
  try {
    const AC = (window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
    if (!AC) return
    const ctx = new AC()
    const o = ctx.createOscillator(), g = ctx.createGain()
    o.type = 'sawtooth'
    const t0 = ctx.currentTime
    for (let i = 0; i < 4; i++) {
      o.frequency.setValueAtTime(650, t0 + i * 0.5)
      o.frequency.linearRampToValueAtTime(1150, t0 + i * 0.5 + 0.25)
      o.frequency.linearRampToValueAtTime(650, t0 + i * 0.5 + 0.5)
    }
    g.gain.setValueAtTime(0.0001, t0)
    g.gain.exponentialRampToValueAtTime(0.12, t0 + 0.05)
    g.gain.setValueAtTime(0.12, t0 + 1.9)
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 2)
    o.connect(g).connect(ctx.destination); o.start(t0); o.stop(t0 + 2.05)
    setTimeout(() => { void ctx.close().catch(() => {}) }, 2500)
  } catch { /* 무시 */ }
}

/** 이 알림의 문제들을 «설명함» 표 열쇠로 */
export const alertKeys = (a: HelpAlert) => a.entries.map((e) => entryKey(a.studentId, e))
export const alertTypes = (a: HelpAlert) => [...new Set(a.entries.map((e) => e.typeName).filter(Boolean))]
export type { HelpDone }

/** 보고서 화면용 — 그 학생·그날의 오답 행과 «설명 완료» 행을 읽는다(선생님 로그인 필요) */
export async function loadHelpSummary(studentId: string, date: string, checkInHM: string | undefined): Promise<HelpSummary | null> {
  const { supabase } = await import('./supabase')
  if (!supabase || !studentId) return null
  try {
    const { data } = await supabase.from('hj_settings').select('id,data').in('id', [`wrong_${studentId}_${date}`, `wrong_help_${date}`])
    let row: WrongRow | null = null
    let done: HelpDoneMap = {}
    for (const r of (data ?? []) as { id: string; data?: { value?: unknown } }[]) {
      if (r.id === `wrong_help_${date}`) done = (r.data?.value as HelpDoneMap) ?? {}
      else { const v = r.data?.value as WrongRow | undefined; if (v && Array.isArray(v.entries)) row = v }
    }
    return helpSummary(row, checkInHM, done, studentId)
  } catch { return null }
}

/** 보고서 글 — «선생님 도움 요청 2회 · 설명 완료 2회 (14:32 박성우 선생님 …)» / «설명한 문제: …» */
export function helpReportLines(h: HelpSummary | null): { head: string; detail: string } | null {
  if (!h || h.asked === 0) return null
  const who = (by?: string) => (by && !by.includes('@') ? ` ${by} 선생님` : '')
  const times = h.done.map((d) => `${hm(d.at)}${who(d.by)}`).join(', ')
  const types = [...new Set(h.done.flatMap((d) => d.types ?? []))]
  const nProb = h.done.reduce((n, d) => n + (d.keys?.length ?? 0), 0)
  return {
    head: `🙋 선생님 도움 요청 ${h.asked}회 · 설명 완료 ${h.done.length}회${times ? ` (${times})` : ''}`,
    detail: types.length ? `설명한 문제 ${nProb}개: ${types.join(', ')}` : '',
  }
}


/** 30분 넘게 «설명 완료»가 안 된 도움 요청 → 명수쌤 개인톡(카카오 «나에게 보내기»), 알림마다 한 번
 *  (2026-12-06 명수쌤 «박성우선생님이 설명완료가 다 되는지 안된게 있으면 나한테 개인톡보내주게해»)
 *  선생님 기기 여럿이 켜져 있어도 한 번만 가게 wrong_helpkt_<날짜> = { <알림id>: 보낸 시각 } 에 먼저 적는다. */
export const OVERDUE_MIN = 30
let ktBusy = false
let ktLast = 0
export async function remindOverdue(open: HelpAlert[], teacherName: string, now = new Date()) {
  if (ktBusy || !supabase || Date.now() - ktLast < 60_000) return
  ktLast = Date.now()
  const late = open.filter((a) => now.getTime() - new Date(a.to).getTime() >= OVERDUE_MIN * 60_000)
  if (!late.length) return
  ktBusy = true
  try {
    const day = late[0].day
    const id = `wrong_helpkt_${day}`
    const { data } = await supabase.from('hj_settings').select('data').eq('id', id).maybeSingle()
    const sent: Record<string, string> = ((data as { data?: { value?: Record<string, string> } } | null)?.data?.value) ?? {}
    const todo = late.filter((a) => a.day === day && !sent[a.id])
    if (!todo.length) return
    for (const a of todo) sent[a.id] = now.toISOString()
    await supabase.from('hj_settings').upsert({ id, data: { __id: id, value: sent }, updated_at: now.toISOString() })
    const t = teacherName ? `${teacherName} 선생님` : '선생님'
    const text = todo.map((a) => `· ${a.name || a.studentId} 학생 ${hm(a.from)}~${hm(a.to)} 틀린 ${a.entries.length}문제 (${alertTypes(a).slice(0, 2).join(', ')}) — ${Math.round((now.getTime() - new Date(a.to).getTime()) / 60_000)}분째 설명 완료 안 됨`).join('\n')
    const msg = { title: `🚨 써밋온 — ${t} 설명 완료 안 된 도움 요청 ${todo.length}건`, text, url: 'https://gsg-hakseupji.vercel.app/#/wrong-call' }
    const r = await notifyKakao({ ...msg, via: 'kakao' })
    if (!r.ok) await notifyKakao(msg)   // 카톡 설정이 없으면 서버가 고른 길(텔레그램)로
  } catch { /* 다음 차례에 */ } finally { ktBusy = false }
}
