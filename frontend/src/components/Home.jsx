import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { SAMPLES } from '../lib/media'
import { spectrum } from '../lib/engine'
import { drawSpectrum } from './Spectrum'

gsap.registerPlugin(ScrollTrigger)
const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
const fine = () => window.matchMedia('(pointer: fine)').matches

const SOURCE = { ai: 'Generated', camera: 'Camera' }

export default function Home({ onPick, error, dragging, busy, steps }) {
  const photo = useRef(null)
  const video = useRef(null)
  const root = useRef(null)
  const spread = useRef(null)
  const [sources, setSources] = useState(false)

  // The page-load moment: headline lines rise, then the prints settle onto the table
  useLayoutEffect(() => {
    if (reduced()) return
    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ defaults: { ease: 'power3.out' } })
      tl.from('.hero-line > span', { yPercent: 110, duration: 0.9, stagger: 0.09 })
        .from('.hero-sub, .hero .actions, .hero-drop', { opacity: 0, y: 12, duration: 0.6, stagger: 0.08 }, 0.45)
        .from('.sample', { opacity: 0, y: -40, rotate: (i) => (i % 2 ? 14 : -12), scale: 1.08, duration: 0.8, stagger: 0.07, ease: 'power2.out', clearProps: 'transform,opacity' }, 0.3)
    }, root)
    return () => ctx.revert()
  }, [])

  // Light table: pointer moves the light under the acrylic and tilts the spread a little
  useEffect(() => {
    const el = spread.current
    if (!el || reduced() || !fine()) return
    let raf
    const move = (e) => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => {
        const r = el.getBoundingClientRect()
        const nx = (e.clientX - r.left) / r.width - 0.5, ny = (e.clientY - r.top) / r.height - 0.5
        el.style.setProperty('--lx', `${(nx + 0.5) * 100}%`)
        el.style.setProperty('--ly', `${(ny + 0.5) * 100}%`)
        el.style.setProperty('--tx', `${ny * -5}deg`)
        el.style.setProperty('--ty', `${nx * 7}deg`)
        el.style.setProperty('--px', nx)
        el.style.setProperty('--py', ny)
      })
    }
    const leave = () => { ['--tx', '--ty'].forEach((k) => el.style.setProperty(k, '0deg')); el.style.setProperty('--px', 0); el.style.setProperty('--py', 0) }
    window.addEventListener('pointermove', move)
    el.addEventListener('pointerleave', leave)
    return () => { window.removeEventListener('pointermove', move); el.removeEventListener('pointerleave', leave); cancelAnimationFrame(raf) }
  }, [])

  const pickFile = () => (e) => e.target.files.length && onPick({ files: [...e.target.files] })

  // Paste an image (or an image link) anywhere on the table
  useEffect(() => {
    const paste = (e) => {
      if (busy || e.target.closest?.('input, textarea')) return
      const files = [...(e.clipboardData?.files || [])]
        .filter((f) => /^(image|video)\//.test(f.type))
        .map((f) => (/^image\.\w+$/.test(f.name) ? new File([f], 'Pasted image', { type: f.type }) : f))
      if (files.length) { e.preventDefault(); onPick({ files }); return }
      const text = e.clipboardData?.getData('text')?.trim()
      if (text && /^https?:\/\/\S+$/i.test(text)) { e.preventDefault(); openLink(text, onPick) }
    }
    window.addEventListener('paste', paste)
    return () => window.removeEventListener('paste', paste)
  }, [busy, onPick])

  return (
    <main className="home" ref={root}>
      <section className="table">
        <div className="hero">
          <h1>
            <span className="hero-line"><span>Was this face</span></span>{' '}
            <span className="hero-line"><span>made by a&nbsp;machine?</span></span>
          </h1>
          <p className="hero-sub">Look closer. Every image leaves evidence.</p>
          <p className="lede quiet">
            DeepScan checks a photo with a detector trained on images from 4,803 different generators, then shows which
            parts of the picture decided the answer. It runs in your browser, so nothing is uploaded.
          </p>
          <div className="actions">
            <button className="btn primary" onClick={() => photo.current.click()} disabled={busy}>
              {busy ? steps.read?.detail || 'Opening the video' : 'Upload a photo'}
            </button>
            <button className="btn" onClick={() => video.current.click()} disabled={busy}>Upload a video</button>
            <Link className="btn" to="/live">Use your camera</Link>
            <input ref={photo} type="file" accept="image/*" multiple hidden onChange={pickFile(photo)} />
            <input ref={video} type="file" accept="video/*" hidden onChange={pickFile(video)} />
          </div>
          <DropZone onPick={onPick} busy={busy} />
          <LinkForm onPick={onPick} busy={busy} />
          {error && <p className="notice" role="alert">{error}</p>}
        </div>

        <section className="spread" ref={spread} aria-label="Sample prints to examine">
          <div className="spread-head">
            <p className="spread-note">Or pick up a print. Some came from a camera, some from a generator.</p>
            <label className="reveal-toggle">
              <input type="checkbox" checked={sources} onChange={(e) => setSources(e.target.checked)} />
              Show where each came from
            </label>
          </div>
          <div className="spread-tilt">
            {SAMPLES.map((s, i) => (
              <button
                key={s.id}
                className={`sample s${i}`}
                style={{ '--depth': [0.6, 1, 0.4, 0.8, 0.5, 1.2][i] }}
                onClick={(e) => onPick({ sample: s }, e.currentTarget.querySelector('img'))}
                aria-label={`Examine sample print ${i + 1}${sources ? `, ${SOURCE[s.truth].toLowerCase()}` : ''}`}
              >
                <img src={s.src} alt="" draggable="false" />
                <span className={`source t-${s.truth} ${sources ? 'on' : ''}`} aria-hidden="true">{SOURCE[s.truth]}</span>
              </button>
            ))}
          </div>
        </section>

        <div className={`dropveil ${dragging ? 'on' : ''}`} aria-hidden="true">
          <p>Drop it on the table</p>
        </div>
      </section>

      <Stages />
      <Explorer />

      <section className="cta">
        <h2>Look beyond the image.</h2>
        <p className="lede">Discover what the pixels are telling you.</p>
        <div className="actions">
          <button className="btn primary" onClick={() => { window.scrollTo({ top: 0, behavior: reduced() ? 'auto' : 'smooth' }); setTimeout(() => photo.current?.click(), reduced() ? 0 : 500) }}>Examine a photo</button>
          <Link className="btn" to="/how">How the detector works</Link>
        </div>
      </section>
    </main>
  )
}

function DropZone({ onPick, busy }) {
  const input = useRef(null)
  const [over, setOver] = useState(false)
  return (
    <div
      className={`hero-drop ${over ? 'over' : ''}`}
      onDragOver={(e) => { e.preventDefault(); setOver(true) }}
      onDragLeave={() => setOver(false)}
      onDrop={() => setOver(false)}
    >
      <button className="linkish" onClick={() => input.current.click()} disabled={busy}>Drop files here, paste, or browse</button>
      <span className="small quiet">JPG, PNG, WebP, MP4 or WebM. Faces work best. Drop several photos to sort them by score. Video is read as 12 still frames.</span>
      <input ref={input} type="file" accept="image/*,video/*" multiple hidden onChange={(e) => e.target.files.length && onPick({ files: [...e.target.files] })} />
    </div>
  )
}

/** Fetch an image from a link. Works when the site allows other pages to read its images (many do, many don’t). */
async function openLink(url, onPick, setMsg = () => {}) {
  setMsg('Fetching the image…')
  try {
    const res = await fetch(url, { mode: 'cors', credentials: 'omit' })
    if (!res.ok) throw new Error(`status ${res.status}`)
    const blob = await res.blob()
    if (!/^(image|video)\//.test(blob.type)) {
      setMsg('That link leads to a web page, not an image. Right-click the image itself and copy its address.')
      return
    }
    const name = decodeURIComponent(new URL(url).pathname.split('/').pop() || 'Linked image').slice(0, 80)
    setMsg('')
    onPick({ file: new File([blob], name, { type: blob.type }) })
  } catch {
    setMsg('That site doesn’t let other pages read its images. Save the image, then drop it here.')
  }
}

function LinkForm({ onPick, busy }) {
  const [url, setUrl] = useState('')
  const [msg, setMsg] = useState('')
  return (
    <form className="link-form" onSubmit={(e) => { e.preventDefault(); if (url.trim()) openLink(url.trim(), onPick, setMsg) }}>
      <label className="field">
        <span>Or paste a link to an image</span>
        <span className="link-row">
          <input type="url" inputMode="url" placeholder="https://…/photo.jpg" value={url} onChange={(e) => setUrl(e.target.value)} disabled={busy} />
          <button className="btn" disabled={busy || !url.trim()}>Open</button>
        </span>
      </label>
      {msg && <p className="small" role="status">{msg}</p>}
    </form>
  )
}

const STAGE_COPY = [
  {
    title: 'Open the detector',
    text: 'A vision transformer, about 16 MB, downloads once and stays in your browser. It uses the graphics chip when it can and the processor when it can’t.',
  },
  {
    title: 'Read the whole image',
    text: 'The photo is scaled so its short side is 440 pixels, then the centre 384 square is read. One number comes out: how strongly the image looks generated.',
  },
  {
    title: 'Blur each area in turn',
    text: 'DeepScan blurs a patch, reads the image again, and measures how far the score moved. Sixteen positions later, it knows which areas the verdict depended on.',
  },
  {
    title: 'Read the frequency fingerprint',
    text: 'A Fourier transform turns the image into its frequencies. Some generators leave regular patterns there. It is shown for you to look at; it does not change the score.',
  },
]

/** Four stages of an examination. The picture is an illustration of each step, not a real result. */
function Stages() {
  const root = useRef(null)
  const [active, setActive] = useState(0)
  const spec = useRef(null)

  useLayoutEffect(() => {
    const ctx = gsap.context(() => {
      gsap.utils.toArray('.stage').forEach((el, i) => {
        ScrollTrigger.create({ trigger: el, start: 'top 60%', end: 'bottom 60%', onToggle: (s) => s.isActive && setActive(i) })
      })
    }, root)
    return () => ctx.revert()
  }, [])

  // A real spectrum of the sample, computed when the section comes near (no model needed)
  useEffect(() => {
    const io = new IntersectionObserver(async ([e]) => {
      if (!e.isIntersecting) return
      io.disconnect()
      const img = new Image()
      img.src = SAMPLES[0].src
      await img.decode()
      const s = await spectrum(img, img.naturalWidth, img.naturalHeight)
      drawSpectrum(spec.current, s.log)
    }, { rootMargin: '400px' })
    io.observe(root.current)
    return () => io.disconnect()
  }, [])

  return (
    <section className="stages" ref={root} aria-labelledby="stages-h">
      <div className="stages-visual" aria-hidden="true">
        <div className={`sv sv-${active}`}>
          <div className="sv-print">
            <img src={SAMPLES[0].src} alt="" />
            <span className="sv-square" />
            <span className="sv-window" />
            <canvas ref={spec} className="sv-spectrum" />
            <span className="sv-load"><span /></span>
          </div>
          <p className="sv-label">Illustration of step {active + 1}</p>
        </div>
      </div>
      <div className="stages-copy">
        <h2 id="stages-h">What happens to your photo</h2>
        <ol>
          {STAGE_COPY.map((s, i) => (
            <li key={i} className={`stage ${active === i ? 'on' : ''}`}>
              <h3>{s.title}</h3>
              <p>{s.text}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}

const FEATURES = [
  { key: 'map', name: 'Evidence map', text: 'Contour lines on the print show where the verdict came from. Switch to a filled field, turn on the grid, and open any square to see how much the score moved when it was hidden.', link: ['/', 'Examine a sample'] },
  { key: 'freq', name: 'Frequency inspector', text: 'Zoom into the image’s Fourier spectrum, switch between log and linear brightness, and point at any frequency to read the pattern it stands for.', link: ['/how', 'Learn to read one'] },
  { key: 'video', name: 'Video contact sheet', text: 'Twelve frames from across a video, scored one by one and laid out like a strip of film. Pick any frame to put it on the print and explain it.', link: null },
  { key: 'live', name: 'Live camera', text: 'Point your camera at a face, on a screen or in a printed photo, and watch the score move about twice a second.', link: ['/live', 'Open the camera'] },
  { key: 'log', name: 'Case log', text: 'Every examination is kept in this browser with its print, evidence and spectrum. Search it, compare two cases side by side, export it, or clear it.', link: ['/log', 'Open the log'] },
  { key: 'stress', name: 'Stress test', text: 'Re-save a photo the way social media would, then shrink it and screenshot it, and see whether the verdict survives. Every version is scored for real.', link: null },
  { key: 'blur', name: 'Blur it yourself', text: 'Paint over any part of the face and watch the score react after each stroke. It is the evidence sweep, done by your own hand.', link: null },
  { key: 'quiz', name: 'Camera or generator?', text: 'Test your own eye against the detector on a set of prints, then see where you both looked.', link: ['/quiz', 'Take the quiz'] },
  { key: 'private', name: 'Private by design', text: 'There is no server doing the work. The model runs on your device, and closing the tab is enough to forget a photo, unless it is in your case log.', link: ['/about', 'About DeepScan'] },
]

function Explorer() {
  const [k, setK] = useState('map')
  const f = FEATURES.find((x) => x.key === k)
  return (
    <section className="explorer" aria-labelledby="explorer-h">
      <h2 id="explorer-h">Inside DeepScan</h2>
      <div className="explorer-body">
        <div className="explorer-tabs" role="tablist" aria-label="Features">
          {FEATURES.map((x) => (
            <button
              key={x.key}
              role="tab"
              id={`tab-${x.key}`}
              aria-selected={k === x.key}
              aria-controls="feature-panel"
              className={k === x.key ? 'on' : ''}
              onClick={() => setK(x.key)}
            >
              {x.name}
            </button>
          ))}
        </div>
        <div className="explorer-panel" role="tabpanel" id="feature-panel" aria-labelledby={`tab-${k}`} key={k}>
          <FeatureArt k={k} />
          <div>
            <h3>{f.name}</h3>
            <p>{f.text}</p>
            {f.link && <Link to={f.link[0]} className="linkish">{f.link[1]}</Link>}
          </div>
        </div>
      </div>
    </section>
  )
}

/** Small drawings of each feature. Schematic, not results. */
function FeatureArt({ k }) {
  if (k === 'map') return (
    <svg className="fart" viewBox="0 0 200 150" aria-hidden="true">
      <rect x="20" y="10" width="160" height="130" className="fa-paper" />
      {[0, 1, 2, 3, 4].map((r) => [0, 1, 2, 3, 4].map((c) => <rect key={`${r}${c}`} x={45 + c * 22} y={20 + r * 22} width="22" height="22" className="fa-cell" />))}
      <path d="M78 52c14-10 36-6 42 8s-6 30-22 30-30-8-30-20 4-14 10-18z" className="fa-contour" />
      <path d="M86 60c8-5 20-3 24 4s-3 16-12 16-16-4-16-10 2-7 4-10z" className="fa-contour" />
    </svg>
  )
  if (k === 'freq') return (
    <svg className="fart" viewBox="0 0 200 150" aria-hidden="true">
      <rect x="40" y="10" width="130" height="130" className="fa-dark" />
      <circle cx="105" cy="75" r="26" className="fa-glow" />
      {[[-40, 0], [40, 0], [0, -40], [0, 40], [-40, -40], [40, 40], [-40, 40], [40, -40]].map(([x, y], i) => <circle key={i} cx={105 + x} cy={75 + y} r="2.4" className="fa-dot" />)}
    </svg>
  )
  if (k === 'video') return (
    <svg className="fart" viewBox="0 0 200 150" aria-hidden="true">
      <rect x="6" y="40" width="188" height="70" className="fa-film" />
      {Array.from({ length: 5 }, (_, i) => <rect key={i} x={14 + i * 36} y="52" width="30" height="40" className="fa-frame" />)}
      {Array.from({ length: 13 }, (_, i) => <rect key={i} x={10 + i * 14.5} y="43" width="6" height="4" rx="1" className="fa-hole" />)}
      {Array.from({ length: 13 }, (_, i) => <rect key={i} x={10 + i * 14.5} y="103" width="6" height="4" rx="1" className="fa-hole" />)}
      <ellipse cx="85" cy="72" rx="20" ry="27" className="fa-contour" />
    </svg>
  )
  if (k === 'live') return (
    <svg className="fart" viewBox="0 0 200 150" aria-hidden="true">
      <rect x="20" y="20" width="160" height="110" className="fa-dark" />
      <rect x="65" y="30" width="70" height="70" className="fa-live" />
      <polyline points="25,120 50,118 70,121 90,110 110,92 130,88 150,90 175,86" className="fa-trace" />
    </svg>
  )
  if (k === 'stress') return (
    <svg className="fart" viewBox="0 0 200 150" aria-hidden="true">
      {[0.97, 0.95, 0.9, 0.62, 0.93].map((v, i) => <g key={i}><rect x="30" y={22 + i * 22} width="140" height="9" className="fa-track" /><rect x="30" y={22 + i * 22} width={140 * v} height="9" className={v > 0.85 ? 'fa-bar' : 'fa-bar amber'} /></g>)}
    </svg>
  )
  if (k === 'blur') return (
    <svg className="fart" viewBox="0 0 200 150" aria-hidden="true">
      <rect x="45" y="10" width="110" height="130" className="fa-paper" />
      <path d="M70 60c18-14 44-12 58 4" className="fa-brush" />
      <circle cx="128" cy="64" r="13" className="fa-contour" />
    </svg>
  )
  if (k === 'quiz') return (
    <svg className="fart" viewBox="0 0 200 150" aria-hidden="true">
      <rect x="28" y="22" width="64" height="80" className="fa-paper" transform="rotate(-6 60 62)" />
      <rect x="108" y="22" width="64" height="80" className="fa-paper" transform="rotate(5 140 62)" />
      <text x="60" y="128" textAnchor="middle" className="fa-q">?</text><text x="140" y="128" textAnchor="middle" className="fa-q">?</text>
    </svg>
  )
  if (k === 'log') return (
    <svg className="fart" viewBox="0 0 200 150" aria-hidden="true">
      {[0, 1, 2].map((i) => <rect key={i} x={30 + i * 50} y={30 + (i % 2) * 10} width="44" height="54" className="fa-paper" transform={`rotate(${[-5, 3, -2][i]} ${52 + i * 50} 60)`} />)}
      <line x1="30" x2="170" y1="110" y2="110" className="fa-rule" />
      <line x1="30" x2="140" y1="124" y2="124" className="fa-rule" />
    </svg>
  )
  return (
    <svg className="fart" viewBox="0 0 200 150" aria-hidden="true">
      <rect x="50" y="22" width="100" height="72" rx="4" className="fa-paper" />
      <rect x="40" y="94" width="120" height="8" rx="2" className="fa-dark" />
      <path d="M100 40v24M88 52h24" className="fa-contour" />
      <circle cx="100" cy="52" r="16" className="fa-contour" />
    </svg>
  )
}
