import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useStudentSelf, usePreview, PREVIEW_LOCK_TITLE } from './common'
import { useStore } from '../../lib/store'
import { studentQnaContext } from '../../lib/qnaContext'
import { QuickChips, joinAsk } from '../../components/student/AskProblemButton'
import {
  askQuestion, myQuestions, removeQuestion, markQnaRead, markSeen, QNA_READ_KEY, queueInfos,
  type Question, type QnaStatus, type QueueInfo,
} from '../../lib/qna'
import { pushBlocker, pushSupported, subscribeForAnswer } from '../../lib/qnaNotify'
import { SUPABASE_ON } from '../../lib/supabase'

// ── 질문함 — 모르는 문제를 찍어 올리면 해설 노트가 돌아온다 ────────────
// 흐름: 학생이 사진+질문 올림 → (명수쌤 맥의 워커가 해설 이미지 생성) → 여기 목록에 도착
// 데이터는 store 를 타지 않는다. 이유는 src/lib/qna.ts 머리말 참조(egress).

const BADGE: Record<QnaStatus, { t: string; c: string }> = {
  대기:    { t: '접수됨',        c: 'bg-paper2 text-ink2' },
  만드는중: { t: '해설 만드는 중', c: 'bg-amber-soft text-amber' },
  완료:    { t: '해설 도착',      c: 'bg-pine-soft text-pine-dark' },
  보류:    { t: '선생님 확인 중', c: 'bg-amber-soft text-amber' },
  실패:    { t: '다시 만드는 중', c: 'bg-amber-soft text-amber' },
}

export default function StudentQuestions() {
  const me = useStudentSelf()
  const preview = usePreview()
  const store = useStore()
  const [list, setList] = useState<Question[]>([])
  const [err, setErr] = useState('')
  const [loading, setLoading] = useState(true)
  const [open, setOpen] = useState(false)
  const [zoom, setZoom] = useState<Question | null>(null)
  const [줄, set줄] = useState<Map<string, QueueInfo>>(new Map())   // ⏳ 기다리는 질문의 대기 순서
  // 이 화면을 열기 «전» 까지 본 시각 — 그 뒤에 온 해설은 NEW 로 표시한다
  const [seenAt] = useState(() => {
    try { return localStorage.getItem(QNA_READ_KEY) || new Date(Date.now() - 3 * 86400_000).toISOString() } catch { return '' }
  })

  const load = useCallback(async () => {
    try {
      const l = await myQuestions(me.id)
      setList(l)
      setErr('')
      // 📬 머리 쪽 알림(빨간 숫자·딩동)과 같은 목록을 쓴다 — 서버를 두 번 부르지 않게
      try { window.dispatchEvent(new CustomEvent('qna:list', { detail: l })) } catch { /* 무시 */ }
      if (document.visibilityState === 'visible') {
        markQnaRead()
        // 👀 선생님 화면 「학생 확인」 — 처음 본 해설에만 한 번 적는다(미리보기 화면에서는 적지 않는다)
        if (!preview.on) void markSeen(l).catch(() => {})
      }
      // ⏳ 기다리는 질문이 있을 때만 대기 순서를 읽는다
      if (l.some(q => q.status === '대기' || q.status === '만드는중')) set줄(await queueInfos(l).catch(() => new Map()))
      else set줄(new Map())
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)) }
    finally { setLoading(false) }
  }, [me.id])

  useEffect(() => { void load() }, [load])
  // 다른 앱에 갔다가 돌아오면 바로 새로 본다(폰 알림을 눌러 들어온 경우 포함)
  useEffect(() => {
    const v = () => { if (document.visibilityState === 'visible') void load() }
    document.addEventListener('visibilitychange', v)
    return () => document.removeEventListener('visibilitychange', v)
  }, [load])

  // 아직 답을 기다리는 게 있을 때만 주기 확인 (없으면 서버를 두드리지 않는다)
  const waiting = list.some(q => q.status !== '완료')
  useEffect(() => {
    if (!waiting) return
    const t = setInterval(() => { void load() }, 20_000)
    return () => clearInterval(t)
  }, [waiting, load])

  if (!SUPABASE_ON) return (
    <Empty title="질문함" msg="이 기기는 오프라인(로컬) 모드예요. 인터넷에 연결된 계정으로 들어오면 질문을 보낼 수 있어요." />
  )

  return (
    <div>
      <div className="mb-4 flex items-center gap-3">
        <h1 className="text-xl font-black">질문함</h1>
        <div className="grow" />
        <button
          onClick={() => setOpen(true)}
          disabled={preview.on}
          title={preview.on ? PREVIEW_LOCK_TITLE : undefined}
          className="rounded-full bg-pine px-4 py-2 text-sm font-bold text-paper transition hover:brightness-110 disabled:opacity-40"
        >❓ 문제 찍어서 질문하기</button>
      </div>

      <p className="mb-2 text-sm text-ink2">
        모르는 문제를 사진으로 찍고 <b>어디가 막히는지</b> 적어 보내면, 그 질문에 맞춘 <b>해설 노트</b>를 만들어 드려요.
        <span className="text-ink2/70"> (AI가 만들고 선생님이 확인합니다)</span>
      </p>
      <p className="mb-4 rounded-xl bg-pine-soft/40 px-3.5 py-2.5 text-sm text-ink">
        💡 <b>학습지·채점 결과·승강제 문제</b>는 사진을 찍지 않아도 돼요 — 문제 옆 <b className="text-pine-dark">❓ 질문</b> 버튼을 누르면 그 문제가 그대로 와요.
      </p>

      {err && <div className="mb-4 rounded-2xl border border-line bg-amber-soft px-4 py-3 text-sm text-amber">{err}</div>}

      {loading ? (
        <div className="rounded-2xl border border-line bg-white px-4 py-14 text-center text-sm text-ink2">불러오는 중…</div>
      ) : list.length === 0 ? (
        <Empty title="" msg="아직 보낸 질문이 없어요. 학습지를 풀다 막히면 문제 옆 ❓ 버튼, 교재·시험지 문제는 사진으로 물어보세요." />
      ) : (
        <div className="grid gap-3">
          {list.map(q => (
            <Card key={q.id} q={q} line={줄.get(q.id)} fresh={q.status === '완료' && !!seenAt && (q.answeredAt ?? '') > seenAt}
                  onZoom={() => setZoom(q)} onDelete={async () => {
              if (!confirm('이 질문을 지울까요?')) return
              await removeQuestion(q.id); void load()
            }} />
          ))}
        </div>
      )}

      {open && <AskModal me={{ id: me.id, name: me.name }} 맥락={() => studentQnaContext(me, store)}
                         onClose={() => setOpen(false)} onDone={() => { setOpen(false); void load() }} />}
      {zoom?.answerUrl && <Lightbox url={zoom.answerUrl} onClose={() => setZoom(null)} />}
    </div>
  )
}

function Empty({ title, msg }: { title: string; msg: string }) {
  return (
    <div>
      {title && <h1 className="mb-4 text-xl font-black">{title}</h1>}
      <div className="rounded-2xl border border-line bg-white px-6 py-14 text-center text-sm text-ink2">{msg}</div>
    </div>
  )
}

function Card({ q, line, fresh, onZoom, onDelete }: { q: Question; line?: QueueInfo; fresh?: boolean; onZoom: () => void; onDelete: () => void }) {
  const b = BADGE[q.status] ?? BADGE.대기
  return (
    <div className={`rounded-2xl border bg-white p-4 ${fresh ? 'border-pine ring-4 ring-pine/15' : 'border-line'}`}>
      <div className="flex items-start gap-3">
        <img src={q.shotUrl} alt="올린 문제" className="h-20 w-20 shrink-0 rounded-xl border border-line object-cover" />
        <div className="min-w-0 grow">
          <div className="mb-1 flex items-center gap-2">
            <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${b.c}`}>{b.t}</span>
            {fresh && <span className="rounded-full bg-clay px-2 py-0.5 text-[11px] font-black text-white">NEW</span>}
            {q.problem && <span className="rounded-full bg-paper2 px-2 py-0.5 text-[11px] font-bold text-ink2" title={q.problem.label || q.problem.typeName}>📄 학습지 문제</span>}
            <span className="text-xs text-ink2/70">{fmt(q.createdAt)}</span>
            <div className="grow" />
            {q.status !== '완료' && (
              <button onClick={onDelete} className="text-xs text-ink2/60 hover:text-ink2">지우기</button>
            )}
          </div>
          <p className="whitespace-pre-wrap break-words text-sm text-ink">{q.text}</p>
        </div>
      </div>

      {q.status === '완료' && q.answerUrl && (
        <div className="mt-3">
          {/* 🔴 폰에서 가장 먼저 알고 싶은 셋을 «글로» 먼저 준다 — 이미지를 확대해 찾게 하지 않는다 */}
          {(q.card?.핵심 || q.card?.정답 || q.card?.다음 || q.answerText) && (
            <div className="mb-2.5 grid gap-1.5 rounded-xl bg-pine-soft/40 px-3.5 py-3 text-sm">
              {(q.card?.핵심 || q.answerText) &&
                <div><b className="text-pine-dark">💡 핵심</b> <span className="text-ink">{q.card?.핵심 || q.answerText}</span></div>}
              {q.card?.정답 &&
                <div><b className="text-pine-dark">✅ 정답</b> <span className="text-ink">{q.card.정답}</span></div>}
              {q.card?.다음 && (
                <div className="flex flex-wrap items-center gap-2">
                  <span><b className="text-pine-dark">👉 다음</b> <span className="text-ink">{q.card.다음}</span></span>
                  <Link to={q.problem?.typeId && q.problem.pid
                          ? `/student/mastery?type=${q.problem.typeId}&base=${encodeURIComponent(q.problem.pid)}`
                          : '/student/mastery'}
                        className="rounded-full bg-pine px-3 py-1 text-xs font-bold text-paper">바로 풀기</Link>
                </div>
              )}
            </div>
          )}
          <button onClick={onZoom} className="block w-full overflow-hidden rounded-xl border border-line">
            <img src={q.answerUrl} alt="해설 노트" className="w-full" />
          </button>
          <div className="mt-1.5 text-center text-xs text-ink2/70">눌러서 크게 보기</div>
        </div>
      )}

      {/* ✍️ T17 — 선생님이 질문함에서 글로 직접 답한 것(해설 그림 없음) */}
      {q.status === '완료' && !q.answerUrl && q.answerText && (
        <div className="mt-3 rounded-xl bg-pine-soft/40 px-3.5 py-3 text-sm">
          <div className="mb-1 text-xs font-bold text-pine-dark">✍️ 선생님 답</div>
          <p className="whitespace-pre-wrap break-words text-ink">{q.answerText}</p>
        </div>
      )}

      {q.status !== '완료' && (
        <div className="mt-3 rounded-xl bg-paper2 px-3 py-2.5 text-xs text-ink2">
          {q.status === '보류'
            ? '이 문제는 자동 검산이 딱 맞아떨어지지 않아서, 선생님이 직접 보고 계세요. 곧 답을 드릴게요.'
            : q.status === '실패'
            ? '해설을 만들다 막혀서 다시 시도하고 있어요. 오래 걸리면 선생님이 직접 답해 주실 거예요.'
            : `해설 노트를 만들고 있어요. 다 되면 이 화면에 그림으로 도착해요.${q.push ? ' 📲 도착하면 이 기기로 알림도 보내 드려요.' : ''}`}
          {line && (q.status === '대기' || q.status === '만드는중') && (
            <div className="mt-1.5 font-bold text-ink">
              {line.slots === 0
                ? '⏳ 해설 만드는 컴퓨터가 잠시 쉬고 있어요 — 선생님께 자동으로 알려 드렸어요.'
                : line.making
                ? `✏️ 지금 만들고 있어요 · 약 ${line.etaMin}분 뒤 도착`
                : line.ahead === 0
                ? `⏳ 곧 시작해요 · 약 ${line.etaMin}분 뒤 도착`
                : `⏳ 앞에 ${line.ahead}명 · 약 ${line.etaMin}분 뒤 도착`}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function AskModal({ me, 맥락, onClose, onDone }: {
  me: { id: string; name: string }; 맥락: () => string; onClose: () => void; onDone: () => void
}) {
  const [file, setFile] = useState<File | null>(null)
  const [url, setUrl] = useState('')
  const [text, setText] = useState('')
  const [picked, setPicked] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const pick = useRef<HTMLInputElement>(null)
  // 📲 해설 도착 폰 알림 — 켤 수 있는 기기면 기본으로 켠다. 못 켜는 기기는 이유만 작게 보인다
  const 막힘 = pushBlocker()
  const 켤수있음 = pushSupported() && !막힘 && (() => { try { return window.self === window.top } catch { return false } })()
  const [alarm, setAlarm] = useState(켤수있음)

  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])

  function choose(f: File | null) {
    if (!f) return
    if (url) URL.revokeObjectURL(url)
    setFile(f); setUrl(URL.createObjectURL(f)); setErr('')
  }

  async function send() {
    if (!file) { setErr('문제 사진을 먼저 찍어 주세요.'); return }
    const 글 = joinAsk(picked, text)
    if (글.length < 2) { setErr('막힌 곳을 하나 고르거나 한 줄 적어 주세요. 그래야 그 부분을 짚어 드려요.'); return }
    setBusy(true); setErr('')
    try {
      // 권한 창은 «누른 순간» 안에서만 뜬다 → 다른 await 보다 먼저 부른다. 8초 안에 안 되면 알림 없이 보낸다
      const push = alarm
        ? await Promise.race([subscribeForAnswer(), new Promise<undefined>(ok => setTimeout(() => ok(undefined), 8000))])
        : undefined
      await askQuestion({ studentId: me.id, studentName: me.name, text: 글, photo: file, context: 맥락(), push })
      onDone()
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); setBusy(false) }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-6" onClick={onClose}>
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-5 sm:rounded-3xl" onClick={e => e.stopPropagation()}>
        <div className="mb-3 flex items-center">
          <h2 className="text-lg font-black">문제 질문하기</h2>
          <div className="grow" />
          <button onClick={onClose} className="rounded-full px-3 py-1 text-sm text-ink2 hover:bg-paper2">닫기</button>
        </div>

        <input ref={pick} type="file" accept="image/*" capture="environment" className="hidden"
               onChange={e => choose(e.target.files?.[0] ?? null)} />

        {url ? (
          <button onClick={() => pick.current?.click()} className="mb-3 block w-full overflow-hidden rounded-2xl border border-line">
            <img src={url} alt="찍은 문제" className="max-h-72 w-full object-contain bg-paper2" />
          </button>
        ) : (
          <button onClick={() => pick.current?.click()}
            className="mb-3 flex h-40 w-full flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed border-line bg-paper2 text-sm text-ink2">
            <span className="text-3xl">📷</span>
            문제를 찍거나 사진을 고르세요
          </button>
        )}
        {url && <div className="mb-3 text-center text-xs text-ink2/70">사진을 누르면 다시 찍을 수 있어요</div>}

        <label className="mb-1.5 block text-sm font-bold">어디가 막히나요?</label>
        <QuickChips picked={picked} onToggle={s => setPicked(v => v.includes(s) ? v.filter(x => x !== s) : [...v, s])} />
        <textarea
          value={text} onChange={e => setText(e.target.value)} rows={3}
          placeholder="예) 4f'(x) 로 봐도 되나요? 아니면 치환해야 하나요? □ 안에 x 를 넣으면 왜 안 되는지 모르겠어요."
          className="mb-1 w-full resize-y rounded-2xl border border-line bg-white px-3.5 py-2.5 text-sm outline-none focus:border-pine"
        />
        <p className="mb-3 text-xs text-ink2/70">막히는 지점을 구체적으로 적을수록 해설이 정확해져요.</p>

        {켤수있음 ? (
          <label className="mb-3 flex items-center gap-2 rounded-xl bg-pine-soft/40 px-3 py-2.5 text-sm">
            <input type="checkbox" checked={alarm} onChange={e => setAlarm(e.target.checked)} className="h-4 w-4 accent-pine" />
            <span><b>📲 해설이 오면 폰 알림 받기</b> <span className="text-xs text-ink2/70">(앱을 닫아 둬도 와요)</span></span>
          </label>
        ) : 막힘 ? (
          <p className="mb-3 text-xs text-ink2/70">📲 {막힘} 이 화면을 열어 두면 도착할 때 바로 알려 드려요.</p>
        ) : null}

        {err && <div className="mb-3 rounded-xl bg-amber-soft px-3 py-2.5 text-sm text-amber">{err}</div>}

        <button onClick={send} disabled={busy}
          className="w-full rounded-full bg-pine py-3 text-sm font-bold text-paper transition hover:brightness-110 disabled:opacity-40">
          {busy ? '보내는 중…' : '질문 보내기'}
        </button>
      </div>
    </div>
  )
}

function Lightbox({ url, onClose }: { url: string; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 overflow-auto bg-black/80 p-3" onClick={onClose}>
      <div className="mx-auto max-w-5xl">
        <img src={url} alt="해설 노트" className="w-full rounded-xl bg-white" />
        <div className="py-4 text-center">
          <a href={url} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()}
             className="rounded-full bg-white/90 px-4 py-2 text-sm font-bold text-ink">원본 크기로 열기</a>
        </div>
      </div>
    </div>
  )
}

function fmt(iso: string): string {
  const d = new Date(iso)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`
}
