import { useEffect, useRef, useState } from 'react'
import { VIT_AI, VIT_MAYBE, formatScore, score, sigmoid, verdictOf, capture, analysedRect } from '../lib/engine'
import { errorLevel, reportCard, squareOf, stressTest } from '../lib/forensics'
import { cropFace, findFaces } from '../lib/faces'

const INK = { ai: '#d62839', camera: '#5b6467', unclear: '#b7791f' }
const WORD = { ai: 'Made by AI', camera: 'No traces found', unclear: 'Could be AI' }
const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** A sheet of paper laid over the table. */
export function Sheet({ open, onClose, title, wide, children }) {
  const d = useRef(null)
  useEffect(() => {
    const el = d.current
    if (open && !el.open) el.showModal()
    if (!open && el.open) el.close()
  }, [open])
  return (
    <dialog ref={d} className={`sheet ${wide ? 'wide' : ''}`} onClose={onClose} onClick={(e) => e.target === d.current && onClose()} aria-label={title}>
      {open && (
        <div className="bench-sheet">
          <header className="fi-head">
            <h2>{title}</h2>
            <button className="btn" onClick={onClose}>Close</button>
          </header>
          {children}
        </div>
      )}
    </dialog>
  )
}

const TOOLS = [
  { key: 'stress', name: 'Stress test', text: 'Re-save it the way the internet would and see if the verdict holds.' },
  { key: 'blur', name: 'Blur it yourself', text: 'Paint over any part of the face and watch the score react.' },
  { key: 'terrain', name: 'Evidence terrain', text: 'The evidence map as a landscape you can turn around.' },
  { key: 'faces', name: 'Find faces', text: 'Score every face in the photo, not just the centre.' },
  { key: 'ela', name: 'Compression differences', text: 'Error level analysis, a classic forensic view.' },
  { key: 'card', name: 'Save a report card', text: 'A picture of the result, ready to share.' },
]

/** Further checks on the examined photo. Every number comes from the real detector. */
export default function Bench({ source, w, h, result, ev, name, printCanvas, onExamine }) {
  const [open, setOpen] = useState(null)
  const close = () => setOpen(null)
  const wide = w / h > 1.25 || h / w > 1.25
  const rect = (!result.frames && result.focus) || null // the square the evidence map belongs to
  return (
    <section className="bench" data-reveal aria-labelledby="bench-h">
      <h3 id="bench-h">More checks</h3>
      <ul>
        {TOOLS.filter((t) => t.key !== 'terrain' || ev).map((t) => (
          <li key={t.key}>
            <button onClick={() => setOpen(t.key)}>
              <strong>{t.name}</strong>
              <span>{t.key === 'faces' && wide ? 'This photo is wide and may hold several people. Score each face on its own.' : t.text}</span>
            </button>
          </li>
        ))}
      </ul>
      <Sheet open={open === 'stress'} onClose={close} title="Stress test"><Stress source={source} w={w} h={h} /></Sheet>
      <Sheet open={open === 'blur'} onClose={close} title="Blur it yourself" wide><BlurLab source={source} w={w} h={h} rect={rect} /></Sheet>
      <Sheet open={open === 'terrain'} onClose={close} title="Evidence terrain" wide>{ev && <Terrain source={source} w={w} h={h} rect={rect} ev={ev} verdict={result.verdict} />}</Sheet>
      <Sheet open={open === 'faces'} onClose={close} title="Faces in this photo" wide><Faces source={source} w={w} h={h} rect={rect} name={name} onExamine={(c, n) => { close(); onExamine(c, n) }} /></Sheet>
      <Sheet open={open === 'ela'} onClose={close} title="Compression differences" wide><Ela source={source} w={w} h={h} /></Sheet>
      <Sheet open={open === 'card'} onClose={close} title="Report card"><Card printCanvas={printCanvas} w={w} h={h} result={result} ev={ev} name={name} /></Sheet>
    </section>
  )
}

/* ---------- Stress test ---------- */
function Stress({ source, w, h }) {
  const [rows, setRows] = useState([])
  const [state, setState] = useState('running')
  useEffect(() => {
    let off = false
    stressTest(source, w, h, (r) => !off && setRows(r)).then(() => !off && setState('done')).catch(() => !off && setState('error'))
    return () => { off = true }
  }, [source, w, h])
  const base = rows[0]?.verdict
  const held = rows.filter((r) => r.verdict === base).length
  return (
    <div className="stress">
      <p className="small quiet">Each version is made in your browser and scored by the same detector. Nothing is simulated.</p>
      <ol className="stress-rows">
        {rows.map((r) => (
          <li key={r.key} className={r.verdict !== base ? 'flip' : ''}>
            <div><strong>{r.name}</strong><span className="small quiet">{r.note}, {r.dims} px</span></div>
            <span className="stress-bar" aria-hidden="true"><span style={{ width: `${r.p * 100}%`, background: INK[r.verdict] }} /></span>
            <span className="stress-num" style={{ color: INK[r.verdict] }}>{formatScore(r.p)}</span>
          </li>
        ))}
        {state === 'running' && <li className="pending"><div><strong>Scoring version {rows.length + 1} of 6</strong></div></li>}
      </ol>
      {state === 'done' && (
        <p className="stress-sum">
          {held === rows.length
            ? `The verdict held in all ${rows.length} versions. It is not easily shaken by reposting.`
            : `The verdict changed in ${rows.length - held} of ${rows.length - 1} rough versions. Treat it with extra caution: a reposted copy of this photo could read differently.`}
        </p>
      )}
      {state === 'error' && <p className="notice">The stress test stopped. Try again.</p>}
    </div>
  )
}

/* ---------- Blur it yourself ---------- */
function BlurLab({ source, w, h, rect }) {
  const view = useRef(null)
  const sq = useRef(null)
  const blurred = useRef(null)
  const mask = useRef(null)
  const painting = useRef(false)
  const [brush, setBrush] = useState(34)
  const [base, setBase] = useState(null)
  const [p, setP] = useState(null)
  const [z, setZ] = useState(null)
  const [z0, setZ0] = useState(null)
  const [busy, setBusy] = useState(false)
  const [history, setHistory] = useState([])
  const S = 384

  const compose = () => {
    const c = view.current, ctx = c.getContext('2d')
    ctx.globalCompositeOperation = 'source-over'
    ctx.drawImage(sq.current, 0, 0)
    // blurred pixels where the mask is painted
    const tmp = document.createElement('canvas'); tmp.width = tmp.height = S
    const t = tmp.getContext('2d')
    t.drawImage(mask.current, 0, 0)
    t.globalCompositeOperation = 'source-in'
    t.drawImage(blurred.current, 0, 0)
    ctx.drawImage(tmp, 0, 0)
  }
  const read = async () => {
    setBusy(true)
    const data = view.current.getContext('2d').getImageData(0, 0, S, S).data
    const [zz] = await score([data])
    const v = sigmoid(zz)
    setP(v); setZ(zz); setBusy(false)
    return { v, zz }
  }

  useEffect(() => {
    sq.current = squareOf(source, w, h, S, rect)
    const b = document.createElement('canvas'); b.width = b.height = S
    const bctx = b.getContext('2d')
    bctx.filter = 'blur(12px)'
    bctx.drawImage(sq.current, -20, -20, S + 40, S + 40)
    blurred.current = b
    const m = document.createElement('canvas'); m.width = m.height = S
    mask.current = m
    view.current.width = view.current.height = S
    compose()
    read().then(({ v, zz }) => { setBase(v); setZ0(zz); setHistory([v]) })
  }, [source, w, h]) // eslint-disable-line react-hooks/exhaustive-deps

  const at = (e) => {
    const r = view.current.getBoundingClientRect()
    return [((e.clientX - r.left) / r.width) * S, ((e.clientY - r.top) / r.height) * S]
  }
  const dab = (e) => {
    const [x, y] = at(e)
    const m = mask.current.getContext('2d')
    const g = m.createRadialGradient(x, y, brush * 0.55, x, y, brush)
    g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)')
    m.fillStyle = g
    m.beginPath(); m.arc(x, y, brush, 0, Math.PI * 2); m.fill()
    compose()
  }
  const down = (e) => { if (busy) return; painting.current = true; view.current.setPointerCapture(e.pointerId); dab(e) }
  const move = (e) => painting.current && dab(e)
  const up = async () => {
    if (!painting.current) return
    painting.current = false
    const { v } = await read()
    setHistory((hs) => [...hs, v].slice(-24))
  }
  const reset = async () => {
    mask.current.getContext('2d').clearRect(0, 0, S, S)
    compose()
    const { v } = await read()
    setHistory([v])
  }

  const delta = p != null && base != null ? (p - base) * 100 : null
  const dz = z != null && z0 != null ? z - z0 : null
  const v = p == null ? null : verdictOf(p)
  const touched = history.length > 1
  const message = !touched
    ? 'Drag across the photo to blur part of it.'
    : Math.abs(delta) >= 0.01
      ? `${delta > 0 ? 'Up' : 'Down'} ${Math.abs(delta).toFixed(2)} points from the untouched photo${v !== verdictOf(base) ? `, and the verdict is now ${WORD[v].toLowerCase()}` : ''}.`
      : `The score is pinned near the ${p > 0.5 ? 'top' : 'bottom'}, but the detector’s raw output moved ${Math.abs(dz).toFixed(2)} ${dz < 0 ? 'towards camera' : 'towards generated'}. Keep going.`
  return (
    <div className="blurlab">
      <div className="bl-canvas">
        <canvas
          ref={view}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          style={{ '--brush': `${brush}px` }}
          role="img"
          aria-label="The analysed square. Drag across it to blur areas."
        />
        {busy && <span className="bl-busy">Reading…</span>}
      </div>
      <div className="bl-side">
        <p className="score" style={{ '--v': v ? INK[v] : undefined }}>
          <span className="num">{p == null ? '—' : formatScore(p)}</span>
          <span className="unit">AI score, out of 100</span>
        </p>
        <p className="bl-delta" aria-live="polite">
          {message}
        </p>
        <Spark values={history} />
        {dz != null && touched && <p className="small quiet">Raw output (logit): {z0.toFixed(2)} at the start, {z.toFixed(2)} now. Above 1.7 reads as generated, below −1.7 as camera.</p>}
        <label className="field">
          <span>Brush size</span>
          <input type="range" min="12" max="80" value={brush} onChange={(e) => setBrush(+e.target.value)} />
        </label>
        <div className="actions"><button className="btn" onClick={reset} disabled={busy}>Start again</button></div>
        <p className="small quiet">
          This is how the evidence map is made, by hand. If hiding the eyes barely moves the score but hiding the skin does, the
          detector is reading texture, not features. The score is read after each stroke.
        </p>
      </div>
    </div>
  )
}

function Spark({ values }) {
  if (values.length < 2) return <div className="spark" />
  const W = 240, H = 46
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * W},${H - 3 - v * (H - 6)}`).join(' ')
  return (
    <svg className="spark" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Score after each stroke">
      <rect x="0" y={H - 3 - VIT_AI * (H - 6)} width={W} height={(VIT_AI - VIT_MAYBE) * (H - 6)} className="tl-band" />
      <polyline points={pts} className="tl-line" />
    </svg>
  )
}

/* ---------- Evidence terrain ---------- */
function Terrain({ source, w, h, rect, ev, verdict }) {
  const host = useRef(null)
  useEffect(() => {
    let dispose = () => {}
    let alive = true
    ;(async () => {
      const THREE = await import('three')
      const { OrbitControls } = await import('three/examples/jsm/controls/OrbitControls.js')
      if (!alive) return
      const el = host.current
      const W = el.clientWidth, H = el.clientHeight
      const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
      renderer.setPixelRatio(Math.min(2, devicePixelRatio))
      renderer.setSize(W, H)
      el.appendChild(renderer.domElement)
      const scene = new THREE.Scene()
      const cam = new THREE.PerspectiveCamera(35, W / H, 0.01, 20)
      cam.position.set(0, -1.55, 1.35)
      cam.up.set(0, 0, 1)
      const controls = new OrbitControls(cam, renderer.domElement)
      controls.enableDamping = true
      controls.autoRotate = !reduced()
      controls.autoRotateSpeed = 0.9
      controls.minDistance = 0.8; controls.maxDistance = 4
      controls.maxPolarAngle = Math.PI * 0.48
      controls.addEventListener('start', () => { controls.autoRotate = false })

      // Height from the evidence grid, smoothly interpolated
      const g = ev.grid, sup = ev.support
      const at = (u, v) => {
        const x = Math.min(g - 1, Math.max(0, u * g - 0.5)), y = Math.min(g - 1, Math.max(0, v * g - 0.5))
        const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(g - 1, x0 + 1), y1 = Math.min(g - 1, y0 + 1)
        const sx = x - x0, sy = y - y0
        const s = (t) => t * t * (3 - 2 * t)
        const a = sup[y0 * g + x0], b = sup[y0 * g + x1], c = sup[y1 * g + x0], d = sup[y1 * g + x1]
        return (a * (1 - s(sx)) + b * s(sx)) * (1 - s(sy)) + (c * (1 - s(sx)) + d * s(sx)) * s(sy)
      }
      // Texture: the analysed square, inked where the evidence rises
      const S = 512
      const tex = squareOf(source, w, h, S, rect)
      const tctx = tex.getContext('2d')
      const img = tctx.getImageData(0, 0, S, S)
      const ink = new THREE.Color(INK[verdict])
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        const k = (y * S + x) * 4, t = at(x / S, y / S) * 0.6
        img.data[k] = img.data[k] * (1 - t) + ink.r * 255 * t
        img.data[k + 1] = img.data[k + 1] * (1 - t) + ink.g * 255 * t
        img.data[k + 2] = img.data[k + 2] * (1 - t) + ink.b * 255 * t
      }
      tctx.putImageData(img, 0, 0)
      const map = new THREE.CanvasTexture(tex)
      map.colorSpace = THREE.SRGBColorSpace

      const N = 120
      const geo = new THREE.PlaneGeometry(1, 1, N, N)
      const pos = geo.attributes.position
      for (let i = 0; i < pos.count; i++) {
        const u = pos.getX(i) + 0.5, v = 0.5 - pos.getY(i)
        pos.setZ(i, at(u, v) * 0.24)
      }
      geo.computeVertexNormals()
      const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map, roughness: 0.85, metalness: 0, side: THREE.DoubleSide }))
      scene.add(mesh)
      // A paper shadow under the print
      const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.08, 1.08), new THREE.MeshBasicMaterial({ color: 0x1a1e20, transparent: true, opacity: 0.12 }))
      shadow.position.z = -0.01
      scene.add(shadow)
      scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8f90, 1.6))
      const sun = new THREE.DirectionalLight(0xffffff, 1.8)
      sun.position.set(-1, -1.2, 2)
      scene.add(sun)

      let raf
      const tick = () => { raf = requestAnimationFrame(tick); controls.update(); renderer.render(scene, cam) }
      tick()
      const ro = new ResizeObserver(() => {
        const W2 = el.clientWidth, H2 = el.clientHeight
        renderer.setSize(W2, H2); cam.aspect = W2 / H2; cam.updateProjectionMatrix()
      })
      ro.observe(el)
      dispose = () => {
        cancelAnimationFrame(raf); ro.disconnect(); controls.dispose()
        geo.dispose(); map.dispose(); mesh.material.dispose(); renderer.dispose()
        renderer.domElement.remove()
      }
    })()
    return () => { alive = false; dispose() }
  }, [source, w, h, ev, verdict])
  return (
    <div className="terrain">
      <div ref={host} className="terrain-gl" aria-label="Three-dimensional view of the evidence map over the photo. Drag to turn it." role="img" />
      <p className="small quiet">
        Height is the evidence measured for each area: the higher the ground, the more the verdict depended on it. Drag to turn,
        scroll or pinch to move closer. Same data as the contours on the print.
      </p>
    </div>
  )
}

/* ---------- Faces ---------- */
function Faces({ source, w, h, rect, name, onExamine }) {
  const [state, setState] = useState('loading')
  const [faces, setFaces] = useState([])
  const thumb = useRef(null)
  useEffect(() => {
    let off = false
    ;(async () => {
      try {
        const found = await findFaces(source, w, h)
        if (off) return
        if (!found.length) { setState('none'); return }
        setState('scoring')
        const crops = found.map((f) => cropFace(source, f))
        const zs = await score(crops.map((c) => capture(c, c.width, c.height)))
        if (off) return
        const r = rect || analysedRect(w, h)
        setFaces(found.map((f, i) => {
          const cx = f.x + f.s / 2, cy = f.y + f.s / 2
          const inside = cx > r.x && cx < r.x + r.s && cy > r.y && cy < r.y + r.s && f.s < r.s * 0.9
          return { ...f, crop: crops[i], p: sigmoid(zs[i]), inside }
        }))
        setState('done')
      } catch (e) {
        console.error(e)
        if (!off) setState('error')
      }
    })()
    return () => { off = true }
  }, [source, w, h])

  useEffect(() => {
    const c = thumb.current
    if (!c) return
    const k = Math.min(1, 640 / Math.max(w, h))
    c.width = w * k; c.height = h * k
    const ctx = c.getContext('2d')
    ctx.drawImage(source, 0, 0, c.width, c.height)
    const r = rect || analysedRect(w, h)
    ctx.setLineDash([6, 5]); ctx.strokeStyle = 'rgba(251,252,251,0.9)'; ctx.lineWidth = 1.5
    ctx.strokeRect(r.x * k, r.y * k, r.s * k, r.s * k)
    ctx.setLineDash([])
    faces.forEach((f, i) => {
      const col = INK[verdictOf(f.p)]
      ctx.strokeStyle = col; ctx.lineWidth = 3
      ctx.strokeRect(f.x * k, f.y * k, f.s * k, f.s * k)
      ctx.fillStyle = col; ctx.fillRect(f.x * k, f.y * k, 26, 24)
      ctx.fillStyle = '#fff'; ctx.font = '700 15px system-ui'; ctx.fillText(String(i + 1), f.x * k + 8, f.y * k + 17)
    })
  }, [faces, source, w, h])

  return (
    <div className="faces">
      <div className="faces-map">
        <canvas ref={thumb} role="img" aria-label="The photo with each face found boxed and numbered" />
        <p className="small quiet">The dashed square is the area the evidence map covers.</p>
      </div>
      <div className="faces-list">
        {state === 'loading' && <p className="quiet">Loading the face finder (about 11 MB, first time only)…</p>}
        {state === 'scoring' && <p className="quiet">Scoring each face…</p>}
        {state === 'none' && <p>No faces found. The face finder looks for faces turned roughly towards the camera; very small or side-on faces can be missed.</p>}
        {state === 'error' && <p className="notice">The face finder couldn’t start in this browser.</p>}
        {faces.length > 0 && (
          <ol>
            {faces.map((f, i) => (
              <li key={i} className={`v-${verdictOf(f.p)}`}>
                <canvas ref={(c) => { if (c && !c.dataset.d) { c.width = c.height = 96; c.getContext('2d').drawImage(f.crop, 0, 0, 96, 96); c.dataset.d = 1 } }} aria-hidden="true" />
                <div>
                  <p><strong>Face {i + 1}</strong>{f.inside ? ', inside the main square' : ', outside the main square'}</p>
                  <p className="score-inline" style={{ color: INK[verdictOf(f.p)] }}>{formatScore(f.p)} <span>{WORD[verdictOf(f.p)]}</span></p>
                  <button className="linkish" onClick={() => onExamine(f.crop, `Face ${i + 1} from ${name}`)}>Examine this face in full</button>
                </div>
              </li>
            ))}
          </ol>
        )}
        {faces.length > 0 && <p className="small quiet">Each face is cropped with room around it and scored on its own. A face can be generated and pasted into a real photo, so faces in one picture can disagree.</p>}
      </div>
    </div>
  )
}

/* ---------- Error level analysis ---------- */
function Ela({ source, w, h }) {
  const out = useRef(null)
  const [ela, setEla] = useState(null)
  const [mix, setMix] = useState(0.85)
  useEffect(() => { errorLevel(source, w, h).then(setEla) }, [source, w, h])
  useEffect(() => {
    const c = out.current
    if (!c || !ela) return
    c.width = ela.width; c.height = ela.height
    const ctx = c.getContext('2d')
    ctx.globalAlpha = 1; ctx.drawImage(source, 0, 0, c.width, c.height)
    ctx.globalAlpha = mix; ctx.drawImage(ela, 0, 0)
    ctx.globalAlpha = 1
  }, [ela, mix, source])
  return (
    <div className="ela">
      <div className="ela-view">{ela ? <canvas ref={out} role="img" aria-label="Error level analysis of the photo" /> : <p className="quiet">Re-saving and comparing…</p>}</div>
      <div>
        <label className="field">
          <span>Photo ↔ differences</span>
          <input type="range" min="0" max="1" step="0.01" value={mix} onChange={(e) => setMix(+e.target.value)} />
        </label>
        <p className="small">
          DeepScan saves the photo again as a JPEG and shows how much each pixel changed. Areas pasted in or edited after the last
          save often stand out as brighter or darker patches with hard edges. Even, grainy noise across the picture is normal.
        </p>
        <p className="small quiet">
          This view is separate from the detector and does not change the score. It says little about fully generated images,
          and resized or re-shared photos lose most of the signal.
        </p>
      </div>
    </div>
  )
}

/* ---------- Report card ---------- */
function Card({ printCanvas, w, h, result, ev, name }) {
  const [url, setUrl] = useState(null)
  const [blob, setBlob] = useState(null)
  useEffect(() => {
    let u
    reportCard({ printCanvas, w, h, p: result.p, verdict: result.verdict, reason: ev?.text, name }).then((b) => {
      setBlob(b); u = URL.createObjectURL(b); setUrl(u)
    })
    return () => u && URL.revokeObjectURL(u)
  }, [printCanvas, w, h, result, ev, name])
  const file = blob && new File([blob], 'deepscan-report.png', { type: 'image/png' })
  const canShare = file && navigator.canShare?.({ files: [file] })
  return (
    <div className="card">
      {url ? <img src={url} alt="Report card showing the print, the score and the verdict" /> : <p className="quiet">Composing the card…</p>}
      <div className="actions">
        {url && <a className="btn primary" href={url} download="deepscan-report.png">Download PNG</a>}
        {canShare && <button className="btn" onClick={() => navigator.share({ files: [file], title: 'DeepScan result' }).catch(() => {})}>Share</button>}
      </div>
      <p className="small quiet">The card includes the caveat that this is evidence, not proof, so it travels with the result.</p>
    </div>
  )
}
