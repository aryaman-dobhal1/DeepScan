import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { clearLog, exportLog, readLog, removeCase } from '../lib/caselog'
import { formatScore } from '../lib/engine'

const WORD = { ai: 'Made by AI', camera: 'No traces found', unclear: 'Could be AI' }
const fmt = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const SORTS = { new: 'Newest first', old: 'Oldest first', high: 'Highest AI score', low: 'Lowest AI score' }

export default function Log() {
  const [log, setLog] = useState(readLog)
  const [q, setQ] = useState('')
  const [verdict, setVerdict] = useState('all')
  const [kind, setKind] = useState('all')
  const [sort, setSort] = useState('new')
  const [layout, setLayout] = useState(() => localStorage.getItem('deepscan.layout') || 'grid')
  const [picked, setPicked] = useState([])
  const [detail, setDetail] = useState(null)
  const [confirm, setConfirm] = useState(false)
  const navigate = useNavigate()

  useEffect(() => localStorage.setItem('deepscan.layout', layout), [layout])

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase()
    const list = log.filter((c) =>
      (verdict === 'all' || c.verdict === verdict) &&
      (kind === 'all' || c.kind === kind) &&
      (!s || c.name.toLowerCase().includes(s)))
    const by = { new: (a, b) => b.at - a.at, old: (a, b) => a.at - b.at, high: (a, b) => b.p - a.p, low: (a, b) => a.p - b.p }[sort]
    return list.sort(by)
  }, [log, q, verdict, kind, sort])

  const toggle = (id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p.slice(-1), id]))
  const del = (id) => { setLog(removeCase(id)); setPicked((p) => p.filter((x) => x !== id)); setDetail(null) }
  const reopen = (id) => navigate('/', { state: { reopen: id } })
  const counts = useMemo(() => ({ ai: log.filter((c) => c.verdict === 'ai').length, camera: log.filter((c) => c.verdict === 'camera').length, unclear: log.filter((c) => c.verdict === 'unclear').length }), [log])

  if (log.length === 0)
    return (
      <main className="log">
        <header className="log-head">
          <h1>Case log</h1>
          <p className="lede">Nothing examined yet. Each photo or video you examine is filed here, with its print, evidence and score, and kept only in this browser.</p>
          <Link className="btn primary" to="/">Examine a photo</Link>
        </header>
      </main>
    )

  return (
    <main className="log">
      <header className="log-head">
        <h1>Case log</h1>
        <p className="lede">
          {log.length} {log.length === 1 ? 'case' : 'cases'}, kept only in this browser: {counts.ai} made by AI, {counts.camera} no traces found, {counts.unclear} could be AI.
        </p>
      </header>

      <div className="log-tools" role="search">
        <label className="field">
          <span className="sr">Search by file name</span>
          <input type="search" placeholder="Search by file name" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <label className="field">
          <span className="sr">Verdict</span>
          <select value={verdict} onChange={(e) => setVerdict(e.target.value)}>
            <option value="all">All verdicts</option>
            <option value="ai">Made by AI</option>
            <option value="camera">No traces found</option>
            <option value="unclear">Could be AI</option>
          </select>
        </label>
        <label className="field">
          <span className="sr">Type</span>
          <select value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="all">Photos and videos</option>
            <option value="image">Photos</option>
            <option value="video">Videos</option>
          </select>
        </label>
        <label className="field">
          <span className="sr">Sort</span>
          <select value={sort} onChange={(e) => setSort(e.target.value)}>
            {Object.entries(SORTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <div className="seg" role="radiogroup" aria-label="Layout">
          {['grid', 'list'].map((l) => <button key={l} role="radio" aria-checked={layout === l} className={layout === l ? 'on' : ''} onClick={() => setLayout(l)}>{l === 'grid' ? 'Grid' : 'List'}</button>)}
        </div>
        <span className="log-actions">
          <button className="btn" onClick={exportLog}>Export</button>
          {confirm ? (
            <span className="confirm" role="group" aria-label="Confirm clearing the log">
              <button className="btn danger" onClick={() => { clearLog(); setLog([]); setConfirm(false) }}>Clear all {log.length}</button>
              <button className="btn" onClick={() => setConfirm(false)}>Keep them</button>
            </span>
          ) : <button className="btn" onClick={() => setConfirm(true)}>Clear the log</button>}
        </span>
      </div>

      <div className={`compare-bar ${picked.length ? 'on' : ''}`} aria-live="polite">
        {picked.length === 0 && <span className="small quiet">Tick two cases to compare them side by side.</span>}
        {picked.length === 1 && <span className="small">One case picked. Tick another to compare.</span>}
        {picked.length === 2 && (
          <>
            <span className="small">Two cases picked.</span>
            <button className="btn primary" onClick={() => navigate(`/compare?a=${picked[0]}&b=${picked[1]}`)}>Compare them</button>
          </>
        )}
        {picked.length > 0 && <button className="linkish" onClick={() => setPicked([])}>Clear picks</button>}
      </div>

      {shown.length === 0 ? (
        <p className="empty">No cases match. <button className="linkish" onClick={() => { setQ(''); setVerdict('all'); setKind('all') }}>Show all cases</button></p>
      ) : (
        <ol className={`cases is-${layout}`}>
          {shown.map((c) => (
            <li key={c.id} className={`case v-${c.verdict} ${picked.includes(c.id) ? 'picked' : ''}`}>
              <button className="case-open" onClick={() => setDetail(c)} aria-label={`Open case: ${c.name}`}>
                <img src={c.thumb} alt="" />
              </button>
              <div className="case-text">
                <p className="case-name">{c.name}</p>
                <p className="case-verdict"><strong>{WORD[c.verdict]}</strong>, scored {formatScore(c.p)}</p>
                <p className="quiet small">{c.kind === 'video' ? 'Video, ' : ''}{fmt.format(c.at)}{c.seconds ? `, ${c.seconds.toFixed(1)} s` : ''}</p>
              </div>
              <label className="pick">
                <input type="checkbox" checked={picked.includes(c.id)} onChange={() => toggle(c.id)} disabled={!c.print} />
                <span>{c.print ? 'Compare' : 'No print saved'}</span>
              </label>
            </li>
          ))}
        </ol>
      )}

      <CaseDialog c={detail} onClose={() => setDetail(null)} onDelete={del} onReopen={reopen} />
    </main>
  )
}

function CaseDialog({ c, onClose, onDelete, onReopen }) {
  const d = useRef(null)
  useEffect(() => {
    const el = d.current
    if (c && !el.open) el.showModal()
    if (!c && el.open) el.close()
  }, [c])
  return (
    <dialog ref={d} className="sheet case-sheet" onClose={onClose} onClick={(e) => e.target === d.current && onClose()}>
      {c && (
        <div className={`case-detail v-${c.verdict}`}>
          <img src={c.print || c.thumb} alt={`Saved print of ${c.name}`} />
          <div>
            <h2>{c.name}</h2>
            <p className="score"><span className="num">{formatScore(c.p)}</span><span className="unit">AI score, out of 100</span></p>
            <p><strong>{WORD[c.verdict]}</strong>. Examined {fmt.format(c.at)}{c.seconds ? ` in ${c.seconds.toFixed(1)} seconds` : ''}{c.device ? ` on the ${c.device === 'webgpu' ? 'graphics chip' : 'processor'}` : ''}.</p>
            {c.info && <p className="small quiet">{[c.info.type, c.info.size, c.info.dims, c.info.duration].filter(Boolean).join(', ')}</p>}
            {c.light && <p className="small quiet">Storage was full, so this case kept only its thumbnail and score.</p>}
            <div className="actions">
              {c.print && <button className="btn primary" onClick={() => onReopen(c.id)}>Reopen on the table</button>}
              <button className="btn danger" onClick={() => onDelete(c.id)}>Delete this case</button>
              <button className="btn" onClick={onClose}>Close</button>
            </div>
          </div>
        </div>
      )}
    </dialog>
  )
}
