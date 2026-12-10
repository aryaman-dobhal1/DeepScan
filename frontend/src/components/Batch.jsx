import { useEffect, useMemo, useState } from 'react'
import { examine, formatScore, loadDetector } from '../lib/engine'
import { decide, readProvenance } from '../lib/provenance'
import { fileKind, openImage } from '../lib/media'

const INK = { ai: '#d62839', camera: '#5b6467', unclear: '#b7791f' }
const WORD = { ai: 'Made by AI', camera: 'No traces found', unclear: 'Could be AI' }
const MAX = 40

/** Many photos at once: a quick read of each, laid out as a contact sheet, highest score first. */
export default function Batch({ files, onOpen, onBack }) {
  const list = useMemo(() => [...files].slice(0, MAX), [files])
  const [rows, setRows] = useState([])
  const [status, setStatus] = useState('Loading the detector')
  const [sort, setSort] = useState('score')

  useEffect(() => {
    let off = false
    ;(async () => {
      try {
        await loadDetector(({ loaded, total }) => !off && setStatus(`Loading the detector: ${(loaded / 1e6).toFixed(1)} of ${(total / 1e6).toFixed(0)} MB`))
      } catch {
        if (!off) setStatus('The detector couldn’t be downloaded. Check your connection, then try again.')
        return
      }
      for (let i = 0; i < list.length; i++) {
        if (off) return
        const file = list[i]
        setStatus(`Reading ${i + 1} of ${list.length}`)
        if (fileKind(file) !== 'image') {
          setRows((r) => [...r, { file, skipped: fileKind(file) === 'video' ? 'Videos are examined one at a time. Open it on its own.' : 'Not a photo or video, so it was skipped.' }])
          continue
        }
        try {
          const url = URL.createObjectURL(file)
          const m = await openImage(url, file.name)
          const [{ p }, prov] = await Promise.all([examine(m.el, m.w, m.h), readProvenance(file)])
          setRows((r) => [...r, { file, url, p, verdict: decide(p, prov).verdict, w: m.w, h: m.h }])
        } catch {
          setRows((r) => [...r, { file, skipped: 'This file couldn’t be opened.' }])
        }
      }
      if (!off) setStatus(null)
    })()
    return () => { off = true; rows.forEach((r) => r.url && URL.revokeObjectURL(r.url)) }
  }, [list]) // eslint-disable-line react-hooks/exhaustive-deps

  const shown = useMemo(() => {
    const ok = rows.filter((r) => !r.skipped), bad = rows.filter((r) => r.skipped)
    if (sort === 'score') ok.sort((a, b) => b.p - a.p)
    return [...ok, ...bad]
  }, [rows, sort])
  const n = { ai: rows.filter((r) => r.verdict === 'ai').length, camera: rows.filter((r) => r.verdict === 'camera').length, unclear: rows.filter((r) => r.verdict === 'unclear').length }

  return (
    <main className="batch">
      <header className="log-head">
        <h1>{list.length} {list.every((f) => fileKind(f) === 'image') ? 'photos' : 'files'} on the table</h1>
        <p className="lede">
          A quick read of each photo: one score, no evidence map. Open any of them for the full examination.
          {files.length > MAX && ` Only the first ${MAX} are read.`}
        </p>
        <p className="batch-tally" aria-live="polite">
          {status ? <span className="quiet">{status}…</span> : <><strong style={{ color: INK.ai }}>{n.ai}</strong> made by AI, <strong style={{ color: INK.camera }}>{n.camera}</strong> no traces found, <strong style={{ color: INK.unclear }}>{n.unclear}</strong> could be AI</>}
        </p>
        <div className="actions">
          <div className="seg" role="radiogroup" aria-label="Order">
            {[['score', 'Highest score first'], ['order', 'As dropped']].map(([k, l]) => <button key={k} role="radio" aria-checked={sort === k} className={sort === k ? 'on' : ''} onClick={() => setSort(k)}>{l}</button>)}
          </div>
          <button className="btn" onClick={onBack}>Back to the table</button>
        </div>
      </header>
      <ol className="batch-grid">
        {shown.map((r) => (
          <li key={r.file.name + r.file.size + r.file.lastModified} className={r.skipped ? 'skipped' : `v-${r.verdict}`}>
            {r.skipped ? (
              <div className="batch-skip"><p className="case-name">{r.file.name}</p><p className="small quiet">{r.skipped}</p>{fileKind(r.file) === 'video' && <button className="linkish" onClick={() => onOpen(r.file)}>Examine the video</button>}</div>
            ) : (
              <button onClick={() => onOpen(r.file)} aria-label={`${r.file.name}: ${WORD[r.verdict]}, ${formatScore(r.p)}. Open the full examination.`}>
                <img src={r.url} alt="" />
                <span className="batch-score" style={{ color: INK[r.verdict] }}>{formatScore(r.p)}</span>
                <span className="batch-word" style={{ borderColor: INK[r.verdict], color: INK[r.verdict] }}>{WORD[r.verdict]}</span>
                <span className="batch-name small">{r.file.name}</span>
              </button>
            )}
          </li>
        ))}
        {status && rows.length < list.length && Array.from({ length: list.length - rows.length }, (_, i) => <li key={`p${i}`} className="pending" aria-hidden="true"><span /></li>)}
      </ol>
    </main>
  )
}
