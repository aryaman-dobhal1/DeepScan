import { forwardRef, useImperativeHandle, useMemo, useRef } from 'react'
import gsap from 'gsap'

/** A loop of grease pencil around the strongest evidence, drawn the way a hand would: one and a bit turns, never closed neatly. */
function loopPath(cx, cy, r) {
  const pts = []
  const turns = 1.14
  const n = 72
  for (let i = 0; i <= n; i++) {
    const t = i / n
    const a = -2.2 + t * turns * Math.PI * 2
    const wobble = 1 + 0.06 * Math.sin(t * 9.1) + 0.035 * Math.sin(t * 23.7 + 1.3)
    const rr = r * wobble * (1 + 0.1 * t) // spirals out slightly, like a real pencil stroke
    pts.push([cx + Math.cos(a) * rr * 1.08, cy + Math.sin(a) * rr * 0.92])
  }
  return 'M' + pts.map((p) => p.map((v) => v.toFixed(2)).join(' ')).join(' L')
}

const GreaseRing = forwardRef(function GreaseRing({ x, y, color }, ref) {
  const path = useRef(null)
  const d = useMemo(() => loopPath(x * 100, y * 100, 15), [x, y])
  useImperativeHandle(ref, () => ({
    draw(instant) {
      const el = path.current
      if (!el) return
      const len = el.getTotalLength()
      gsap.fromTo(el, { strokeDasharray: len, strokeDashoffset: len, opacity: 1 }, { strokeDashoffset: 0, duration: instant ? 0 : 0.9, ease: 'power2.inOut' })
    },
  }))
  return (
    <svg className="ring" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <path ref={path} d={d} stroke={color} opacity="0" />
    </svg>
  )
})
export default GreaseRing
