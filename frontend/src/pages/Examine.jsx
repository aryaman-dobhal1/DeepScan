import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import gsap from 'gsap'
import Spectrum from '../components/Spectrum'
import Home from '../components/Home'
import Batch from '../components/Batch'
import { VIT_AI, VIT_MAYBE, analysedRect, capture, captureRect, device, examine, explain, formatScore, loadDetector, score, sigmoid, spectrum, verdictOf } from '../lib/engine'
import { decide, readProvenance } from '../lib/provenance'
import { focus, hotspot, regionName, sentence, supportMap } from '../lib/explain'
import { MediaError, clock, fileKind, openImage, sampleVideo } from '../lib/media'
import { addCase, getCase, packBytes, thumb, unpackBytes } from '../lib/caselog'
import { describe } from '../lib/info'
import { setMood } from '../lib/mood'

// three.js only loads once a print is on the table; it is fetched while the visitor reads the intro
const loadInspector = () => import('../components/Inspector')
const Inspector = lazy(loadInspector)
const Bench = lazy(() => import('../components/Bench'))
if (typeof window !== 'undefined') (window.requestIdleCallback || setTimeout)(() => loadInspector())

export const INK = { ai: '#d62839', camera: '#5b6467', unclear: '#b7791f' }
const HEADLINE = {
  ai: 'This picture was most likely made by a generator.',
  camera: 'No AI traces found. That doesn’t make it real.',
  unclear: 'This could be AI. DeepScan can’t rule it out.',
}

const WHY = {
  generated: 'The file’s own metadata says it was made by a generative AI tool.',
  'ai-edit': 'The file’s own metadata says part of it was made or changed with generative AI.',
  edited: 'The detector found no generator traces, but the file records that it was edited after it was made, so DeepScan won’t call it untouched.',
  weak: 'The detector found faint signs of a generator, not enough to be sure. Many generated pictures, especially reposted memes, only show this much.',
}
const MIN_DARK_MS = 1400
const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

const STEPS = [
  { key: 'load', label: 'Loading the detector' },
  { key: 'read', label: 'Reading the whole image' },
  { key: 'sweep', label: 'Blurring each area in turn to see what matters' },
  { key: 'freq', label: 'Reading the frequency fingerprint' },
]

/** Evidence for one picture: where the detector looked, in the words of the verdict. */
function evidenceFrom(map, grid, base, verdict) {
  const support = supportMap(map, verdict)
  const spot = hotspot(support, grid)
  const concentrated = focus(support) > 0.5
  return { map, grid, base, support, spot, concentrated, text: sentence(verdict, regionName(spot.index, grid), concentrated) }
}

/** 256² → 128² by averaging, so a spectrum fits comfortably in the case log. */
function half(a) {
  const n = Math.sqrt(a.length), m = n / 2
  const out = new Uint8ClampedArray(m * m)
  for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) {
    const i = 2 * y * n + 2 * x
    out[y * m + x] = (a[i] + a[i + 1] + a[i + n] + a[i + n + 1]) / 4
  }
  return out
}

export default function Examine() {
  const [phase, setPhase] = useState('table') // table | batch | dark | result | error
  const [batch, setBatch] = useState(null)
  const [media, setMedia] = useState(null) // { el, w, h, name, kind, frames?, sample?, info?, preset? }
  const [steps, setSteps] = useState({})
  const [sweep, setSweep] = useState(null)
  const [result, setResult] = useState(null)
  const [error, setError] = useState(null)
  const [dragging, setDragging] = useState(false)
  const [frame, setFrame] = useState(0) // which video frame is on the print
  const [busyFrame, setBusyFrame] = useState(null)
  const [focus, setFocus] = useState(null) // the square the evidence is mapped on, once the views are read

  const insp = useRef(null)
  const fromRect = useRef(null)
  const sideRef = useRef(null)
  const run = useRef(0)
  const location = useLocation()
  const navigate = useNavigate()

  const step = (key, patch) => setSteps((s) => ({ ...s, [key]: { ...s[key], ...patch } }))

  const lightsOff = (on) => document.documentElement.classList.toggle('lights-off', on)
  useEffect(() => () => { lightsOff(false); setMood('table') }, [])
  useEffect(() => {
    setMood(phase === 'dark' ? 'dark' : phase === 'result' && result ? result.verdict : 'table')
  }, [phase, result])

  /** Open a file or sample, then hand it to the darkroom. */
  const begin = useCallback(async (input, originEl) => {
    setError(null)
    fromRect.current = originEl?.getBoundingClientRect() || null
    try {
      let m
      if (input.files?.length > 1) {
        setBatch(input.files); setPhase('batch'); return
      }
      if (input.files) input = { file: input.files[0] }
      if (input.canvas) {
        const c = input.canvas
        m = { kind: 'image', el: c, w: c.width, h: c.height, name: input.name }
        m.info = await describe(null, c.width, c.height, { name: input.name, type: 'Crop' })
      } else if (input.sample) {
        m = { ...(await openImage(input.sample.src, 'Sample print')), sample: input.sample }
        m.info = await describe(null, m.w, m.h, { name: 'Sample print', type: 'JPEG' })
      } else {
        const file = input.file
        const kind = fileKind(file)
        if (!kind) throw new MediaError(`“${file.name}” isn’t a photo or video. DeepScan reads JPG, PNG, WebP, MP4 and WebM.`)
        const url = URL.createObjectURL(file)
        if (kind === 'image') {
          m = await openImage(url, file.name)
          ;[m.info, m.provenance] = await Promise.all([describe(file, m.w, m.h), readProvenance(file)])
        } else {
          setSteps({}); setMedia(null); setPhase('dark'); lightsOff(true)
          m = await sampleVideo(url, file.name, 12, (i, n) => step('read', { detail: `Pulling frame ${i} of ${n}` }))
          m.el = m.frames[0].el
          m.info = await describe(file, m.w, m.h, { duration: clock(m.duration, m.duration < 20) })
        }
      }
      setSteps({}); setResult(null); setSweep(null); setFrame(0); setFocus(null)
      setMedia(m)
      setPhase('dark')
      lightsOff(true)
    } catch (e) {
      lightsOff(false)
      setError(e instanceof MediaError ? e.message : 'That file couldn’t be opened.')
      setPhase('table')
    }
  }, [])

  // Shared from another app through the installed app's share sheet (the service worker parks the file)
  useEffect(() => {
    if (!new URLSearchParams(location.search).has('shared') || !('caches' in window)) return
    navigate('/', { replace: true })
    ;(async () => {
      const cache = await caches.open('deepscan-share')
      const res = await cache.match('/shared-file')
      if (!res) return setError('The shared file didn’t arrive. Try sharing it again, or drop it here.')
      await cache.delete('/shared-file')
      const blob = await res.blob()
      begin({ file: new File([blob], decodeURIComponent(res.headers.get('x-name') || 'Shared%20file'), { type: blob.type }) })
    })()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Reopen a case from the log: its stored print and evidence go straight back on the table
  useEffect(() => {
    const id = location.state?.reopen
    if (!id) return
    navigate('.', { replace: true, state: null })
    const c = getCase(id)
    if (!c?.print) return setError('That case was saved without its print, so it can’t be reopened. Examine the file again.')
    ;(async () => {
      const m = await openImage(c.print, c.name)
      const spec = c.spectrum && { log: unpackBytes(c.spectrum.log), lin: unpackBytes(c.spectrum.lin) }
      const ev = c.map ? evidenceFrom(c.map, c.grid, c.base, verdictOf(c.p)) : null
      setSteps({}); setResult(null); setFrame(0)
      setMedia({ ...m, kind: 'image', reopened: c, info: c.info, preset: { p: c.p, verdict: c.verdict, why: c.why, focus: c.focus, provenance: c.provenance, ev: { 0: ev }, spectrum: spec, seconds: c.seconds, device: c.device, timeline: c.frames } })
      setPhase('dark')
    })()
  }, [location.state]) // eslint-disable-line react-hooks/exhaustive-deps

  // The examination itself. Runs once the print is mounted in the darkroom.
  useEffect(() => {
    if (phase !== 'dark' || !media || result) return
    const id = ++run.current
    const live = () => run.current === id
    const u = () => insp.current?.uniforms
    const t0 = performance.now()

    ;(async () => {
      try {
        // Lights off, blank paper in the tray (three.js may still be arriving)
        while (!u() && live()) await new Promise((r) => requestAnimationFrame(r))
        if (!live()) return

        if (media.preset) {
          const ev = media.preset.ev[0]
          u().uInk.value.set(INK[media.preset.verdict])
          if (ev) insp.current.setHeat(ev.support, ev.grid)
          u().uSafe.value = 0.6; u().uDev.value = 0.4
          setFocus(media.preset.focus || null)
          setResult({ ...media.preset, frames: null })
          setPhase('result')
          return
        }

        lightsOff(true)
        const un = u()
        un.uSafe.value = 1; un.uDev.value = 0; un.uHeatAmt.value = 0
        if (fromRect.current && !reduced()) flipFrom(insp.current.element, fromRect.current)

        step('load', { state: 'active' })
        const tl = performance.now()
        await loadDetector(({ loaded, total }) => {
          step('load', { detail: `${(loaded / 1e6).toFixed(1)} of ${(total / 1e6).toFixed(0)} MB, first visit only` })
        })
        if (!live()) return
        step('load', { state: 'done', ms: performance.now() - tl, detail: performance.now() - tl > 2500 ? 'Downloaded and saved for next time' : 'Opened from this device' })

        // Score: one image, or every sampled frame of a video
        step('read', { state: 'active' })
        const tr = performance.now()
        let key = media.el, frames = null, base, pick = 0, ex = null
        if (media.kind === 'video') {
          const caps = media.frames.map((f) => capture(f.el, media.w, media.h))
          const out = []
          for (let i = 0; i < caps.length; i += 4) {
            out.push(...(await score(caps.slice(i, i + 4))))
            if (!live()) return
            step('read', { detail: `${Math.min(i + 4, caps.length)} of ${caps.length} frames` })
          }
          const sorted = [...out].sort((a, b) => a - b)
          const median = sorted[Math.floor(sorted.length / 2)]
          // Show the frame that best represents the verdict
          const vd = verdictOf(sigmoid(median))
          pick = vd === 'ai' ? out.indexOf(Math.max(...out)) : vd === 'camera' ? out.indexOf(Math.min(...out)) : out.indexOf(median)
          frames = {
            list: media.frames.map((f, i) => ({ ...f, logit: out[i], p: sigmoid(out[i]) })),
            pick, median, short: media.duration < 20, duration: media.duration,
          }
          key = media.frames[pick].el
          base = out[pick]
          setFrame(pick)
        } else {
          ex = await examine(key, media.w, media.h)
          base = ex.views.find((v) => v.key === ex.focus.key).logit
          setFocus(ex.focus)
        }
        if (!live()) return
        const pOverall = frames ? sigmoid(frames.median) : ex.p
        const { verdict, why } = decide(pOverall, media.provenance)
        const seen = verdictOf(pOverall) // what the pixels alone say; the evidence map describes this, not a metadata override
        step('read', { state: 'done', ms: performance.now() - tr, detail: `${frames ? `Middle of ${frames.list.length} frames: ` : `${ex.views.length} views read${ex.content.trimmed ? ', caption bars set aside' : ''}. `}AI score ${formatScore(pOverall)}. ${{ ai: 'Looks generated', camera: 'No traces, not verified', unclear: 'Could be AI' }[verdict]}, now finding out why.` })
        gsap.to(u().uDev, { value: 0.18, duration: 0.6 })
        u().uInk.value.set(INK[verdict])

        // Occlusion sweep: the print develops as the evidence comes in
        step('sweep', { state: 'active' })
        const ts = performance.now()
        const sq = ex ? captureRect(key, ex.focus.x, ex.focus.y, ex.focus.s, ex.focus.s) : capture(key, media.w, media.h)
        const { map, grid } = await explain(sq, base, (e) => {
          if (!live()) return
          insp.current?.setHeat(supportMap(e.map, seen), e.grid)
          setSweep({ r: e.window[0], c: e.window[1], grid: e.grid })
          step('sweep', { detail: `${e.done} of ${e.total} positions` })
          gsap.to(u().uDev, { value: 0.18 + 0.72 * (e.done / e.total), duration: 0.5, ease: 'power1.out' })
          gsap.to(u().uHeatAmt, { value: 0.35, duration: 0.4 })
        })
        if (!live()) return
        setSweep(null)
        step('sweep', { state: 'done', ms: performance.now() - ts })

        step('freq', { state: 'active' })
        const tf = performance.now()
        const spec = await spectrum(key, media.w, media.h)
        if (!live()) return
        step('freq', { state: 'done', ms: performance.now() - tf })

        const ev = evidenceFrom(map, grid, base, seen)
        insp.current.setHeat(ev.support, grid)
        const res = {
          p: pOverall, verdict, why, spectrum: spec, frames,
          views: ex?.views, focus: ex?.focus, trimmed: ex?.content.trimmed, provenance: media.provenance,
          ev: { [pick]: ev },
          seconds: (performance.now() - t0) / 1000,
          device,
        }
        const tw = Math.round((640 * media.w) / Math.max(media.w, media.h)), th = Math.round((640 * media.h) / Math.max(media.w, media.h))
        addCase({
          name: media.name, kind: media.kind, p: pOverall, verdict, why, focus: ex?.focus,
          provenance: media.provenance?.findings.length ? media.provenance : undefined,
          thumb: thumb(key, media.w, media.h, 160),
          print: thumb(key, media.w, media.h, 640, 0.82), pw: tw, ph: th,
          map: Array.from(map, (v) => +v.toFixed(4)), grid, base,
          spectrum: { log: packBytes(half(spec.log)), lin: packBytes(half(spec.lin)) },
          seconds: res.seconds, device, info: media.info,
          frames: frames && frames.list.map((f) => ({ t: +f.t.toFixed(2), p: +f.p.toFixed(5) })),
          sample: media.sample?.id,
        })

        const wait = MIN_DARK_MS - (performance.now() - t0)
        if (wait > 0) await new Promise((r) => setTimeout(r, wait))
        if (!live()) return
        setResult(res)
        setPhase('result')
      } catch (e) {
        if (!live()) return
        console.error(e)
        setError(
          /fetch|network|load/i.test(e.message)
            ? 'The detector couldn’t be downloaded. Check your connection, then try again.'
            : `The examination stopped: ${e.message}`,
        )
        setPhase('error')
        lightsOff(false)
      }
    })()
    return () => { run.current++ }
  }, [phase, media]) // eslint-disable-line react-hooks/exhaustive-deps

  // Lights back on: the one orchestrated moment
  useLayoutEffect(() => {
    if (phase !== 'result' || !result) return
    const un = insp.current?.uniforms
    if (!un) return
    const quick = reduced()
    lightsOff(false)
    const hasHeat = !!result.ev[frame]
    const tl = gsap.timeline()
    tl.to(un.uSafe, { value: 0, duration: quick ? 0 : 0.9, ease: 'power2.inOut' }, 0)
      .to(un.uDev, { value: 1, duration: quick ? 0 : 1.1, ease: 'power2.out' }, 0)
      .to(un.uHeatAmt, { value: hasHeat ? 1 : 0, duration: quick ? 0 : 1.0, ease: 'power2.out' }, quick ? 0 : 0.5)
    const stamp = insp.current.stamp
    if (!quick && stamp) {
      tl.from(stamp, { scale: 2.4, opacity: 0, rotate: -18, duration: 0.32, ease: 'power4.in' }, 1.15)
        .to(insp.current.element, { keyframes: [{ y: 3, duration: 0.05 }, { y: 0, duration: 0.18, ease: 'power2.out' }] }, 1.47)
        .add(() => insp.current?.ring?.draw(), 1.6)
        .from(sideRef.current.querySelectorAll('[data-reveal]'), { opacity: 0, y: 14, duration: 0.6, stagger: 0.07, ease: 'power3.out', clearProps: 'all' }, 1.25)
    } else tl.add(() => insp.current?.ring?.draw(true))
    return () => tl.kill()
  }, [phase, result]) // eslint-disable-line react-hooks/exhaustive-deps

  // Video: put another frame on the print. Its evidence shows only if that frame has been explained.
  const showFrame = (i) => {
    if (!result?.frames) return
    setFrame(i)
    const u = insp.current?.uniforms
    const ev = result.ev[i]
    if (!u) return
    if (ev) { insp.current.setHeat(ev.support, ev.grid); u.uHeatAmt.value = 1; requestAnimationFrame(() => insp.current?.ring?.draw(true)) }
    else u.uHeatAmt.value = 0
  }

  const explainFrame = async (i) => {
    const f = result.frames.list[i]
    const u = insp.current.uniforms
    const id = run.current
    setBusyFrame({ i, done: 0, total: 16 })
    u.uHeatAmt.value = 0.35
    try {
      const { map, grid } = await explain(capture(f.el, media.w, media.h), f.logit, (e) => {
        if (run.current !== id) return
        insp.current?.setHeat(supportMap(e.map, result.verdict), e.grid)
        setSweep({ r: e.window[0], c: e.window[1], grid: e.grid })
        setBusyFrame({ i, done: e.done, total: e.total })
      })
      if (run.current !== id) return
      const ev = evidenceFrom(map, grid, f.logit, result.verdict)
      setResult((r) => ({ ...r, ev: { ...r.ev, [i]: ev } }))
      insp.current.setHeat(ev.support, grid)
      gsap.to(u.uHeatAmt, { value: 1, duration: 0.5 })
      requestAnimationFrame(() => insp.current?.ring?.draw())
    } finally {
      setSweep(null); setBusyFrame(null)
    }
  }

  const reset = () => {
    run.current++
    lightsOff(false)
    setPhase('table'); setMedia(null); setResult(null); setSteps({}); setError(null); setBusyFrame(null); setFocus(null)
    window.scrollTo({ top: 0 })
  }

  // Drop anywhere on the table
  useEffect(() => {
    if (phase !== 'table') return
    let depth = 0
    const enter = (e) => { if (e.dataTransfer?.types.includes('Files')) { depth++; setDragging(true) } }
    const leave = () => { depth = Math.max(0, depth - 1); if (!depth) setDragging(false) }
    const over = (e) => e.preventDefault()
    const drop = (e) => {
      e.preventDefault(); depth = 0; setDragging(false)
      const files = [...(e.dataTransfer.files || [])]
      if (files.length) begin({ files })
    }
    window.addEventListener('dragenter', enter); window.addEventListener('dragleave', leave)
    window.addEventListener('dragover', over); window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragenter', enter); window.removeEventListener('dragleave', leave)
      window.removeEventListener('dragover', over); window.removeEventListener('drop', drop)
    }
  }, [phase, begin])

  const shownEl = result?.frames ? result.frames.list[frame].el : media?.el
  const ev = result?.ev[frame] || null
  const view = useMemo(() => result && { verdict: result.verdict, ...(ev || { map: null, support: null, concentrated: false }) }, [result, ev])

  if (phase === 'batch' && batch)
    return <Batch files={batch} onOpen={(file) => { setBatch(null); begin({ file }) }} onBack={() => { setBatch(null); setPhase('table') }} />

  if (phase === 'table' || (!media && phase !== 'error'))
    return <Home onPick={begin} error={error} dragging={dragging} busy={phase === 'dark'} steps={steps} />

  const rect = media ? (focus && !result?.frames ? focus : analysedRect(media.w, media.h)) : null
  return (
    <main className={`exam is-${phase}`}>
      <header className="report-head">
        <p className="mark-print">DeepScan examination report</p>
        <p>{media?.name}, examined {new Date().toLocaleString()}</p>
      </header>
      <div className="exam-print">
        <Suspense fallback={<div className="print-placeholder" style={{ aspectRatio: media ? `${media.w} / ${media.h}` : '1' }} />}>
          {media && (
            <Inspector
              ref={insp}
              source={shownEl || media.el}
              width={media.w}
              height={media.h}
              rect={rect}
              result={phase === 'result' ? view : null}
              sweep={sweep}
              label={`${media.name}${result ? `, stamped ${result.verdict === 'ai' ? 'made by AI' : result.verdict === 'camera' ? 'no traces found' : 'could be AI'}` : ''}`}
            />
          )}
        </Suspense>
        {result?.frames && (
          <FilmStrip frames={result.frames} shown={frame} explained={result.ev} busy={busyFrame} onShow={showFrame} onExplain={explainFrame} />
        )}
      </div>

      <aside className="exam-side" ref={sideRef} aria-live="polite">
        {phase === 'dark' && <Darkroom media={media} steps={steps} />}
        {phase === 'error' && (
          <div className="findings">
            <h2 className="verdict">{error}</h2>
            <div className="actions">
              <button className="btn primary" onClick={() => { setError(null); setSteps({}); setPhase('dark'); lightsOff(true) }}>Try again</button>
              <button className="btn" onClick={reset}>Back to the table</button>
            </div>
          </div>
        )}
        {phase === 'result' && result && (
          <Findings result={result} ev={ev} frame={frame} media={media} onAgain={reset}>
            <Suspense fallback={null}>
              <Bench
                source={shownEl || media.el}
                w={media.w}
                h={media.h}
                result={result}
                ev={ev}
                name={media.name}
                printCanvas={insp.current?.element?.querySelector('canvas')}
                onExamine={(canvas, name) => { reset(); setTimeout(() => begin({ canvas, name }), 0) }}
              />
            </Suspense>
          </Findings>
        )}
      </aside>
    </main>
  )
}

function flipFrom(el, from) {
  if (!el) return
  const to = el.getBoundingClientRect()
  gsap.from(el, {
    x: from.left + from.width / 2 - (to.left + to.width / 2),
    y: from.top + from.height / 2 - (to.top + to.height / 2),
    scale: from.width / to.width,
    rotate: -4,
    duration: 0.9,
    ease: 'power3.inOut',
    clearProps: 'transform',
  })
}

function Darkroom({ media, steps }) {
  const i = media?.info
  return (
    <div className="darkroom">
      <p className="dr-name">{media?.name || 'Opening the video'}</p>
      {i && <p className="dr-file">{[i.type, i.size, i.dims, i.duration].filter(Boolean).join(', ')}</p>}
      <ol className="steps">
        {STEPS.map((s) => {
          const st = steps[s.key] || {}
          return (
            <li key={s.key} className={st.state || 'pending'}>
              <span className="step-label">{s.label}</span>
              <span className="step-detail">
                {st.detail}
                {st.state === 'done' && st.ms != null && <em>{st.ms < 1000 ? `${Math.round(st.ms)} ms` : `${(st.ms / 1000).toFixed(1)} s`}</em>}
              </span>
            </li>
          )
        })}
      </ol>
      <p className="dr-note">Everything happens on this device. The photo is not uploaded.</p>
    </div>
  )
}

function Findings({ result, ev, frame, media, onAgain, children }) {
  const { p, verdict, spectrum: spec, frames, seconds } = result
  const truth = media.sample?.truth
  const reopened = media.reopened
  return (
    <div className={`findings v-${verdict}`}>
      {reopened && <p className="reopened" data-reveal>Reopened from the case log. Examined {new Date(reopened.at).toLocaleString()}.</p>}
      <p className="score" data-reveal>
        <span className="num">{formatScore(p)}</span>
        <span className="unit">AI score, out of 100</span>
      </p>
      <h2 className="verdict" data-reveal>{HEADLINE[verdict]}</h2>
      {WHY[result.why] && <p className="why" data-reveal><strong>{WHY[result.why]}</strong> The detector’s own score is shown above.</p>}
      {ev ? <p data-reveal>{ev.text}</p> : frames && <p data-reveal>The print shows the frame at {clock(frames.list[frame].t, frames.short)}, which scored {formatScore(frames.list[frame].p)}. Explain it under the film strip to see where the detector looked.</p>}
      {frames && (
        <p data-reveal>
          DeepScan scored {frames.list.length} still frames spread evenly across the video, not every moment of it. The middle score was {formatScore(sigmoid(frames.median))}.
        </p>
      )}
      {reopened?.frames && !frames && <p data-reveal className="small quiet">This was a video. The log keeps the frame that was on the print and the score of each frame, shown below.</p>}
      {reopened?.frames && <MiniTimeline frames={reopened.frames} />}
      {truth && (
        <p className="truth" data-reveal>
          {truth === verdict ? 'Correct. ' : 'The detector got this one wrong. '}
          {media.sample.credit}
        </p>
      )}

      {verdict !== 'ai' && (
        <p className="scope small" data-reveal>
          {verdict === 'camera' && <><strong>This is not a sign that the picture is real.</strong> </>}
          DeepScan looks for pixels made by an image generator. It does not catch ordinary edits: a face or object cut from one
          real photo into another, retouching, a swapped caption, or a real photo placed in a false context.
          {result.trimmed ? ' Caption bars around the picture were set aside before reading it.' : ''}
        </p>
      )}

      {result.provenance?.findings.length > 0 && <Provenance prov={result.provenance} />}

      {result.views?.length > 1 && <Views views={result.views} focus={result.focus} />}

      {spec?.log && <Spectrum data={spec} />}

      {media.info && <FileInfo info={media.info} />}

      {children}

      <p className="limits" data-reveal>
        No detector is perfect. This one misses some newer generators and can be thrown off by heavy compression,
        filters or screenshots. Treat the result as evidence, not proof.
      </p>

      <div className="actions" data-reveal>
        <button className="btn primary" onClick={onAgain}>Examine another</button>
        <button className="btn" onClick={() => { document.querySelectorAll('.file-info').forEach((d) => { d.open = true }); window.print() }}>Print report</button>
      </div>
      {seconds != null && (
        <p className="meta" data-reveal>
          Examined in {seconds.toFixed(1)} seconds on {reopened ? 'the' : 'this'} device’s {(result.device || device) === 'webgpu' ? 'graphics chip' : 'processor'}, with the CommunityForensics ViT-S detector (CVPR 2025).
        </p>
      )}
    </div>
  )
}

const KIND_INK = { generated: INK.ai, 'ai-edit': INK.ai, edited: INK.unclear, camera: INK.camera, info: 'inherit' }

/** What the file says about itself: Content Credentials, source type, generator settings, editing software. */
function Provenance({ prov }) {
  return (
    <section className="provenance" data-reveal aria-label="What the file says about itself">
      <h3>What the file says about itself</h3>
      <ul>
        {prov.findings.map((f) => (
          <li key={f.kind + f.label}><strong style={{ color: KIND_INK[f.kind] }}>{f.label}.</strong> {f.detail}</li>
        ))}
      </ul>
      <p className="small quiet">Metadata can be removed or written by anyone, and most apps strip it when a picture is shared, so it is a lead rather than proof.</p>
    </section>
  )
}

/** Every view that was read, strongest first. */
function Views({ views, focus }) {
  const sorted = [...views].sort((a, b) => b.logit - a.logit)
  return (
    <details className="views" data-reveal>
      <summary>Where DeepScan looked ({views.length} views)</summary>
      <ol>
        {sorted.map((v) => (
          <li key={v.key}>
            <span>{v.name}{v.key === focus?.key ? ' (evidence map)' : ''}</span>
            <span className="view-score" style={{ color: INK[verdictOf(v.p)] }}>{formatScore(v.p)}</span>
          </li>
        ))}
      </ol>
      <p className="small quiet">The AI score is the mean of the two strongest views, so a generated area anywhere in the picture counts, but one odd square in a real photo doesn’t decide it alone.</p>
    </details>
  )
}

function FileInfo({ info }) {
  return (
    <details className="file-info" data-reveal>
      <summary>About this file</summary>
      <dl>
        {[['Type', info.type], ['Size', info.size], ['Dimensions', info.dims], ['Aspect', info.aspect], ['Megapixels', info.megapixels], ['Length', info.duration]]
          .filter(([, v]) => v)
          .map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
        {info.exif?.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
      </dl>
      <p className="small quiet">
        {info.exif
          ? 'Camera metadata can be removed or rewritten by anyone, so it can’t confirm where a picture came from. The AI score ignores it.'
          : 'No camera metadata found. That is normal for screenshots and for photos shared through most apps, so it says nothing either way.'}
      </p>
    </details>
  )
}

/** The score of each sampled frame across the video's length. */
function Timeline({ list, duration, shown, onShow }) {
  const W = 1000, H = 110
  const x = (t) => (t / duration) * W
  const y = (p) => 8 + (1 - p) * (H - 16)
  const pts = list.map((f) => `${x(f.t).toFixed(1)},${y(f.p).toFixed(1)}`).join(' ')
  return (
    <svg className="timeline" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="AI score of each sampled frame across the video">
      <rect x="0" y={y(VIT_AI)} width={W} height={y(VIT_MAYBE) - y(VIT_AI)} className="tl-band" />
      <line x1="0" x2={W} y1={y(0.5)} y2={y(0.5)} className="tl-mid" />
      <polyline points={pts} className="tl-line" />
      {list.map((f, i) => (
        <circle
          key={i}
          cx={x(f.t)}
          cy={y(f.p)}
          r={i === shown ? 9 : 6}
          className={`tl-dot ${i === shown ? 'on' : ''}`}
          style={{ fill: INK[verdictOf(f.p)] }}
          onClick={() => onShow?.(i)}
        />
      ))}
    </svg>
  )
}

function MiniTimeline({ frames }) {
  const duration = Math.max(...frames.map((f) => f.t)) * 1.05 || 1
  return <figure className="mini-timeline" data-reveal><Timeline list={frames} duration={duration} shown={-1} /><figcaption className="small quiet">Score of each sampled frame, start to end.</figcaption></figure>
}

function FilmStrip({ frames, shown, explained, busy, onShow, onExplain }) {
  const f = frames.list[shown]
  return (
    <figure className="contact">
      <Timeline list={frames.list} duration={frames.duration} shown={shown} onShow={onShow} />
      <ol>
        {frames.list.map((fr, i) => (
          <li key={i} className={i === shown ? 'picked' : ''}>
            <button onClick={() => onShow(i)} aria-pressed={i === shown} aria-label={`Frame at ${clock(fr.t, frames.short)}, AI score ${formatScore(fr.p)}${explained[i] ? ', explained' : ''}`}>
              <canvas ref={(c) => { if (c && !c.dataset.drawn) { c.width = 160; c.height = Math.round((160 * fr.el.height) / fr.el.width); c.getContext('2d').drawImage(fr.el, 0, 0, c.width, c.height); c.dataset.drawn = 1 } }} />
            </button>
            <span className="frame-score" style={{ '--p': fr.p, background: INK[verdictOf(fr.p)] }} />
            <span className="t">{clock(fr.t, frames.short)}{explained[i] ? ' •' : ''}</span>
          </li>
        ))}
      </ol>
      <figcaption>
        <span>
          Frame at {clock(f.t, frames.short)}: AI score {formatScore(f.p)}.{' '}
          {explained[shown] ? 'Its evidence is on the print.' : 'Not explained yet.'}
        </span>
        {!explained[shown] && (
          <button className="btn small-btn" onClick={() => onExplain(shown)} disabled={!!busy}>
            {busy ? `Explaining, ${busy.done} of ${busy.total}` : 'Explain this frame'}
          </button>
        )}
      </figcaption>
      <p className="small quiet">Each mark is one sampled frame. Dots marked • have been explained. Pick any frame to put it on the print.</p>
    </figure>
  )
}
