import { useEffect, useRef } from 'react'

// 🎆 폭죽 — 화면 전체를 덮는 캔버스 불꽃놀이 (외부 라이브러리 없음)
//   big=true  : 정복(최종 암기 확인 통과) — 5초 동안 여러 발
//   big=false : 스테이지 통과 — 1.6초 동안 몇 발
//   화면을 막지 않는다(pointer-events: none). 끝나면 onDone.
export default function Fireworks({ big = true, onDone }: { big?: boolean; onDone?: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const cv = ref.current
    const ctx = cv?.getContext('2d')
    if (!cv || !ctx) { onDone?.(); return }
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const fit = () => { cv.width = window.innerWidth * dpr; cv.height = window.innerHeight * dpr }
    fit(); window.addEventListener('resize', fit)
    const W = () => cv.width, H = () => cv.height
    const colors = ['#ff5a5f', '#ffb400', '#00a699', '#4f8cff', '#b06cff', '#ff7ac6', '#ffe14d']
    type P = { x: number; y: number; vx: number; vy: number; life: number; max: number; c: string; r: number; trail?: boolean }
    const ps: P[] = []
    const burst = (x: number, y: number) => {
      const n = (big ? 70 : 40) * (reduce ? 0.4 : 1)
      const c = colors[Math.floor(Math.random() * colors.length)]
      const c2 = colors[Math.floor(Math.random() * colors.length)]
      for (let i = 0; i < n; i++) {
        const a = (Math.PI * 2 * i) / n + Math.random() * 0.2
        const sp = (2 + Math.random() * 4.5) * dpr * (big ? 1.15 : 0.9)
        ps.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0, max: 55 + Math.random() * 35, c: i % 3 ? c : c2, r: (1.6 + Math.random() * 1.8) * dpr })
      }
    }
    // 쏘아 올리는 로켓 → 꼭대기에서 터진다
    type R = { x: number; y: number; vy: number; ty: number }
    const rs: R[] = []
    const launch = () => rs.push({ x: W() * (0.15 + Math.random() * 0.7), y: H(), vy: -(11 + Math.random() * 5) * dpr, ty: H() * (0.15 + Math.random() * 0.35) })
    const total = big ? 5000 : 1600
    const t0 = performance.now()
    let nextLaunch = 0, raf = 0
    const tick = (t: number) => {
      const el = t - t0
      if (el < total - 900 && t >= nextLaunch) { launch(); if (big && Math.random() < 0.5) launch(); nextLaunch = t + (big ? 260 : 380) }
      ctx.globalCompositeOperation = 'destination-out'
      ctx.fillStyle = 'rgba(0,0,0,0.22)'
      ctx.fillRect(0, 0, W(), H())
      ctx.globalCompositeOperation = 'lighter'
      for (let i = rs.length - 1; i >= 0; i--) {
        const r = rs[i]; r.y += r.vy; r.vy *= 0.985
        ctx.fillStyle = '#fff6c2'; ctx.beginPath(); ctx.arc(r.x, r.y, 2.4 * dpr, 0, Math.PI * 2); ctx.fill()
        if (r.y <= r.ty || r.vy > -2) { burst(r.x, r.y); rs.splice(i, 1) }
      }
      for (let i = ps.length - 1; i >= 0; i--) {
        const p = ps[i]; p.life++; p.x += p.vx; p.y += p.vy; p.vy += 0.06 * dpr; p.vx *= 0.985; p.vy *= 0.985
        const a = Math.max(0, 1 - p.life / p.max)
        ctx.globalAlpha = a; ctx.fillStyle = p.c; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill()
        if (p.life >= p.max) ps.splice(i, 1)
      }
      ctx.globalAlpha = 1
      if (el < total || ps.length || rs.length) raf = requestAnimationFrame(tick)
      else onDone?.()
    }
    raf = requestAnimationFrame(tick)
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', fit) }
  }, [big])   // eslint-disable-line react-hooks/exhaustive-deps
  return <canvas ref={ref} aria-hidden className="pointer-events-none fixed inset-0 z-[60] h-full w-full" />
}
