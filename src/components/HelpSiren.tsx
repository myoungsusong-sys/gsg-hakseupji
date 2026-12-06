import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { alertKeys, alertTypes, helpMessage, hm, remindOverdue, sirenSound, speakHelp, useHelpCalls } from '../lib/helpCall'
import { markHelpDone } from '../lib/wrongCall'
import { Item } from '../pages/WrongCall'
import { useAuth } from '../lib/auth'

/**
 * 🚨 도움 필요 사이렌 — 선생님 화면 어디서든 뜬다 (2026-12-06 명수쌤 «싸이렌으로 표시해주고 누구학생~박성우선생님의 도움필요!»)
 * 30분 칸이 끝났을 때 그 칸에 틀린 문제가 있으면: 빨간 경광등 깜빡임 + 문구 + 경보음 + 음성.
 * 선생님이 설명을 마치고 «설명 완료»를 누르면 시각·선생님 이름이 남고 학부모 보고서에 들어간다.
 */
const SEEN_KEY = 'gsg-helpcall-seen'
function seenSet(): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem(SEEN_KEY) || '[]')) } catch { return new Set() }
}

export default function HelpSiren() {
  const { open: allOpen, teacherName, myName, sirenOn } = useHelpCalls()
  const open = sirenOn ? allOpen : []
  const { email } = useAuth()
  const nav = useNavigate()
  const [hidden, setHidden] = useState<Set<string>>(new Set())
  const [peek, setPeek] = useState<string | null>(null)
  const first = useRef(true)

  // 새로 울릴 알림 — 이 기기에서 처음 보는 것만 소리·음성(같은 알림을 두 번 읽지 않는다)
  useEffect(() => {
    if (!open.length) return
    const seen = seenSet()
    const fresh = open.filter((a) => !seen.has(a.id))
    if (!fresh.length) return
    fresh.forEach((a) => seen.add(a.id))
    try { localStorage.setItem(SEEN_KEY, JSON.stringify([...seen].slice(-1000))) } catch { /* 무시 */ }
    setHidden((h) => { const n = new Set(h); fresh.forEach((a) => n.delete(a.id)); return n })
    sirenSound()
    const names = [...new Set(fresh.map((a) => a.name || a.studentId))].slice(0, 3)
    setTimeout(() => { for (const n of names) speakHelp(helpMessage(n, teacherName)) }, first.current ? 300 : 2100)
    first.current = false
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      try {
        const nt = new Notification('🚨 도움 필요', { body: names.map((n) => helpMessage(n, teacherName)).join('\n'), tag: 'help-call', icon: '/apple-touch-icon.png' })
        nt.onclick = () => { window.focus() }
      } catch { /* 화면 안 사이렌으로 충분 */ }
    }
  }, [open, teacherName])

  // 30분 넘게 설명 완료가 안 된 것 → 명수쌤 개인톡 (알림마다 한 번)
  useEffect(() => { if (open.length) void remindOverdue(open, teacherName) }, [open, teacherName])

  const show = open.filter((a) => !hidden.has(a.id))
  if (!show.length) return null
  return (
    <div className="fixed inset-x-0 top-16 z-[60] mx-auto w-[min(760px,calc(100%-24px))]">
      <div className="siren-box max-h-[78vh] overflow-y-auto rounded-2xl border-4 bg-white p-3 shadow-2xl">
        {show.map((a) => {
          const msg = helpMessage(a.name || a.studentId, teacherName)
          return (
            <section key={a.id} className="mb-3 last:mb-0 rounded-xl border border-red-200 bg-red-50/60 p-3">
              <div className="flex items-center gap-3">
                <span className="siren-lamp inline-block h-12 w-12 shrink-0 rounded-full border-4 border-red-900" aria-hidden />
                <div className="min-w-0 grow">
                  <div className="text-xl font-black text-red-700">🚨 {msg}</div>
                  <div className="text-sm text-ink2">{hm(a.from)}~{hm(a.to)} 30분 동안 틀린 문제 <b className="text-red-700">{a.entries.length}개</b> · {alertTypes(a).slice(0, 3).join(', ')}</div>
                </div>
                <button type="button" onClick={() => speakHelp(msg)} title="다시 듣기" className="rounded-lg border border-line bg-white px-2 py-1 text-lg">🔊</button>
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button"
                  onClick={() => markHelpDone(a.id, { by: myName || email || undefined, studentId: a.studentId, from: a.from, to: a.to, keys: alertKeys(a), types: alertTypes(a) })}
                  className="rounded-xl bg-pine px-4 py-2 text-base font-black text-paper shadow">✅ 설명 완료</button>
                <button type="button" onClick={() => setPeek((p) => (p === a.id ? null : a.id))}
                  className="rounded-xl border border-line bg-white px-3 py-2 text-sm font-bold text-ink2">{peek === a.id ? '문제 접기' : `틀린 문제 ${a.entries.length}개 보기`}</button>
                <button type="button" onClick={() => nav('/wrong-call')} className="rounded-xl border border-line bg-white px-3 py-2 text-sm font-bold text-ink2">🆘 틀린 문제 화면</button>
                <div className="grow" />
                <button type="button" onClick={() => setHidden((h) => new Set(h).add(a.id))} className="rounded-xl px-3 py-2 text-sm text-ink2 hover:bg-paper2">잠시 닫기</button>
              </div>
              {peek === a.id && (
                <div className="mt-2 grid gap-2">
                  {a.entries.map((e) => <Item key={`${e.problemId}|${e.at}`} sid={a.studentId} e={e} />)}
                </div>
              )}
            </section>
          )
        })}
      </div>
    </div>
  )
}
