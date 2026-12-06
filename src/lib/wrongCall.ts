// 🆘 틀린 문제 바로 알림 + 설명 확인 목록 (2026-12-01 명수쌤
//   «모든 승강제 학생이 풀 때 틀린 문제는 바로바로 박성우 선생님한테 학생별 틀린 문제와 해설이 알림으로 뜨게 해줘»
//   «박성우 선생님은 그 문제들 학생 불러서 수학·과학은 다 설명을 할 수 있게 체크리스트도 만들어줘»)
//
// 학생 기기는 틀릴 때마다 wrong_<학생id>_<날짜> 행을 갱신한다(lib/wrongFeed.ts).
// 선생님 화면(어느 쪽을 열어 두든)은 20초마다 «지난번 이후 바뀐 행만» 읽어서 새 오답이 있으면
//   딩동 + 탭 제목 + (권한이 있으면) 시스템 알림을 띄운다.
// 설명 확인은 하루 한 행 wrong_chk_<날짜> = { "<학생id>|<문항id>|<시각>": { at, by } } 에 남긴다.
//   (wrong_% 라서 학습지앱 부팅 로드에서 이미 빠진다 — backend.ts)

import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import { myIp, placeKey, type WrongEntry } from './wrongFeed'
import { CURRICULA } from '../data/curriculum'
import { ding } from './qnaNotify'

export interface WrongRow { studentId: string; name: string; mgmtId: string | null; day: string; entries: WrongEntry[] }
export type CheckMap = Record<string, { at: string; by?: string }>
/** 🚨 30분 도움 요청 «설명 완료» 기록 — 하루 한 행 wrong_help_<날짜> = { <알림id>: HelpDone } (lib/helpCall.ts) */
export interface HelpDone { at: string; by?: string; studentId: string; from: string; to: string; keys: string[]; types: string[] }
export type HelpDoneMap = Record<string, HelpDone>

export const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
export const entryKey = (sid: string, e: WrongEntry) => `${sid}|${e.problemId}|${e.at}`
export const subjectOf = (course: string) => CURRICULA.find((c) => c.id === course)?.subject ?? '수학'
/** 박성우 선생님이 불러서 설명할 과목 */
export const CALL_SUBJECTS = ['수학', '과학']

const POLL = 20_000
const SEEN_KEY = 'gsg-wrongcall-seen'

// 화면 여럿(위 메뉴 숫자·틀린 문제 화면)이 한 번만 읽도록 모듈에 하나만 둔다
const rows = new Map<string, WrongRow>()
let checks: CheckMap = {}
let helpDone: HelpDoneMap = {}
let lastAt = ''
// 🏫 경남 건물 인터넷 열쇠들 — hj_settings wrong_place_gyeongnam = { keys: string[] } (2026-12-06 명수쌤
//   «경남에서 로그인한 학생들만 박성우선생님이 설명을 하니 그 학생들만»). 비어 있으면 거르지 않는다.
const PLACE_ID = 'wrong_place_gyeongnam'
let placeKeys: string[] = []
let placeStudents: string[] = []   // 🏫 경남 학생 명단(학습지앱 학생 id) — 있으면 인터넷 주소보다 먼저 쓴다
let placeAt = 0
let placeLoaded = false
/** 🏫 경남 학생 기본 명단(2026-12-06 윤지혜 선생님 카톡 «전체학생» 답) — 저장된 명단이 비어 있으면
 *  선생님 화면이 이 이름들로 학생을 찾아 wrong_place_gyeongnam.students 에 한 번 저장한다. */
export const GYEONGNAM_DEFAULT: { name: string; grade: string }[] = [
  { name: '우호진', grade: '고1' }, { name: '박태민', grade: '고1' }, { name: '유정무', grade: '고1' }, { name: '박지우', grade: '고1' },
  { name: '변선웅', grade: '중2' }, { name: '이현서', grade: '중2' }, { name: '김채원', grade: '중2' }, { name: '이현구', grade: '중2' },
  { name: '임현서', grade: '중1' }, { name: '김준우', grade: '초6' }, { name: '권하율', grade: '초5' },
]
export const placeReady = () => placeLoaded
type PlaceVal = { keys?: string[]; students?: string[] }
const strs = (a: unknown) => (Array.isArray(a) ? a.filter((k): k is string => typeof k === 'string' && !!k) : [])
async function loadPlaces(force = false) {
  if (!supabase || (!force && Date.now() - placeAt < 5 * 60_000)) return
  placeAt = Date.now()
  try {
    const { data } = await supabase.from('hj_settings').select('data').eq('id', PLACE_ID).maybeSingle()
    const v = (data as { data?: { value?: PlaceVal } } | null)?.data?.value
    const k = strs(v?.keys), st = strs(v?.students)
    const first = !placeLoaded
    placeLoaded = true
    if (first || k.join('|') !== placeKeys.join('|') || st.join('|') !== placeStudents.join('|')) { placeKeys = k; placeStudents = st; emit() }
  } catch { /* 다음 번에 */ }
}
/** 이 오답이 경남 것인가 — ① 경남 학생 명단이 있으면 그 학생만 ② 없으면 경남 인터넷에서 푼 것 ③ 둘 다 없으면 모두 */
export const inPlace = (e: WrongEntry, sid: string) =>
  placeStudents.length ? placeStudents.includes(sid) : (!placeKeys.length || (!!e.place && placeKeys.includes(e.place)))
export const placeCount = () => placeKeys.length
export const placeStudentIds = () => placeStudents
async function writePlace(f: (cur: { keys: string[]; students: string[] }) => { keys: string[]; students: string[] }) {
  if (!supabase) { const n = f({ keys: placeKeys, students: placeStudents }); placeKeys = n.keys; placeStudents = n.students; emit(); return }
  try {
    const { data } = await supabase.from('hj_settings').select('data').eq('id', PLACE_ID).maybeSingle()
    const v = (data as { data?: { value?: PlaceVal } } | null)?.data?.value
    const n = f({ keys: strs(v?.keys), students: strs(v?.students) })
    await supabase.from('hj_settings').upsert({ id: PLACE_ID, data: { __id: PLACE_ID, value: n }, updated_at: new Date().toISOString() })
    placeKeys = n.keys; placeStudents = n.students; emit()
  } catch { /* 무시 */ }
}
/** 지금 이 기기의 인터넷을 경남으로 등록(add) / 경남 인터넷 등록 모두 지우기(clear) */
export async function setPlace(mode: 'add' | 'clear'): Promise<string> {
  const k = mode === 'add' ? placeKey(await myIp()) : ''
  if (mode === 'add' && !k) return ''
  await writePlace((c) => ({ ...c, keys: mode === 'clear' ? [] : [...new Set([...c.keys, k])].slice(-20) }))
  return k
}
/** 경남 학생 명단 저장 (2026-12-06 명수쌤 «경남학생들이 누구인지 물어보면 되잖아») */
export async function setPlaceStudents(ids: string[]) {
  await writePlace((c) => ({ ...c, students: [...new Set(ids)] }))
}
export const isHerePlace = async () => { const k = placeKey(await myIp()); return !!k && placeKeys.includes(k) }
let day = ''
let started = false
const subs = new Set<() => void>()
const emit = () => subs.forEach((f) => f())

function seenSet(): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem(SEEN_KEY) || '[]')) } catch { return new Set() }
}
function saveSeen(s: Set<string>) {
  try { localStorage.setItem(SEEN_KEY, JSON.stringify([...s].slice(-2000))) } catch { /* 무시 */ }
}

let 원제목: string | null = null
function 제목(n: number) {
  if (typeof document === 'undefined') return
  if (원제목 === null) 원제목 = document.title
  document.title = `🆘 틀린 문제 ${n} · ${원제목}`
  const back = () => {
    if (document.visibilityState !== 'visible') return
    if (원제목 !== null) document.title = 원제목
    원제목 = null
    document.removeEventListener('visibilitychange', back)
  }
  document.addEventListener('visibilitychange', back)
  back()
}

async function announce(fresh: { row: WrongRow; e: WrongEntry }[]) {
  if (!fresh.length) return
  ding()
  제목(fresh.length)
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return
  const byStu = new Map<string, string[]>()
  for (const { row, e } of fresh) byStu.set(row.name || row.studentId, [...(byStu.get(row.name || row.studentId) ?? []), e.typeName])
  const body = [...byStu].map(([n, t]) => `${n} — ${[...new Set(t)].slice(0, 3).join(', ')}${t.length > 1 ? ` (${t.length}문제)` : ''}`).join('\n')
  try {
    const nt = new Notification('🆘 승강제 틀린 문제', { body, tag: 'wrong-call', icon: '/apple-touch-icon.png' })
    nt.onclick = () => { window.focus(); location.hash = '#/wrong-call' }
  } catch { /* 일부 브라우저는 서비스워커로만 된다 — 화면 안 알림으로 충분 */ }
}

async function poll(first: boolean) {
  if (!supabase) return
  void loadPlaces()
  const d = today()
  if (d !== day) { day = d; rows.clear(); checks = {}; helpDone = {}; lastAt = '' }
  try {
    let q = supabase.from('hj_settings').select('id,data,updated_at').like('id', `wrong_%_${d}`)
    if (lastAt) q = q.gt('updated_at', lastAt)
    const { data } = await q.limit(500)
    const fresh: { row: WrongRow; e: WrongEntry }[] = []
    const seen = seenSet()
    for (const r of (data ?? []) as { id: string; data?: { value?: unknown }; updated_at: string }[]) {
      if (r.updated_at > lastAt) lastAt = r.updated_at
      if (r.id === `wrong_chk_${d}`) { checks = (r.data?.value as CheckMap) ?? {}; continue }
      if (r.id === `wrong_help_${d}`) { helpDone = (r.data?.value as HelpDoneMap) ?? {}; continue }
      const v = r.data?.value as WrongRow | undefined
      if (!v || !Array.isArray(v.entries)) continue
      rows.set(v.studentId, v)
      for (const e of v.entries) {
        const k = entryKey(v.studentId, e)
        if (!seen.has(k)) { seen.add(k); if (!first) fresh.push({ row: v, e }) }
      }
    }
    saveSeen(seen)
    if (data?.length) emit()
    void announce(fresh)
  } catch { /* 다음 번에 다시 */ }
}

function start() {
  if (started) return
  started = true
  void poll(true)
  setInterval(() => { void poll(false) }, POLL)
}

/** 오늘 틀린 문제(학생별) + 설명 확인 표 — 선생님 화면에서만 쓴다 */
export function useWrongCalls() {
  const [, set] = useState(0)
  useEffect(() => {
    start()
    const f = () => set((n) => n + 1)
    subs.add(f)
    return () => { subs.delete(f) }
  }, [])
  const list = [...rows.values()].sort((a, b) => (b.entries.at(-1)?.at ?? '').localeCompare(a.entries.at(-1)?.at ?? ''))
  let todo = 0
  for (const r of list) for (const e of r.entries) if (inPlace(e, r.studentId) && CALL_SUBJECTS.includes(subjectOf(e.course)) && !checks[entryKey(r.studentId, e)]) todo++
  return { rows: list, checks, todo, helpDone, places: placeKeys.length, placeStudents }
}

/** 🚨 도움 요청 «설명 완료» — 알림 하나를 끝낸 것으로 남기고, 그 안의 문제들도 «설명함» 표에 같이 체크한다 */
export function markHelpDone(id: string, done: Omit<HelpDone, 'at'>) {
  const mark: HelpDone = { ...done, at: new Date().toISOString() }
  helpDone = { ...helpDone, [id]: mark }
  emit()
  for (const k of done.keys) if (!checks[k]) setChecked(k, true, done.by)
  writing = writing.then(async () => {
    if (!supabase) return
    const rid = `wrong_help_${today()}`
    try {
      const { data } = await supabase.from('hj_settings').select('data').eq('id', rid).maybeSingle()
      const cur: HelpDoneMap = ((data as { data?: { value?: HelpDoneMap } } | null)?.data?.value) ?? {}
      cur[id] = mark
      helpDone = { ...cur }
      await supabase.from('hj_settings').upsert({ id: rid, data: { __id: rid, value: cur }, updated_at: new Date().toISOString() })
      emit()
    } catch { /* 다음 읽기에서 맞춰진다 */ }
  })
}

let writing: Promise<void> = Promise.resolve()
/** 설명함 / 취소 — 같은 날 행 하나를 바로 전에 다시 읽어 고쳐 쓴다(선생님 둘이 동시에 눌러도 서로 지우지 않게) */
export function setChecked(key: string, on: boolean, by?: string) {
  const mark = { at: new Date().toISOString(), by }
  if (on) checks = { ...checks, [key]: mark }
  else { const n = { ...checks }; delete n[key]; checks = n }
  emit()
  writing = writing.then(async () => {
    if (!supabase) return
    const id = `wrong_chk_${today()}`
    try {
      const { data } = await supabase.from('hj_settings').select('data').eq('id', id).maybeSingle()
      const cur: CheckMap = ((data as { data?: { value?: CheckMap } } | null)?.data?.value) ?? {}
      if (on) cur[key] = mark
      else delete cur[key]
      checks = { ...cur }
      await supabase.from('hj_settings').upsert({ id, data: { __id: id, value: cur }, updated_at: new Date().toISOString() })
      emit()
    } catch { /* 다음 읽기에서 맞춰진다 */ }
  })
}

// 개발 서버에서만 — 로그인 없이 화면을 확인하려고 가짜 오답을 넣는다(운영 빌드에서는 빠진다)
if (import.meta.env.DEV && typeof window !== 'undefined') {
  (window as unknown as { __wrongDemo?: (r: WrongRow[]) => void }).__wrongDemo = (rs) => {
    for (const r of rs) rows.set(r.studentId, r)
    void announce(rs.flatMap((row) => row.entries.map((e) => ({ row, e }))))
    emit()
  }
}

/** 알림 권한 — 단추 누름 안에서 부른다 */
export async function askNotify(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof Notification === 'undefined') return 'unsupported'
  if (Notification.permission === 'default') return Notification.requestPermission()
  return Notification.permission
}
