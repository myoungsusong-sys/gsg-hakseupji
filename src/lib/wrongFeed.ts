// 🆘 틀린 문제 → 선생님앱 (2026-10-19 명수쌤 "학생이 틀린문제를 선생님한테도 뜨게해서 선생님이 학생을 불러서 설명")
//
// 승강제에서 학생이 틀릴 때마다 «오늘 틀린 문제» 작은 행을 학생·날짜별로 하나 갱신한다.
//   hj_settings id = `wrong_<학습지앱 학생id>_<yyyy-mm-dd>`  value = { studentId, name, mgmtId, day, entries[] }
// 선생님앱(학원관리앱)은 이 작은 행들만 읽는다 — 거대한 masteries 행을 30초마다 받으면 egress 가 터진다(9/2 실사고).
// 한 학생 행은 그 학생 기기만 쓰므로 덮어써도 서로 지우지 않는다. 하루 최근 60건만 남긴다.
// 이 행들은 학습지앱이 설정을 읽어 올 때 빠진다(backend.ts SKIP_SETTING · not like 'wrong_%').

import { supabase } from './supabase'

export interface WrongEntry {
  at: string            // ISO
  course: string
  typeId: string
  typeName: string
  floor: number         // 0 개념 · 1 기본 · 2 표준 · 3 심화 · 4 최상
  problemId: string
  imageUrl?: string     // 수학 — 문제 그림
  body?: string         // 글 문제 — 지문(앞 800자)
  choices?: string[]
  answer?: string       // 정답 (선생님 확인용)
  solution?: string     // 해설 — 앞 1500자 또는 그림 주소 (2026-12-01 «틀린 문제와 해설이 알림으로»)
  needsTeacher?: boolean // 같은 유형에서 혼자 3번 막힘
  place?: string        // 🏫 틀릴 때 학생 기기의 인터넷(건물) — 경남 학생만 도움 알림 (2026-12-06)
}

const mine = new Map<string, WrongEntry[]>()

// 🏫 이 기기의 인터넷 주소(건물 구분용) — 한 번만 묻는다. 실패하면 빈 값(알림은 그대로 간다)
let ipP: Promise<string> | null = null
export function myIp(): Promise<string> {
  if (!ipP) ipP = fetch('/api/diagnose', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'ip' }) })
    .then((r) => r.json()).then((j) => String(j?.ip ?? '')).catch(() => '')
  return ipP
}
/** 같은 건물인지 비교하는 열쇠 — IPv4 는 주소 그대로, IPv6 는 앞 네 칸(같은 공유기) */
export function placeKey(ip: string): string {
  if (!ip) return ''
  if (ip.includes(':')) return ip.toLowerCase().split(':').slice(0, 4).join(':')
  return ip
}
const day = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

export async function pushWrong(stu: { id: string; name?: string; mgmtId?: string }, e: WrongEntry): Promise<void> {
  if (!supabase || !stu.id || stu.id === 'me') return
  // 12/01 박성우 선생님 «그림이 안 떠요» — 수업세트·족보 문항은 그림이 본문 속 «[[그림:/figs/…png]]» 글자로만 있어
  //   학원관리앱 오답 카드에 글자째 나왔다. 첫 그림을 운영 주소로 imageUrl 에 옮기고 본문에서는 그 표시를 뗀다.
  if (!e.imageUrl && e.body && e.body.includes('[[그림:')) {
    const pics = [...e.body.matchAll(/\[\[그림:([^\]]+)\]\]/g)].map((m) => m[1].trim())
    if (pics.length) {
      const abs = (u: string) => (/^https?:/.test(u) ? u : `https://gsg-hakseupji.vercel.app${u.startsWith('/') ? '' : '/'}${u}`)
      e = { ...e, imageUrl: abs(pics[0]), body: e.body.replace(/\[\[그림:[^\]]+\]\]/g, pics.length > 1 ? '(그림)' : '').trim() || undefined }
    }
  }
  // 12/01 19:31 박성우 선생님 «문제가 안 보이는 것이 있어요» — 학원관리앱 오답 카드는 다른 주소에서 열려
  //   «/sci/…»·«/wanja/…» 같은 앞부분 없는 그림 주소가 관리앱 주소로 풀려 깨졌다 → 써밋온 전체 주소로 적는다.
  const full = (u?: string) => (u && !/^(https?:|data:|blob:)/.test(u) && /\.(png|jpe?g|gif|webp|svg)(\?|$)/i.test(u)
    ? `https://gsg-hakseupji.vercel.app${u.startsWith('/') ? '' : '/'}${u}` : u)
  e = { ...e, imageUrl: full(e.imageUrl), answer: full(e.answer), solution: full(e.solution) }
  const d = day()
  const id = `wrong_${stu.id}_${d}`
  try {
    let list = mine.get(id)
    if (!list) {
      const { data } = await supabase.from('hj_settings').select('data').eq('id', id).maybeSingle()
      list = ((data as { data?: { value?: { entries?: WrongEntry[] } } } | null)?.data?.value?.entries) ?? []
    }
    const place = placeKey(await myIp())
    if (place) e = { ...e, place }
    list = [...list, e].slice(-60)
    mine.set(id, list)
    await supabase.from('hj_settings').upsert({
      id, data: { __id: id, value: { studentId: stu.id, name: stu.name ?? '', mgmtId: stu.mgmtId ?? null, day: d, entries: list } },
      updated_at: new Date().toISOString(),
    })
  } catch { /* 피드는 못 올려도 풀이는 계속된다 */ }
}
