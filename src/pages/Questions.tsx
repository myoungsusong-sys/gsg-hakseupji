import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { allQuestions, isTestQuestion, stuckMinutes, teacherAnswer, workerBeats, type Question, type QnaStatus, type WorkerBeat } from '../lib/qna'
import { SUPABASE_ON } from '../lib/supabase'
import { useStore } from '../lib/store'
import { opinionView } from '../lib/opinions'

// ── 선생님 질문함 — 학생이 올린 질문과 자동 생성된 해설 노트 ─────────
// 자동이 원칙이다(선생님이 먼저 눌러야 하는 일은 없다). 여기는 «보는» 곳이고,
// 자동으로 안 된 건(🔴 실패)만 선생님이 직접 답해 주시면 된다.

const BADGE: Record<QnaStatus, { t: string; c: string }> = {
  대기:    { t: '접수됨',       c: 'bg-paper2 text-ink2' },
  만드는중: { t: '만드는 중',    c: 'bg-amber-soft text-amber' },
  완료:    { t: '보냄',         c: 'bg-pine-soft text-pine-dark' },
  보류:    { t: '🟡 검증 불일치 — 직접 답변', c: 'bg-amber-soft text-amber' },
  실패:    { t: '🔴 직접 답변 필요', c: 'bg-rose-100 text-rose-700' },
}

export default function Questions() {
  const [list, setList] = useState<Question[]>([])
  const [err, setErr] = useState('')
  const [loading, setLoading] = useState(true)
  const [only, setOnly] = useState<'전체' | '처리 중' | '실패'>('전체')
  const [zoom, setZoom] = useState<string>('')
  const [beats, setBeats] = useState<WorkerBeat[] | undefined>(undefined)   // undefined = 아직 못 읽음 · 워커 맥마다 하나

  const load = useCallback(async () => {
    try { setList((await allQuestions(150)).filter(q => !isTestQuestion(q))); setErr('') }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)) }
    finally { setLoading(false) }
    try { setBeats(await workerBeats()) } catch { setBeats([]) }
  }, [])

  useEffect(() => { void load() }, [load])
  useEffect(() => {
    const t = setInterval(() => { void load() }, 30_000)
    return () => clearInterval(t)
  }, [load])

  // 👤 학생별 — 주소 ?student=<id> (알림센터·학생 정보 창에서 바로 온다)
  const [params, setParams] = useSearchParams()
  const 학생 = params.get('student') || ''
  const 학생들 = useMemo(() => {
    const m = new Map<string, { id: string; name: string; 전체: number; 보냄: number; 못보냄: number; 최근: string }>()
    for (const q of list) {
      const r = m.get(q.studentId) ?? { id: q.studentId, name: q.studentName, 전체: 0, 보냄: 0, 못보냄: 0, 최근: '' }
      r.전체++
      if (q.status === '완료') r.보냄++
      if (q.status === '실패' || q.status === '보류' || stuckMinutes(q) > 0) r.못보냄++
      if (q.createdAt > r.최근) r.최근 = q.createdAt
      m.set(q.studentId, r)
    }
    return [...m.values()].sort((a, b) => b.못보냄 - a.못보냄 || b.최근.localeCompare(a.최근))
  }, [list])
  const 고른 = 학생들.find(x => x.id === 학생)
  const 보임 = list.filter(q => (!학생 || q.studentId === 학생) && (
    only === '전체' ? true : only === '실패' ? (q.status === '실패' || q.status === '보류' || stuckMinutes(q) > 0) : q.status !== '완료'))
  const 실패수 = list.filter(q => q.status === '실패' || q.status === '보류').length
  const 진행수 = list.filter(q => q.status === '대기' || q.status === '만드는중').length

  if (!SUPABASE_ON) return <div className="p-6 text-sm text-ink2">클라우드 모드에서만 볼 수 있어요.</div>

  return (
    <div className="mx-auto w-full max-w-5xl px-6 py-6">
      <div className="mb-4 flex items-center gap-3">
        <h1 className="text-xl font-black">질문함</h1>
        <span className="text-sm text-ink2">학생이 올린 문제에 해설 노트를 자동으로 만들어 보냅니다</span>
        <div className="grow" />
        {(['전체', '처리 중', '실패'] as const).map(t => (
          <button key={t} onClick={() => setOnly(t)}
            className={`rounded-full px-3.5 py-1.5 text-sm font-bold transition ${
              only === t ? 'bg-pine text-paper' : 'border border-line bg-white text-ink2 hover:text-ink'}`}>
            {t}{t === '실패' && 실패수 ? ` ${실패수}` : t === '처리 중' && 진행수 ? ` ${진행수}` : ''}
          </button>
        ))}
      </div>

      <StudentOpinions />

      {beats === undefined ? null : beats.length === 0 ? <WorkerStatus beat={null} />
        // 하루 넘게 소식 없는 맥(치운 맥)은 숨긴다 — 전부 그렇다면 가장 최근 것 하나만 🔴 로 보인다
        : (beats.filter(b => Date.now() - Date.parse(b.at) < 86400_000).length
            ? beats.filter(b => Date.now() - Date.parse(b.at) < 86400_000) : beats.slice(0, 1))
            .map(b => <WorkerStatus key={b.host ?? b.at} beat={b} />)}

      {학생들.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs font-bold text-ink2">👤 학생별</span>
          <button onClick={() => setParams({})}
            className={`rounded-full px-3 py-1 text-xs font-bold ${!학생 ? 'bg-ink text-paper' : 'border border-line bg-white text-ink2 hover:text-ink'}`}>전체</button>
          {학생들.map(x => (
            <button key={x.id} onClick={() => setParams(학생 === x.id ? {} : { student: x.id })}
              title={`질문 ${x.전체} · 보냄 ${x.보냄}${x.못보냄 ? ` · 못 보냄 ${x.못보냄}` : ''}`}
              className={`rounded-full px-3 py-1 text-xs font-bold ${학생 === x.id ? 'bg-pine text-paper'
                : x.못보냄 ? 'border border-rose-200 bg-rose-50 text-rose-700' : 'border border-line bg-white text-ink2 hover:text-ink'}`}>
              {x.name} {x.보냄}/{x.전체}{x.못보냄 ? ` · 🔴${x.못보냄}` : ''}
            </button>
          ))}
        </div>
      )}
      {고른 && (
        <div className="mb-4 rounded-2xl border border-line bg-white px-4 py-3 text-sm">
          <b>{고른.name}</b> 학생 — 질문 {고른.전체}건 · 해설 보냄 {고른.보냄}건
          {고른.못보냄 > 0 && <span className="ml-1 font-bold text-rose-700">· 아직 못 보냄 {고른.못보냄}건</span>}
        </div>
      )}

      {실패수 > 0 && (
        <div className="mb-4 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          🔴 자동 검증을 통과하지 못한 질문이 <b>{실패수}건</b> 있습니다. 학생에게 <b>보내지 않았습니다</b> — 선생님이 직접 답해 주세요.
        </div>
      )}
      {err && <div className="mb-4 rounded-2xl border border-line bg-amber-soft px-4 py-3 text-sm text-amber">{err}</div>}

      {loading ? (
        <div className="rounded-2xl border border-line bg-white px-4 py-14 text-center text-sm text-ink2">불러오는 중…</div>
      ) : 보임.length === 0 ? (
        <div className="rounded-2xl border border-line bg-white px-4 py-14 text-center text-sm text-ink2">
          {only === '전체' ? '아직 올라온 질문이 없습니다.' : '해당하는 질문이 없습니다.'}
        </div>
      ) : (
        <div className="grid gap-3">
          {보임.map(q => {
            const b = BADGE[q.status] ?? BADGE.대기
            return (
              <div key={q.id} className="rounded-2xl border border-line bg-white p-4">
                <div className="flex items-start gap-3">
                  <button onClick={() => setZoom(q.shotUrl)} className="shrink-0">
                    <img src={q.shotUrl} alt="문제" className="h-20 w-20 rounded-xl border border-line object-cover" />
                  </button>
                  <div className="min-w-0 grow">
                    <div className="mb-1 flex flex-wrap items-center gap-2">
                      <b className="text-sm">{q.studentName}</b>
                      <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${b.c}`}>{b.t}</span>
                      <span className="text-xs text-ink2/70">{fmt(q.createdAt)}</span>
                      {typeof q.tries === 'number' && q.tries > 0 && q.status !== '완료' &&
                        <span className="text-xs text-ink2/70">재시도 {q.tries}</span>}
                      {stuckMinutes(q) > 0 &&
                        <span className="rounded-full bg-rose-100 px-2 py-0.5 text-xs font-bold text-rose-700">⏰ {stuckMinutes(q)}분째 못 받음</span>}
                    </div>
                    <p className="whitespace-pre-wrap break-words text-sm text-ink">{q.text}</p>
                    {/* 📄 앱 문제에서 바로 물은 질문 — 어디 문제인지·앱 정답·학생 답(보류 판단용) */}
                    {q.problem && (
                      <p className="mt-1 text-xs text-ink2">
                        📄 {q.problem.label || q.problem.typeName || '학습지 문제'}
                        {q.problem.where ? ` · ${q.problem.where}` : ''}
                        {q.problem.answer ? ` · 앱 정답 ${q.problem.answer}` : ''}
                        {q.problem.studentAnswer ? ` · 학생 답 ${q.problem.studentAnswer}${q.problem.correct === false ? '(틀림)' : q.problem.correct === true ? '(맞음)' : ''}` : ''}
                      </p>
                    )}
                    {q.answerText && <p className="mt-1 text-sm text-pine-dark">💡 {q.answerText}</p>}
                    {q.status === '완료' && q.answeredAt && (
                      <p className="mt-1 text-xs text-ink2">
                        📤 전송 {fmt(q.answeredAt)}
                        {q.takenAt && <> · {Math.max(1, Math.round((Date.parse(q.answeredAt) - Date.parse(q.takenAt)) / 60_000))}분 만에</>}
                        {' · '}{q.pushResult === '보냄' ? '📲 폰 알림 보냄'
                          : q.pushResult === '구독 없음' ? '앱 안 알림(학생이 폰 알림을 안 켬)'
                          : q.pushResult ? `📲 폰 알림 못 보냄 — 앱 안 알림만` : '앱 안 알림'}
                        {' · '}{q.seenAt ? <span className="font-bold text-pine-dark">👀 학생 확인 {fmt(q.seenAt)}</span> : <span className="text-amber">아직 안 봄</span>}
                      </p>
                    )}
                    {q.status !== '완료' && q.error && <p className="mt-1 break-words text-xs text-rose-600">{q.error}</p>}
                    {q.answeredBy === '선생님' && <p className="mt-1 text-xs font-bold text-pine-dark">✍️ 선생님이 직접 답함</p>}
                    {(q.status === '실패' || q.status === '보류') && <DirectAnswer q={q} onDone={() => void load()} />}
                  </div>
                  {q.answerUrl && (
                    <button onClick={() => setZoom(q.answerUrl!)} className="shrink-0">
                      <img src={q.answerUrl} alt="해설" className="h-20 w-32 rounded-xl border border-line object-cover" />
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {zoom && (
        <div className="fixed inset-0 z-50 overflow-auto bg-black/80 p-4" onClick={() => setZoom('')}>
          <img src={zoom} alt="크게 보기" className="mx-auto max-w-6xl rounded-xl bg-white" />
        </div>
      )}
    </div>
  )
}

// ✍️ 정밀점검 T17 — 배지가 «직접 답변 필요»라고만 하고 답할 단추가 없었다. 글로 답해 학생 질문함에 보낸다.
function DirectAnswer({ q, onDone }: { q: Question; onDone: () => void }) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState(q.problem?.answer ? `정답은 ${q.problem.answer} 입니다. ` : '')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  if (!open) return (
    <button onClick={() => setOpen(true)} data-direct-answer={q.id}
      className="mt-2 rounded-lg border border-pine px-3 py-1.5 text-xs font-bold text-pine-dark hover:bg-pine-soft">✍️ 직접 답변하기</button>
  )
  async function send() {
    setBusy(true); setMsg('')
    try {
      const ok = await teacherAnswer(q, text)
      if (ok) { setOpen(false); onDone() }
      else { setMsg('그 사이 자동 해설이 먼저 갔거나 다시 만드는 중이라 보내지 않았어요. 새로 고친 목록을 확인해 주세요.'); onDone() }
    } catch (e) { setMsg(e instanceof Error ? e.message : String(e)) }
    finally { setBusy(false) }
  }
  return (
    <div className="mt-2 rounded-xl border border-line bg-paper2/50 p-2.5">
      <textarea value={text} onChange={e => setText(e.target.value)} rows={3} maxLength={2000} autoFocus
        placeholder="학생에게 보낼 답 — 핵심 한두 줄과 정답" className="w-full rounded-lg border border-line bg-white p-2 text-sm" />
      <div className="mt-1.5 flex items-center gap-2">
        <button onClick={() => void send()} disabled={busy || !text.trim()}
          className="rounded-lg bg-pine px-3 py-1.5 text-xs font-bold text-paper disabled:opacity-40">{busy ? '보내는 중…' : '학생에게 보내기'}</button>
        <button onClick={() => setOpen(false)} className="text-xs text-ink2 hover:text-ink">취소</button>
        <span className="text-[11px] text-ink2">학생 질문함에 글로 도착합니다(폰 알림은 안 갑니다).</span>
      </div>
      {msg && <p className="mt-1 text-xs text-rose-600">{msg}</p>}
    </div>
  )
}

function fmt(iso: string): string {
  const d = new Date(iso)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`
}


// ── 워커(아이맥) 상태 — 워커가 5분마다·단계가 바뀔 때 보고한다 (2026-09-22) ─────────
// 두 맥을 직접 잇지 않는다. 워커가 서버(wcfg_qna_beat)에 쓰고, 선생님 앱·다른 맥이 읽는다.
function WorkerStatus({ beat }: { beat: WorkerBeat | null | undefined }) {
  const [open, setOpen] = useState(false)
  if (beat === undefined) return null
  const 분 = beat ? Math.floor((Date.now() - Date.parse(beat.at)) / 60_000) : Infinity
  const 톤 = !beat || 분 >= 30 ? 'red' : 분 >= 8 || beat.상태 === '오류' ? 'amber' : 'green'
  const 색 = 톤 === 'red' ? 'border-rose-200 bg-rose-50 text-rose-700'
    : 톤 === 'amber' ? 'border-amber/40 bg-amber-soft/60 text-ink' : 'border-pine/30 bg-pine-soft/50 text-ink'
  const 제목 = !beat ? '🔴 워커가 아직 한 번도 보고하지 않았습니다 (아이맥 워커가 꺼져 있거나 설치 전)'
    : 분 >= 30 ? `🔴 워커 신호가 ${분 >= 120 ? Math.floor(분 / 60) + '시간' : 분 + '분'}째 없습니다 — ${beat.host ?? '워커 맥'}이 꺼졌거나 인터넷이 끊겼을 수 있어요`
    : 분 >= 8 ? `🟡 워커 신호가 ${분}분째 늦습니다 (${beat.host ?? '워커 맥'})`
    : `🟢 워커 정상 · ${beat.host ?? '워커 맥'} · ${분 < 1 ? '방금' : 분 + '분 전'} 신호 · ${beat.상태 ?? ''}`
  const 오늘 = beat?.오늘
  return (
    <div className={`mb-4 rounded-2xl border px-4 py-3 text-sm ${색}`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <b>{제목}</b>
        {beat?.작업?.length
          ? <span>· 지금 {beat.작업.map(w => `[${w.칸}] ${w.학생 ?? ''} ${w.단계 ?? ''}`).join(' · ')}</span>
          : beat?.현재?.질문 && <span>· 지금 {beat.현재.학생 ?? ''} 질문 {beat.현재.단계 ?? ''}</span>}
        {!!beat && (beat.동시 ?? 1) > 1 && <span className="text-ink2">· 동시 {beat.동시}칸</span>}
        {오늘 && <span className="text-ink2">· 오늘 보냄 {오늘.완료 ?? 0} · 보류 {오늘.보류 ?? 0} · 실패 {오늘.실패 ?? 0}</span>}
        <div className="grow" />
        {beat && (
          <button onClick={() => setOpen(o => !o)} className="rounded-lg border border-line bg-white px-2.5 py-1 text-xs font-semibold text-ink2 hover:text-ink">
            {open ? '접기' : `기록 보기${beat.최근오류?.length ? ` · 오류 ${beat.최근오류.length}` : ''}`}
          </button>
        )}
      </div>
      {open && beat && (
        <div className="mt-3 grid gap-3 text-xs text-ink">
          {!!beat.최근오류?.length && (
            <div>
              <div className="mb-1 font-bold text-rose-700">최근 오류</div>
              {beat.최근오류.slice().reverse().map((e, i) => (
                <div key={i} className="font-mono"><span className="text-ink2">{e.at.slice(5, 16).replace('T', ' ')}</span> {e.글}
                  {e.화면 && <a href={e.화면} target="_blank" rel="noreferrer" className="ml-1.5 font-sans font-semibold text-pine-dark underline">📷 화면</a>}</div>
              ))}
            </div>
          )}
          {!!beat.최근기록?.length && (
            <div>
              <div className="mb-1 font-bold">최근 기록</div>
              <pre className="whitespace-pre-wrap rounded-lg bg-white/70 p-2 font-mono text-[11px] leading-relaxed">{beat.최근기록.join('\n')}</pre>
            </div>
          )}
          <div className="text-ink2">워커 시작 {beat.시작?.slice(0, 16).replace('T', ' ') ?? '-'} · 설정 v{beat.설정버전 ?? '-'}</div>
        </div>
      )}
    </div>
  )
}

// ── 💬 학생 의견 — 정밀점검 S13 (12/01). 학생앱 «의견 남기기»가 여기로 온다(예전엔 학생 기기에만 쌓였다).
//    안 읽은 것부터, 읽은 것은 접어 둔다. «확인»은 표시만 바꾸고 지우지 않는다.
function StudentOpinions() {
  const { studentOpinions, students, markOpinionRead } = useStore()
  const [showRead, setShowRead] = useState(false)
  const ids = useMemo(() => new Set(students.map(s => s.id)), [students])
  const { unread, read } = useMemo(() => opinionView(studentOpinions, ids), [studentOpinions, ids])
  if (unread.length + read.length === 0) return null
  const row = (o: (typeof unread)[number]) => {
    const full = studentOpinions[o.id]
    return (
      <div key={o.id} className={`flex items-start gap-3 rounded-xl border px-3 py-2 text-sm ${o.readAt ? 'border-line bg-white text-ink2' : 'border-pine/30 bg-pine-soft/40'}`}>
        <div className="min-w-0 grow">
          <div className="text-xs text-ink2"><b className="text-ink">{full?.name}</b> · {new Date(o.at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</div>
          <div className="whitespace-pre-wrap break-words">{full?.text}</div>
        </div>
        <button onClick={() => markOpinionRead(o.id, !o.readAt)}
          className="shrink-0 rounded-lg border border-line bg-white px-2.5 py-1 text-xs font-semibold text-ink2 hover:text-ink">
          {o.readAt ? '안 읽음으로' : '✓ 확인'}
        </button>
      </div>
    )
  }
  return (
    <div className="mb-4 rounded-2xl border border-line bg-paper2/40 p-4">
      <div className="mb-2 flex items-center gap-2">
        <b>💬 학생 의견</b>
        <span className="text-sm text-ink2">학생앱 «의견 남기기» · 안 읽음 {unread.length}</span>
        <div className="grow" />
        {read.length > 0 && (
          <button onClick={() => setShowRead(v => !v)} className="text-xs font-semibold text-ink2 underline">
            {showRead ? '읽은 것 접기' : `읽은 것 ${read.length}개 보기`}
          </button>
        )}
      </div>
      <div className="grid gap-2">
        {unread.slice(0, 30).map(row)}
        {showRead && read.slice(0, 50).map(row)}
      </div>
    </div>
  )
}
