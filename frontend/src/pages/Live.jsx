import { useEffect, useRef, useState } from 'react'
import { analysedRect, capture, formatScore, loadDetector, score, sigmoid, verdictOf } from '../lib/engine'

const WORD = { ai: 'Looks generated', camera: 'Looks real', unclear: 'Unsure' }
const INK = { ai: '#d62839', camera: '#1e6b57', unclear: '#b7791f' }
const WINDOW_MS = 30000

export default function Live() {
  const video = useRef(null)
  const chart = useRef(null)
  const [status, setStatus] = useState('idle') // idle | loading | live | error
  const [detail, setDetail] = useState('')
  const [p, setP] = useState(null)
  const [dims, setDims] = useState(null)
  const stream = useRef(null)
  const history = useRef([])

  const stop = () => {
    stream.current?.getTracks().forEach((t) => t.stop())
    stream.current = null
    setStatus('idle'); setP(null)
  }
  useEffect(() => stop, [])

  const start = async () => {
    setStatus('loading'); setDetail('Asking for the camera')
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 } }, audio: false })
    } catch {
      setStatus('error'); setDetail('Camera access was blocked. Allow it in your browser’s site settings, then try again.')
      return
    }
    const v = video.current
    v.srcObject = stream.current
    await v.play()
    setDims({ w: v.videoWidth, h: v.videoHeight })
    setDetail('Loading the detector')
    try {
      await loadDetector(({ loaded, total }) => setDetail(`Loading the detector: ${(loaded / 1e6).toFixed(1)} of ${(total / 1e6).toFixed(0)} MB`))
    } catch {
      stop(); setStatus('error'); setDetail('The detector couldn’t be downloaded. Check your connection, then try again.')
      return
    }
    history.current = []
    setStatus('live')
  }

  // Score frames back to back: each new frame starts when the last one is done
  useEffect(() => {
    if (status !== 'live') return
    let alive = true
    ;(async () => {
      while (alive && stream.current) {
        const v = video.current
        const t0 = performance.now()
        const [z] = await score([capture(v, v.videoWidth, v.videoHeight)])
        if (!alive) break
        const pv = sigmoid(z)
        setP(pv)
        const now = performance.now()
        history.current.push([now, pv])
        history.current = history.current.filter(([t]) => now - t < WINDOW_MS)
        drawChart(chart.current, history.current, now)
        // About two readings a second is plenty, and leaves the CPU for everything else
        await new Promise((r) => setTimeout(r, Math.max(0, 450 - (performance.now() - t0))))
      }
    })()
    return () => { alive = false }
  }, [status])

  const r = dims && analysedRect(dims.w, dims.h)
  const v = p == null ? null : verdictOf(p)
  return (
    <main className="live">
      <section className="live-copy">
        <h1>Hold a face up to the camera.</h1>
        <p className="lede">
          Point it at yourself, or at a face on another screen or a printed photo, and watch the score move.
          The detector reads the square in the middle of the frame, about twice a second.
        </p>
        <div className="actions">
          {status === 'live' || status === 'loading'
            ? <button className="btn" onClick={stop}>Stop the camera</button>
            : <button className="btn primary" onClick={start}>Start the camera</button>}
        </div>
        {(status === 'loading' || status === 'error') && <p className={status === 'error' ? 'notice' : 'quiet'} role="status">{detail}</p>}
        <p className="quiet small">Frames are scored on your device and never stored. Photos of screens are harder to read, because the screen’s pixel grid adds its own pattern.</p>
      </section>

      <section className="live-stage">
        <div className="live-frame" style={dims ? { aspectRatio: `${dims.w} / ${dims.h}` } : undefined}>
          <video ref={video} muted playsInline />
          {r && (
            <span className="print-square live-square" style={{ left: `${(r.x / dims.w) * 100}%`, top: `${(r.y / dims.h) * 100}%`, width: `${(r.s / dims.w) * 100}%`, height: `${(r.s / dims.h) * 100}%`, '--ink': v ? INK[v] : '#fff' }} />
          )}
          {status !== 'live' && <p className="live-idle">{status === 'loading' ? detail : 'Camera off'}</p>}
        </div>
        <div className="live-read" aria-live="polite">
          <p className="score"><span className="num">{p == null ? '—' : formatScore(p)}</span><span className="unit">AI score, out of 100</span></p>
          <p className="live-word" style={{ color: v ? INK[v] : undefined }}>{v ? WORD[v] : 'Waiting for frames'}</p>
          <canvas ref={chart} className="live-chart" role="img" aria-label="AI score over the last 30 seconds" />
          <p className="quiet small">Last 30 seconds. The band marks the undecided zone, 15 to 85.</p>
        </div>
      </section>
    </main>
  )
}

function drawChart(c, pts, now) {
  if (!c) return
  const dpr = Math.min(2, window.devicePixelRatio)
  const w = c.clientWidth, h = c.clientHeight
  if (c.width !== w * dpr) { c.width = w * dpr; c.height = h * dpr }
  const ctx = c.getContext('2d')
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, w, h)
  const y = (p) => h - 4 - p * (h - 8)
  ctx.fillStyle = 'rgba(183,121,31,0.1)'
  ctx.fillRect(0, y(0.85), w, y(0.15) - y(0.85))
  ctx.strokeStyle = 'rgba(26,30,32,0.18)'; ctx.lineWidth = 1
  ctx.beginPath(); ctx.moveTo(0, y(0.5) + 0.5); ctx.lineTo(w, y(0.5) + 0.5); ctx.stroke()
  if (pts.length < 2) return
  ctx.strokeStyle = '#1a1e20'; ctx.lineWidth = 2; ctx.lineJoin = 'round'
  ctx.beginPath()
  pts.forEach(([t, p], i) => {
    const x = w - ((now - t) / WINDOW_MS) * w
    i ? ctx.lineTo(x, y(p)) : ctx.moveTo(x, y(p))
  })
  ctx.stroke()
}
