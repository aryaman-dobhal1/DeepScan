import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import gsap from 'gsap'
import Stamp from '../components/Stamp'
import GreaseRing from '../components/GreaseRing'
import Spectrum from '../components/Spectrum'
import { analysedRect, capture, device, explain, formatScore, loadDetector, score, sigmoid, spectrum, verdictOf } from '../lib/engine'
import { focus, hotspot, regionName, sentence, supportMap } from '../lib/explain'
import { MediaError, SAMPLES, clock, fileKind, openImage, sampleVideo } from '../lib/media'
import { addCase, thumb } from '../lib/caselog'

// three.js only loads once a print is on the table; it is fetched while the visitor reads the intro
const loadPrint = () => import('../components/Print')
const Print = lazy(loadPrint)
if (typeof window !== 'undefined') (window.requestIdleCallback || setTimeout)(() => loadPrint())

const INK = { ai: '#d62839', camera: '#1e6b57', unclear: '#b7791f' }
const STAMP = { ai: 'Made by AI', camera: 'Camera photo', unclear: 'Undecided' }
const HEADLINE = {
  ai: 'This face was most likely made by a generator.',
  camera: 'This looks like a real camera photo.',
  unclear: 'The detector can’t call this one.',
}
const MIN_DARK_MS = 1400
const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

const STEPS = [
  { key: 'load', label: 'Loading the detector' },
  { key: 'read', label: 'Reading the whole image' },
  { key: 'sweep', label: 'Blurring each area in turn to see what matters' },
  { key: 'freq', label: 'Reading the frequency fingerprint' },
]

export default function Examine() {
  const [phase, setPhase] = useState('table') // table | dark | result | error
  const [media, setMedia] = useState(null) // { el, w, h, name, kind, frames?, sample? }
  const [steps, setSteps] = useState({})
  const [loupe, setLoupe] = useState(null)
  const [result, setResult] = useState(null)
  const [error, setError] = useState(null)
  const [dragging, setDragging] = useState(false)
  const [wipe, setWipe] = useState(100)
  const [shown, setShown] = useState(null) // the frame on the print, for videos

  const printRef = useRef(null)
  const fromRect = useRef(null)
  const sideRef = useRef(null)
  const stampRef = useRef(null)
  const ringRef = useRef(null)
  const run = useRef(0)

  const step = (key, patch) => setSteps((s) => ({ ...s, [key]: { ...s[key], ...patch } }))

  const lightsOff = (on) => document.documentElement.classList.toggle('lights-off', on)
  useEffect(() => () => lightsOff(false), [])

  /** Open a file or sample, then hand it to the darkroom. */
  const begin = useCallback(async (input, originEl) => {
    setError(null)
    fromRect.current = originEl?.getBoundingClientRect() || null
    try {
      let m
      if (input.sample) {
        m = { ...(await openImage(input.sample.src, 'Sample print')), sample: input.sample }
      } else {
        const kind = fileKind(input.file)
        if (!kind) throw new MediaError('DeepScan reads photos (JPG, PNG, WebP) and videos (MP4, WebM).')
        const url = URL.createObjectURL(input.file)
        if (kind === 'image') m = await openImage(url, input.file.name)
        else {
          setPhase('dark'); lightsOff(true)
          m = await sampleVideo(url, input.file.name, 12, (i, n) => step('read', { detail: `Pulling frame ${i} of ${n}` }))
          m.el = m.frames[0].el
        }
      }
      setSteps({}); setResult(null); setLoupe(null); setWipe(100); setShown(null)
      setMedia(m)
      setPhase('dark')
      lightsOff(true)
    } catch (e) {
      lightsOff(false)
      setError(e instanceof MediaError ? e.message : 'That file couldn’t be opened.')
      setPhase('table')
    }
  }, [])

  // The examination itself. Runs once the print is mounted in the darkroom.
  useEffect(() => {
    if (phase !== 'dark' || !media || result) return
    const id = ++run.current
    const live = () => run.current === id
    const u = () => printRef.current?.uniforms
    const t0 = performance.now()

    ;(async () => {
      try {
        // Lights off, blank paper in the tray (three.js may still be arriving)
        while (!u() && live()) await new Promise((r) => requestAnimationFrame(r))
        if (!live()) return
        const un = u()
        un.uSafe.value = 1; un.uDev.value = 0; un.uHeatAmt.value = 0
        if (fromRect.current && !reduced()) flipFrom(printRef.current.element, fromRect.current)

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
        let key = media.el, frames = null, base
        if (media.kind === 'video') {
          const caps = media.frames.map((f) => capture(f.el, media.w, media.h))
          const out = []
          for (let i = 0; i < caps.length; i += 4) {
            out.push(...(await score(caps.slice(i, i + 4))))
            step('read', { detail: `${Math.min(i + 4, caps.length)} of ${caps.length} frames` })
          }
          frames = media.frames.map((f, i) => ({ ...f, logit: out[i], p: sigmoid(out[i]) }))
          const sorted = [...out].sort((a, b) => a - b)
          const median = sorted[Math.floor(sorted.length / 2)]
          // Show the frame that best represents the verdict
          const vd = verdictOf(sigmoid(median))
          const pick = vd === 'ai' ? out.indexOf(Math.max(...out)) : vd === 'camera' ? out.indexOf(Math.min(...out)) : out.indexOf(median)
          key = media.frames[pick].el
          base = out[pick]
          frames.pick = pick
          frames.median = median
          frames.short = media.duration < 20
          setShown(key)
        } else {
          ;[base] = await score([capture(key, media.w, media.h)])
        }
        if (!live()) return
        const pOverall = sigmoid(frames ? frames.median : base)
        const verdict = verdictOf(pOverall)
        step('read', { state: 'done', ms: performance.now() - tr, detail: `${frames ? `Middle of ${frames.length} frames: ` : ''}AI score ${formatScore(pOverall)}. ${{ ai: 'Looks generated', camera: 'Looks like a camera photo', unclear: 'Undecided' }[verdict]}, now finding out why.` })
        gsap.to(u().uDev, { value: 0.18, duration: 0.6 })
        u().uInk.value.set(INK[verdict])

        // Occlusion sweep: the print develops as the evidence comes in
        step('sweep', { state: 'active' })
        const ts = performance.now()
        const { map, grid } = await explain(capture(key, media.w, media.h), base, (e) => {
          if (!live()) return
          printRef.current?.setHeat(supportMap(e.map, verdict), e.grid)
          setLoupe({ r: e.window[0], c: e.window[1], grid: e.grid })
          step('sweep', { detail: `${e.done} of ${e.total} areas` })
          gsap.to(u().uDev, { value: 0.18 + 0.72 * (e.done / e.total), duration: 0.5, ease: 'power1.out' })
          gsap.to(u().uHeatAmt, { value: 0.35, duration: 0.4 })
        })
        if (!live()) return
        setLoupe(null)
        step('sweep', { state: 'done', ms: performance.now() - ts })

        step('freq', { state: 'active' })
        const tf = performance.now()
        const spec = await spectrum(key, media.w, media.h)
        if (!live()) return
        step('freq', { state: 'done', ms: performance.now() - tf })

        const support = supportMap(map, verdict)
        printRef.current.setHeat(support, grid)
        const spot = hotspot(support, grid)
        const concentrated = focus(support) > 0.5
        const res = {
          concentrated,
          p: pOverall,
          verdict,
          support,
          grid,
          spot,
          text: sentence(verdict, regionName(spot.index, grid), concentrated),
          spectrum: spec,
          frames,
          seconds: (performance.now() - t0) / 1000,
        }
        addCase({ name: media.name, kind: media.kind, p: pOverall, verdict, thumb: thumb(key, media.w, media.h) })
        res.key = key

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
    const un = printRef.current.uniforms
    const quick = reduced()
    lightsOff(false)
    const tl = gsap.timeline()
    tl.to(un.uSafe, { value: 0, duration: quick ? 0 : 0.9, ease: 'power2.inOut' }, 0)
      .to(un.uDev, { value: 1, duration: quick ? 0 : 1.1, ease: 'power2.out' }, 0)
      .to(un.uHeatAmt, { value: 1, duration: quick ? 0 : 1.0, ease: 'power2.out' }, quick ? 0 : 0.5)
    if (!quick) {
      tl.from(stampRef.current, { scale: 2.4, opacity: 0, rotate: -18, duration: 0.32, ease: 'power4.in' }, 1.15)
        .to(printRef.current.element, { keyframes: [{ y: 3, duration: 0.05 }, { y: 0, duration: 0.18, ease: 'power2.out' }] }, 1.47)
        .add(() => ringRef.current?.draw(), 1.6)
        .from(sideRef.current.querySelectorAll('[data-reveal]'), { opacity: 0, y: 14, duration: 0.6, stagger: 0.07, ease: 'power3.out' }, 1.25)
    } else ringRef.current?.draw(true)
    return () => tl.kill()
  }, [phase, result])

  useEffect(() => {
    const un = printRef.current?.uniforms
    if (un && phase === 'result') un.uWipe.value = wipe / 100
  }, [wipe, phase])

  const reset = () => {
    run.current++
    lightsOff(false)
    setPhase('table'); setMedia(null); setResult(null); setSteps({}); setError(null)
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
      const file = e.dataTransfer.files?.[0]
      if (file) begin({ file })
    }
    window.addEventListener('dragenter', enter); window.addEventListener('dragleave', leave)
    window.addEventListener('dragover', over); window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragenter', enter); window.removeEventListener('dragleave', leave)
      window.removeEventListener('dragover', over); window.removeEventListener('drop', drop)
    }
  }, [phase, begin])

  if (phase === 'table' || (!media && phase !== 'error'))
    return <Table onPick={begin} error={error} dragging={dragging} busy={phase === 'dark'} steps={steps} />

  const rect = media ? analysedRect(media.w, media.h) : null
  return (
    <main className={`exam is-${phase}`}>
      <div className="exam-print">
        <Suspense fallback={null}>
        {media && (
          <Print ref={printRef} source={shown || media.el} width={media.w} height={media.h} rect={rect}>
            <div
              className="print-square"
              style={{ left: `${(rect.x / media.w) * 100}%`, top: `${(rect.y / media.h) * 100}%`, width: `${(rect.s / media.w) * 100}%`, height: `${(rect.s / media.h) * 100}%` }}
            >
              {loupe && (
                <span
                  className="loupe"
                  style={{ left: `${(loupe.c / loupe.grid) * 100}%`, top: `${(loupe.r / loupe.grid) * 100}%`, width: `${(2 / loupe.grid) * 100}%`, height: `${(2 / loupe.grid) * 100}%` }}
                />
              )}
              {result?.concentrated && <GreaseRing ref={ringRef} x={result.spot.x} y={result.spot.y} color={INK[result.verdict]} />}
            </div>
            {result && <Stamp ref={stampRef} color={INK[result.verdict]}>{STAMP[result.verdict]}</Stamp>}
          </Print>
        )}
        </Suspense>
        {phase === 'result' && (
          <label className="wipe">
            <span>Evidence</span>
            <input type="range" min="0" max="100" value={wipe} onChange={(e) => setWipe(+e.target.value)} aria-label="Slide to compare the evidence with the original photo" />
            <span>Original</span>
          </label>
        )}
        {result?.frames && <ContactSheet frames={result.frames} />}
      </div>

      <aside className="exam-side" ref={sideRef} aria-live="polite">
        {phase === 'dark' && <Darkroom name={media?.name} steps={steps} />}
        {phase === 'error' && (
          <div className="findings">
            <h2 className="verdict">{error}</h2>
            <div className="actions">
              <button className="btn primary" onClick={() => { setError(null); setSteps({}); setPhase('dark'); lightsOff(true) }}>Try again</button>
              <button className="btn" onClick={reset}>Back to the table</button>
            </div>
          </div>
        )}
        {phase === 'result' && result && <Findings result={result} media={media} onAgain={reset} />}
      </aside>
    </main>
  )
}

function flipFrom(el, from) {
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

function Table({ onPick, error, dragging, busy, steps }) {
  const input = useRef(null)
  return (
    <main className="table">
      <section className="intro">
        <h1>Was this face made by a&nbsp;machine?</h1>
        <p className="lede">
          Lay a photo on the table. DeepScan checks it with a detector trained on images from 4,803 different
          generators, then shows you which parts of the picture decided the answer.
        </p>
        <p className="lede quiet">It runs in your browser, so the photo never leaves your device.</p>
        <div className="actions">
          <button className="btn primary" onClick={() => input.current.click()} disabled={busy}>
            {busy ? steps.read?.detail || 'Opening the video' : 'Choose a photo or video'}
          </button>
          <Link className="btn" to="/live">Use your camera</Link>
          <input ref={input} type="file" accept="image/*,video/*" hidden onChange={(e) => e.target.files[0] && onPick({ file: e.target.files[0] })} />
        </div>
        {error && <p className="notice" role="alert">{error}</p>}
      </section>

      <section className="spread" aria-label="Sample prints to examine">
        <p className="spread-note">Or pick up a print. Some came from a camera, some from a generator.</p>
        {SAMPLES.map((s, i) => (
          <button key={s.id} className={`sample s${i}`} onClick={(e) => onPick({ sample: s }, e.currentTarget.querySelector('img'))} aria-label={`Examine sample print ${i + 1}`}>
            <img src={s.src} alt="" draggable="false" />
          </button>
        ))}
      </section>

      <div className={`dropveil ${dragging ? 'on' : ''}`} aria-hidden="true">
        <p>Drop it on the table</p>
      </div>
    </main>
  )
}

function Darkroom({ name, steps }) {
  return (
    <div className="darkroom">
      <p className="dr-name">{name}</p>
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
    </div>
  )
}

function Findings({ result, media, onAgain }) {
  const { p, verdict, text, spectrum: spec, frames, seconds } = result
  const truth = media.sample?.truth
  return (
    <div className={`findings v-${verdict}`}>
      <p className="score" data-reveal>
        <span className="num">{formatScore(p)}</span>
        <span className="unit">AI score, out of 100</span>
      </p>
      <h2 className="verdict" data-reveal>{HEADLINE[verdict]}</h2>
      <p data-reveal>{text}</p>
      {frames && (
        <p data-reveal>
          Across {frames.length} frames the middle score was {formatScore(sigmoid(frames.median))}. The print shows the frame at {clock(frames[frames.pick].t, frames.short)}.
        </p>
      )}
      {truth && (
        <p className="truth" data-reveal>
          {truth === verdict ? 'Correct. ' : 'The detector got this one wrong. '}
          {media.sample.credit}
        </p>
      )}

      <Spectrum data={spec} />

      <p className="limits" data-reveal>
        No detector is perfect. This one misses some newer generators and can be thrown off by heavy compression,
        filters or screenshots. Treat the result as evidence, not proof.
      </p>

      <div className="actions" data-reveal>
        <button className="btn primary" onClick={onAgain}>Examine another</button>
        <button className="btn" onClick={() => window.print()}>Print report</button>
      </div>
      <p className="meta" data-reveal>
        Examined in {seconds.toFixed(1)} seconds on this device’s {device === 'webgpu' ? 'graphics chip' : 'processor'}, with the CommunityForensics ViT-S detector (CVPR 2025).
      </p>
    </div>
  )
}

function ContactSheet({ frames }) {
  return (
    <figure className="contact">
      <ol>
        {frames.map((f, i) => (
          <li key={i} className={i === frames.pick ? 'picked' : ''}>
            <canvas ref={(c) => { if (c && !c.dataset.drawn) { c.width = 160; c.height = Math.round((160 * f.el.height) / f.el.width); c.getContext('2d').drawImage(f.el, 0, 0, c.width, c.height); c.dataset.drawn = 1 } }} />
            <span className="frame-score" style={{ '--p': f.p, background: INK[verdictOf(f.p)] }} />
            <span className="t">{clock(f.t, frames.short)}</span>
          </li>
        ))}
      </ol>
      <figcaption>AI score of each sampled frame. The ringed frame is on the print.</figcaption>
    </figure>
  )
}
