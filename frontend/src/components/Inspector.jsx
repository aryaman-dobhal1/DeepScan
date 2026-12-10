import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import Print from './Print'
import GreaseRing from './GreaseRing'
import Stamp from './Stamp'

export const INK = { ai: '#d62839', camera: '#5b6467', unclear: '#b7791f' }
const STAMP = { ai: 'Made by AI', camera: 'No traces found', unclear: 'Could be AI' }
const MAX_ZOOM = 8

/**
 * The examination workspace: the print plus the instruments around it.
 * Everything drawn here comes from the real analysis (`result`), except the pixel loupe,
 * which only magnifies the original image.
 */
const Inspector = forwardRef(function Inspector(
  { source, width, height, rect, result, sweep, tools = true, developed = false, maxHeight, view: viewProp, onView, label = 'Photograph under examination' },
  ref,
) {
  const printRef = useRef(null)
  const box = useRef(null)
  const loupeCanvas = useRef(null)
  const stampRef = useRef(null)
  const ringRef = useRef(null)
  const [own, setOwn] = useState({ z: 1, x: 0, y: 0 })
  const view = viewProp || own
  const setView = useCallback((v) => (onView ? onView(v) : setOwn(v)), [onView])

  const [style, setStyle] = useState('contours') // contours | field | off
  const [grid, setGrid] = useState(false)
  const [loupeOn, setLoupeOn] = useState(() => window.matchMedia('(pointer: fine)').matches)
  const [compare, setCompare] = useState(false)
  const [divider, setDivider] = useState(0.5)
  const [cell, setCell] = useState(null)
  const [hoverCell, setHoverCell] = useState(null)
  const [lens, setLens] = useState(null)

  useImperativeHandle(ref, () => ({
    get print() { return printRef.current },
    get uniforms() { return printRef.current?.uniforms },
    setHeat: (...a) => printRef.current?.setHeat(...a),
    get element() { return printRef.current?.element },
    get stamp() { return stampRef.current },
    get ring() { return ringRef.current },
  }))

  // Prints that arrive already examined (case log, comparison) skip the darkroom
  useEffect(() => {
    if (!developed || !result) return
    let raf
    const set = () => {
      const p = printRef.current
      if (!p?.uniforms) { raf = requestAnimationFrame(set); return }
      const u = p.uniforms
      u.uSafe.value = 0; u.uDev.value = 1; u.uHeatAmt.value = result.map ? 1 : 0
      u.uInk.value.set(INK[result.verdict])
      if (result.support) p.setHeat(result.support, result.grid)
      requestAnimationFrame(() => ringRef.current?.draw(true))
    }
    set()
    return () => cancelAnimationFrame(raf)
  }, [developed, result])

  // Evidence style and comparison divider feed the shader
  useEffect(() => {
    const u = printRef.current?.uniforms
    if (!u || !result) return
    u.uFill.value = style === 'field' ? 1 : 0
    if (style === 'off' || !result.map) u.uHeatAmt.value = 0
    else if (u.uHeatAmt.value === 0 && u.uDev.value >= 1) u.uHeatAmt.value = 1
    u.uWipe.value = compare ? divider : 1
  }, [style, compare, divider, result])

  useEffect(() => {
    const t = setTimeout(() => printRef.current?.setDetail?.(view.z), 120)
    return () => clearTimeout(t)
  }, [view.z])

  // ---- zoom and pan --------------------------------------------------------
  // The print's inner area (inside its paper border) is the coordinate space for zoom and pan
  const inner = () => {
    const el = printRef.current?.element || box.current
    const r = el.getBoundingClientRect()
    return { left: r.left + el.clientLeft, top: r.top + el.clientTop, width: el.clientWidth, height: el.clientHeight }
  }
  const clamp = (v) => {
    const r = inner()
    const z = Math.min(MAX_ZOOM, Math.max(1, v.z))
    return { z, x: Math.min(0, Math.max(r.width - r.width * z, v.x)), y: Math.min(0, Math.max(r.height - r.height * z, v.y)) }
  }
  const zoomAt = (nz, px, py) => {
    const r = inner()
    px ??= r.width / 2; py ??= r.height / 2
    const cx = (px - view.x) / view.z, cy = (py - view.y) / view.z
    const z = Math.min(MAX_ZOOM, Math.max(1, nz))
    setView(clamp({ z, x: px - cx * z, y: py - cy * z }))
  }
  const fitSquare = () => {
    const r = inner()
    const z = Math.min(width, height) / rect.s // the square fills the shorter side
    const sx = (rect.x / width) * r.width, sy = (rect.y / height) * r.height
    setView(clamp({ z, x: -sx * z + (r.width - (rect.s / width) * r.width * z) / 2, y: -sy * z + (r.height - (rect.s / height) * r.height * z) / 2 }))
  }

  const pointers = useRef(new Map())
  const drag = useRef(null)
  const onWheel = (e) => {
    if (!tools) return
    if (!(e.ctrlKey || e.metaKey) && view.z === 1) return // plain scrolling still scrolls the page
    e.preventDefault()
    const r = inner()
    zoomAt(view.z * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX - r.left, e.clientY - r.top)
  }
  useEffect(() => {
    const el = box.current
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  })

  const local = (e) => {
    const r = inner()
    const b = box.current.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top, w: r.width, h: r.height, bx: e.clientX - b.left, by: e.clientY - b.top }
  }
  const onDown = (e) => {
    if (!tools) return
    if (e.target.closest('button')) return
    pointers.current.set(e.pointerId, local(e))
    box.current.setPointerCapture(e.pointerId)
    const p = local(e)
    if (e.target.closest('.divider')) drag.current = { mode: 'divider' }
    else if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      drag.current = { mode: 'pinch', d: Math.hypot(a.x - b.x, a.y - b.y), z: view.z }
    } else drag.current = { mode: 'pan', sx: p.x, sy: p.y, vx: view.x, vy: view.y }
  }
  const onMove = (e) => {
    const p = local(e)
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, p)
    const d = drag.current
    if (d?.mode === 'divider') {
      setDivider(Math.min(1, Math.max(0, (p.x - view.x) / view.z / p.w)))
    } else if (d?.mode === 'pinch' && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      zoomAt(d.z * (Math.hypot(a.x - b.x, a.y - b.y) / d.d), (a.x + b.x) / 2, (a.y + b.y) / 2)
    } else if (d?.mode === 'pan' && view.z > 1) {
      setView(clamp({ z: view.z, x: d.vx + p.x - d.sx, y: d.vy + p.y - d.sy }))
    }
    if (loupeOn && tools && e.pointerType === 'mouse' && !d) drawLens(p)
  }
  const onUp = (e) => {
    pointers.current.delete(e.pointerId)
    if (pointers.current.size < 2) drag.current = null
  }

  // ---- pixel loupe: magnifies the original pixels under the pointer ----------
  const drawLens = (p) => {
    const ix = ((p.x - view.x) / view.z / p.w) * width
    const iy = ((p.y - view.y) / view.z / p.h) * height
    if (ix < 0 || iy < 0 || ix >= width || iy >= height) return setLens(null)
    setLens({ x: p.bx, y: p.by, ix: Math.floor(ix), iy: Math.floor(iy) })
    const c = loupeCanvas.current
    if (!c) return
    const S = 160, mag = 6
    const srcPerCss = width / (p.w * view.z)
    const span = (S / mag) * srcPerCss
    const ctx = c.getContext('2d')
    c.width = c.height = S
    ctx.imageSmoothingEnabled = false
    ctx.fillStyle = '#fbfcfb'
    ctx.fillRect(0, 0, S, S)
    ctx.drawImage(source, ix - span / 2, iy - span / 2, span, span, 0, 0, S, S)
  }

  // ---- grid cells ------------------------------------------------------------
  const g = result?.grid || 5
  const cellInfo = (i) => {
    if (!result?.map) return null
    const r = Math.floor(i / g), c = i % g
    const s = rect.s / g
    const total = result.support.reduce((a, b) => a + b, 0) || 1
    return {
      i, r, c,
      box: { x: Math.round(rect.x + c * s), y: Math.round(rect.y + r * s), w: Math.round(s), h: Math.round(s) },
      delta: result.map[i],
      share: result.support[i] / total,
    }
  }

  const sq = rect && { left: `${(rect.x / width) * 100}%`, top: `${(rect.y / height) * 100}%`, width: `${(rect.s / width) * 100}%`, height: `${(rect.s / height) * 100}%` }
  const shownCell = hoverCell ?? cell

  return (
    <div className={`inspector ${tools && result ? 'has-tools' : ''}`}>
      {tools && result && (
        <div className="toolbar" role="toolbar" aria-label="Examination tools">
          <div className="seg" role="radiogroup" aria-label="Evidence overlay">
            {[['contours', 'Contours'], ['field', 'Field'], ['off', 'Off']].map(([k, l]) => (
              <button key={k} role="radio" aria-checked={style === k} className={style === k ? 'on' : ''} onClick={() => setStyle(k)}>{l}</button>
            ))}
          </div>
          <button className={`tool ${grid ? 'on' : ''}`} aria-pressed={grid} onClick={() => setGrid((v) => !v)}>Grid</button>
          <button className={`tool ${compare ? 'on' : ''}`} aria-pressed={compare} onClick={() => setCompare((v) => !v)}>Compare</button>
          <button className={`tool loupe-btn ${loupeOn ? 'on' : ''}`} aria-pressed={loupeOn} onClick={() => { setLoupeOn((v) => !v); setLens(null) }}>Loupe</button>
          <span className="zoom">
            <button className="tool" onClick={() => zoomAt(view.z / 1.5)} aria-label="Zoom out" disabled={view.z <= 1}>−</button>
            <output aria-live="off">{Math.round(view.z * 100)}%</output>
            <button className="tool" onClick={() => zoomAt(view.z * 1.5)} aria-label="Zoom in" disabled={view.z >= MAX_ZOOM}>+</button>
            <button className="tool" onClick={fitSquare}>Model’s square</button>
            <button className="tool" onClick={() => setView({ z: 1, x: 0, y: 0 })} disabled={view.z === 1}>Fit</button>
          </span>
        </div>
      )}

      <div
        ref={box}
        className={`viewport ${view.z > 1 ? 'zoomed' : ''} ${lens ? 'lensing' : ''}`}
        data-lenis-prevent={view.z > 1 ? '' : undefined}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onPointerLeave={() => setLens(null)}
        onDoubleClick={(e) => { if (!tools || !result) return; const p = local(e); zoomAt(view.z >= MAX_ZOOM / 2 ? 1 : view.z * 2, p.x, p.y) }}
        role="img"
        aria-label={label}
      >
        <Print ref={printRef} source={source} width={width} height={height} rect={rect} view={view} maxHeight={maxHeight}>
          {sq && (
            <div className="print-square" style={sq}>
              {sweep && (
                <span
                  className="sweep"
                  style={{ left: `${(sweep.c / sweep.grid) * 100}%`, top: `${(sweep.r / sweep.grid) * 100}%`, width: `${(2 / sweep.grid) * 100}%`, height: `${(2 / sweep.grid) * 100}%` }}
                />
              )}
              {result?.concentrated && <GreaseRing ref={ringRef} x={result.spot.x} y={result.spot.y} color={INK[result.verdict]} />}
              {grid && result?.map && (
                <div className="cells" style={{ '--g': g }}>
                  {result.support.map((v, i) => (
                    <button
                      key={i}
                      className={`cell ${cell === i ? 'sel' : ''}`}
                      style={{ '--v': v, '--ink': INK[result.verdict] }}
                      onClick={() => setCell(cell === i ? null : i)}
                      onPointerEnter={() => setHoverCell(i)}
                      onPointerLeave={() => setHoverCell(null)}
                      onFocus={() => setHoverCell(i)}
                      onBlur={() => setHoverCell(null)}
                      aria-label={`Region row ${Math.floor(i / g) + 1}, column ${(i % g) + 1}`}
                      aria-pressed={cell === i}
                    />
                  ))}
                </div>
              )}
            </div>
          )}
          {compare && (
            <div className="divider" style={{ left: `${divider * 100}%` }}>
              <span className="divider-grip" aria-hidden="true" />
              <span className="divider-l">Evidence</span>
              <span className="divider-r">Original</span>
            </div>
          )}
          {result && <Stamp ref={stampRef} color={INK[result.verdict]}>{STAMP[result.verdict]}</Stamp>}
        </Print>
        {lens && (
          <div className="lens" style={{ left: lens.x, top: lens.y }} aria-hidden="true">
            <canvas ref={loupeCanvas} />
            <span>{lens.ix}, {lens.iy} px</span>
          </div>
        )}
      </div>

      {tools && result && (
        <p className="hint small quiet">
          {view.z > 1 ? 'Drag to move around. ' : 'Pinch, double-click or use + to zoom. '}
          {grid ? 'Pick a square to see what the detector measured there.' : 'Turn on the grid to inspect each region.'}
        </p>
      )}
      {grid && shownCell != null && result?.map && <CellDetail info={cellInfo(shownCell)} result={result} source={source} />}
    </div>
  )
})

function CellDetail({ info, result, source }) {
  const c = useRef(null)
  useEffect(() => {
    const cv = c.current
    if (!cv) return
    cv.width = cv.height = 96
    const ctx = cv.getContext('2d')
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(source, info.box.x, info.box.y, info.box.w, info.box.h, 0, 0, 96, 96)
  }, [info.box.x, info.box.y, info.box.w, info.box.h, source])

  const lowered = info.delta > 0 // hiding it lowered the AI score
  const what = lowered
    ? 'Blurring this area lowered the AI score, so the detector found something generator-like here.'
    : 'Blurring this area raised the AI score, so the detector found nothing generator-like there.'
  return (
    <section className="cell-detail" aria-live="polite">
      <canvas ref={c} aria-hidden="true" />
      <div>
        <p className="cd-title">Row {info.r + 1}, column {info.c + 1}</p>
        <dl>
          <div><dt>Pixels</dt><dd>{info.box.x}–{info.box.x + info.box.w}, {info.box.y}–{info.box.y + info.box.h}</dd></div>
          <div><dt>Change in logit when blurred</dt><dd>{info.delta > 0 ? '−' : '+'}{Math.abs(info.delta).toFixed(2)}</dd></div>
          <div><dt>Share of the evidence for this verdict</dt><dd>{Math.round(info.share * 100)}%</dd></div>
        </dl>
        <p className="small">{what} This shows what the detector relied on, not proof that this area was edited.</p>
      </div>
    </section>
  )
}

export default Inspector
