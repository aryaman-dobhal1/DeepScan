import { useEffect, useRef, useState } from 'react'
import { VIT_AI, VIT_MAYBE, analysedRect, capture, formatScore, loadDetector, score, sigmoid, verdictOf } from '../lib/engine'

const WORD = { ai: 'Looks generated', camera: 'No traces, not verified', unclear: 'Could be AI' }
const INK = { ai: '#d62839', camera: '#5b6467', unclear: '#b7791f' }
const WINDOW_MS = 30000

export default function Live() {
  const videoEl = useRef(null)
  const chart = useRef(null)
  const [status, setStatus] = useState('idle') // idle | loading | live | error
  const [detail, setDetail] = useState('')
  const [p, setP] = useState(null)
  const [dims, setDims] = useState(null)
  const [paused, setPaused] = useState(false)
  const [cams, setCams] = useState([])
  const [cam, setCam] = useState('')
  const [rate, setRate] = useState(null)
  const [facing, setFacing] = useState('user')
  const stream = useRef(null)
  const history = useRef([])

  const stop = () => {
    stream.current?.getTracks().forEach((t) => t.stop())
    stream.current = null
    setStatus('idle'); setP(null); setPaused(false); setRate(null)
  }
  useEffect(() => stop, [])

  const open = async (deviceId) => {
    stream.current?.getTracks().forEach((t) => t.stop())
    const video = deviceId ? { deviceId: { exact: deviceId }, width: { ideal: 1280 } } : { facingMode: 'user', width: { ideal: 1280 } }
    stream.current = await navigator.mediaDevices.getUserMedia({ video, audio: false })
    const track = stream.current.getVideoTracks()[0]
    const set = track.getSettings?.() || {}
    setCam(set.deviceId || deviceId || '')
    setFacing(set.facingMode === 'environment' ? 'environment' : 'user')
    const v = videoEl.current
    v.srcObject = stream.current
    await v.play()
    setDims({ w: v.videoWidth, h: v.videoHeight })
    // Labels are only readable once permission is granted
    const all = await navigator.mediaDevices.enumerateDevices()
    setCams(all.filter((d) => d.kind === 'videoinput'))
  }

  const switchCam = async (id) => {
    try { await open(id); history.current = [] } catch { setDetail('That camera couldn’t be opened. It may be in use by another app.') }
  }

  const start = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatus('error'); setDetail('This browser can’t use a camera here. Try a recent Chrome, Edge, Firefox or Safari over https.')
      return
    }
    setStatus('loading'); setDetail('Waiting for you to allow the camera')
    try {
      await open(cam || undefined)
    } catch (e) {
      setStatus('error')
      setDetail(
        e.name === 'NotAllowedError' ? 'Camera access was blocked. Allow it in your browser’s site settings (the icon next to the address), then try again.'
          : e.name === 'NotFoundError' || e.name === 'OverconstrainedError' ? 'No camera was found. Connect one, then try again.'
            : e.name === 'NotReadableError' ? 'The camera is busy in another app. Close that app, then try again.'
              : 'The camera couldn’t be started.',
      )
      return
    }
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
    if (status !== 'live' || paused) return
    let alive = true
    ;(async () => {
      let n = 0, since = performance.now()
      while (alive && stream.current) {
        const v = videoEl.current
        const t0 = performance.now()
        const [z] = await score([capture(v, v.videoWidth, v.videoHeight)])
        if (!alive) break
        const pv = sigmoid(z)
        setP(pv)
        const now = performance.now()
        history.current.push([now, pv])
        history.current = history.current.filter(([t]) => now - t < WINDOW_MS)
        drawChart(chart.current, history.current, now)
        if (++n % 4 === 0) { setRate((n / (now - since)) * 1000); n = 0; since = now }
        // About two readings a second is plenty, and leaves the CPU for everything else
        await new Promise((r) => setTimeout(r, Math.max(0, 450 - (performance.now() - t0))))
      }
    })()
    return () => { alive = false }
  }, [status, paused])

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
        {status === 'idle' && (
          <p className="permission small">
            Your browser will ask to use the camera. Frames are read on this device and thrown away straight after; nothing is recorded, saved or sent.
          </p>
        )}
        <div className="actions">
          {status === 'live' && <button className="btn primary" onClick={() => { const v = videoEl.current; paused ? v.play() : v.pause(); setPaused(!paused) }}>{paused ? 'Resume' : 'Pause'}</button>}
          {status === 'live' || status === 'loading'
            ? <button className="btn" onClick={stop}>Stop the camera</button>
            : <button className="btn primary" onClick={start}>{status === 'error' ? 'Try again' : 'Start the camera'}</button>}
        </div>
        {cams.length > 1 && status === 'live' && (
          <label className="field">
            <span>Camera</span>
            <select value={cam} onChange={(e) => switchCam(e.target.value)}>
              {cams.map((c, i) => <option key={c.deviceId} value={c.deviceId}>{c.label || `Camera ${i + 1}`}</option>)}
            </select>
          </label>
        )}
        {(status === 'loading' || status === 'error') && <p className={status === 'error' ? 'notice' : 'quiet'} role="status">{detail}</p>}
        <p className="quiet small">Photos of screens are harder to read, because the screen’s pixel grid adds its own pattern. A live score can jump between frames; watch the trend rather than any single reading.</p>
      </section>

      <section className="live-stage">
        <div className="live-frame" style={dims ? { aspectRatio: `${dims.w} / ${dims.h}` } : undefined}>
          <video ref={videoEl} muted playsInline className={facing === 'user' ? 'mirror' : ''} />
          {r && (
            <span className="print-square live-square" style={{ left: `${(r.x / dims.w) * 100}%`, top: `${(r.y / dims.h) * 100}%`, width: `${(r.s / dims.w) * 100}%`, height: `${(r.s / dims.h) * 100}%`, '--ink': v ? INK[v] : '#fff' }} />
          )}
          {status !== 'live' && <p className="live-idle">{status === 'loading' ? detail : 'Camera off'}</p>}
          {paused && <p className="live-paused">Paused</p>}
        </div>
        <div className="live-read" aria-live="polite">
          <p className="score"><span className="num">{p == null ? '—' : formatScore(p)}</span><span className="unit">AI score, out of 100</span></p>
          <p className="live-word" style={{ color: v ? INK[v] : undefined }}>{v ? WORD[v] : 'Waiting for frames'}</p>
          <canvas ref={chart} className="live-chart" role="img" aria-label="AI score over the last 30 seconds" />
          <p className="quiet small">Last 30 seconds. The band marks the could-be-AI zone, 5 to 30.{rate ? ` Reading ${rate.toFixed(1)} frames a second.` : ''}</p>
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
  ctx.fillRect(0, y(VIT_AI), w, y(VIT_MAYBE) - y(VIT_AI))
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
