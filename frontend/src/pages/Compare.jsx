import { Suspense, lazy, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { getCase, unpackBytes } from '../lib/caselog'
import { analysedRect, formatScore } from '../lib/engine'
import { focus, hotspot, regionName, sentence, supportMap } from '../lib/explain'
import { openImage } from '../lib/media'
import { drawSpectrum } from '../components/Spectrum'

const Inspector = lazy(() => import('../components/Inspector'))
const WORD = { ai: 'Made by AI', camera: 'No traces found', unclear: 'Could be AI' }

async function load(id) {
  const c = getCase(id)
  if (!c?.print) return null
  const m = await openImage(c.print, c.name)
  let ev = null
  if (c.map) {
    const support = supportMap(c.map, c.verdict)
    const spot = hotspot(support, c.grid)
    const concentrated = focus(support) > 0.5
    ev = { map: c.map, grid: c.grid, support, spot, concentrated, text: sentence(c.verdict, regionName(spot.index, c.grid), concentrated) }
  }
  return { c, m, result: { verdict: c.verdict, ...(ev || { map: null, support: null, concentrated: false }) }, text: ev?.text }
}

export default function Compare() {
  const [params] = useSearchParams()
  const [cases, setCases] = useState(null)
  const [view, setView] = useState({ z: 1, x: 0, y: 0 })
  const [sync, setSync] = useState(true)

  useEffect(() => {
    Promise.all([load(params.get('a')), load(params.get('b'))]).then(setCases)
  }, [params])

  if (!cases) return <main className="compare"><p className="quiet">Laying out the prints…</p></main>
  if (cases.some((x) => !x))
    return (
      <main className="compare">
        <h1>Compare two cases</h1>
        <p className="lede">One of those cases is no longer in the log, or was saved without its print.</p>
        <Link className="btn primary" to="/log">Back to the case log</Link>
      </main>
    )

  return (
    <main className="compare">
      <header className="compare-head">
        <h1>Two prints, side by side</h1>
        <p className="lede quiet">Each print keeps its own score and evidence. Seeing them together is a visual aid; the detector judged each one on its own.</p>
        <label className="reveal-toggle">
          <input type="checkbox" checked={sync} onChange={(e) => setSync(e.target.checked)} />
          Zoom and move both prints together
        </label>
      </header>
      <div className="compare-grid">
        {cases.map(({ c, m, result, text }, i) => (
          <section key={c.id} className={`compare-col v-${c.verdict}`} aria-label={`Case ${i + 1}: ${c.name}`}>
            <Suspense fallback={<div className="print-placeholder" style={{ aspectRatio: `${m.w} / ${m.h}` }} />}>
              <Inspector
                source={m.el}
                width={m.w}
                height={m.h}
                rect={analysedRect(m.w, m.h)}
                result={result}
                developed
                maxHeight="58vh"
                {...(sync ? { view, onView: setView } : {})}
                label={`${c.name}, stamped ${WORD[c.verdict]}`}
              />
            </Suspense>
            <div className="compare-read">
              <p className="score"><span className="num">{formatScore(c.p)}</span><span className="unit">AI score, out of 100</span></p>
              <p className="case-name">{c.name}</p>
              <p>{text || `${WORD[c.verdict]}. This case has no evidence map.`}</p>
              {c.spectrum && <MiniSpectrum b64={c.spectrum.log} />}
            </div>
          </section>
        ))}
      </div>
      <p><Link to="/log" className="linkish">Back to the case log</Link></p>
    </main>
  )
}

function MiniSpectrum({ b64 }) {
  return (
    <figure className="spectrum mini">
      <canvas ref={(c) => c && !c.dataset.drawn && (drawSpectrum(c, unpackBytes(b64)), (c.dataset.drawn = 1))} aria-hidden="true" />
      <figcaption className="small quiet">Frequency fingerprint, for looking only. It is not part of the score.</figcaption>
    </figure>
  )
}
