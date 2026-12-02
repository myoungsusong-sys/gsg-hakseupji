// 학부모앱 데이터 — Vercel 서버리스 (Node). 학생 이름 + 학부모 연락처로 본인 확인 후
// 그 "자녀 한 명"의 데이터만 반환한다. RLS를 우회하는 service-role 키는 서버에서만 사용(브라우저 노출 없음).
// 필요 env: SUPABASE_SERVICE_ROLE_KEY (필수). SUPABASE_URL은 없으면 아래 기본값 사용(공개 주소).
import { createClient } from '@supabase/supabase-js'

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://rttqkpquyzfrdxqhgqvi.supabase.co'

function readBody(req: any): Promise<any> {
  if (req.body && typeof req.body === 'object') return Promise.resolve(req.body)
  return new Promise((resolve) => {
    let data = ''
    req.on('data', (c: any) => { data += c })
    req.on('end', () => { try { resolve(JSON.parse(data || '{}')) } catch { resolve({}) } })
  })
}

const digits = (s: string) => (s || '').replace(/\D/g, '')

async function allData(sb: any, table: string): Promise<any[]> {
  const out: any[] = []
  const PAGE = 1000
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await sb.from(table).select('data').range(from, from + PAGE - 1)
    if (error) throw new Error('자료 읽기 실패: ' + String(error.message).slice(0, 120))   // 12/02: 받은 데까지만으로 점수를 보여 주지 않는다
    const batch = (data ?? []).map((r: any) => r.data)
    out.push(...batch)
    if (batch.length < PAGE) break
  }
  return out
}

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') { res.status(405).json({ error: 'POST only' }); return }
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!key) { res.status(503).json({ error: '학부모앱이 아직 설정되지 않았습니다(SUPABASE_SERVICE_ROLE_KEY).' }); return }

  const { name, phone } = await readBody(req)
  const n = String(name ?? '').trim()
  const p = digits(String(phone ?? ''))
  if (!n || p.length < 4) { res.status(400).json({ error: '이름과 학부모 연락처(4자리 이상)를 입력하세요.' }); return }

  try {
    const sb = createClient(SUPABASE_URL, key, { auth: { persistSession: false } })
    // 전체 학생에서 이름 일치 + 연락처(디지털) 일치/끝자리 일치
    const { data: srows, error } = await sb.from('hj_students').select('data')
    if (error) { res.status(502).json({ error: String(error.message).slice(0, 200) }); return }
    const students = (srows ?? []).map((r: any) => r.data).filter(Boolean)
    const me = students.find((s: any) => {
      if (s.active === false) return false
      if (String(s.name ?? '').trim() !== n) return false
      const pp = digits(s.parentPhone ?? '')
      return pp.length >= 4 && (pp === p || pp.endsWith(p) || p.endsWith(pp))
    })
    if (!me) { res.status(404).json({ error: '이름 또는 학부모 연락처가 일치하는 학생이 없습니다.' }); return }

    // 자녀 한 명 데이터만 (data jsonb라 studentId 컬럼 필터가 없어 전량→앱단 필터 — 학생 수 규모라 감당 가능)
    const [allNotes, allGr, settings] = await Promise.all([
      allData(sb, 'hj_daily_notes'), allData(sb, 'hj_gradings'), allData(sb, 'hj_settings'),
    ])
    const profile = settings.find((s: any) => s?.__id === 'academyProfile')?.value ?? null
    // 시간표 완료 체크·진도표 — 자녀 것만 걸러서 전달 (오늘 시간표·완료율·쪽수 표시용)
    const allChecks = settings.find((s: any) => s?.__id === 'ttChecks')?.value ?? {}
    const myChecks: Record<string, true> = {}
    for (const k of Object.keys(allChecks)) if (k.startsWith(`${me.id}|`)) myChecks[k] = true
    const allPlans = settings.find((s: any) => s?.__id === 'lecturePlans')?.value ?? []
    const allPts = settings.find((s: any) => s?.__id === 'pointEntries')?.value ?? []
    // 숙제 목록(최근 60일 · 예약 전·비공개·지운 학습지 제외) · 저장 보고서 · 학원 공지 — 자녀 것만
    const allAs = settings.find((s: any) => s?.__id === 'assignments')?.value ?? []
    const allRep = settings.find((s: any) => s?.__id === 'savedReports')?.value ?? []
    const myAs = (Array.isArray(allAs) ? allAs : []).filter((a: any) => a?.studentId === me.id)
    const now = Date.now(), cut = new Date(now - 60 * 864e5).toISOString()
    let homework: any[] = []
    if (myAs.length) {
      const ws = new Map((await allData(sb, 'hj_worksheets')).filter(Boolean).map((w: any) => [w.id, w]))
      homework = myAs
        .filter((a: any) => a.date >= cut && !(a.scheduledAt && new Date(a.scheduledAt).getTime() > now))
        .map((a: any) => ({ a, w: ws.get(a.worksheetId) as any }))
        .filter((x: any) => x.w && !x.w.deletedAt && !x.w.studentHidden)
        .map((x: any) => ({ id: x.a.id, worksheetId: x.w.id, title: x.w.title, kind: x.a.kind, date: x.a.date, count: (x.w.problemIds ?? []).length }))
        .sort((x: any, y: any) => String(y.date).localeCompare(String(x.date)))
    }

    res.status(200).json({
      student: {
        id: me.id, name: me.name, grade: me.grade, klass: me.klass ?? '',
        classDays: me.classDays ?? [], timetable: me.timetable ?? undefined,
      },
      academyName: profile?.academyName ?? '',
      dailyNotes: allNotes.filter((d: any) => d?.studentId === me.id),
      gradings: allGr.filter((g: any) => g?.studentId === me.id),
      ttChecks: myChecks,
      lecturePlans: (Array.isArray(allPlans) ? allPlans : []).filter((p: any) => p?.studentId === me.id),
      pointEntries: (Array.isArray(allPts) ? allPts : []).filter((e: any) => e?.studentId === me.id),
      homework,
      reports: (Array.isArray(allRep) ? allRep : []).filter((r: any) => r?.studentId === me.id),
      notices: (Array.isArray(profile?.notices) ? profile.notices : []).filter((x: any) => !x?.hidden),
    })
  } catch (e: any) {
    res.status(502).json({ error: String(e?.message ?? e).slice(0, 200) })
  }
}
