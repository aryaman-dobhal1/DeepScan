import { useState } from 'react'
import { Link } from 'react-router-dom'
import { clearLog, readLog } from '../lib/caselog'
import { formatScore } from '../lib/engine'

const WORD = { ai: 'Made by AI', camera: 'Camera photo', unclear: 'Undecided' }
const fmt = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

export default function Log() {
  const [log, setLog] = useState(readLog)
  return (
    <main className="log">
      <header className="log-head">
        <h1>Case log</h1>
        <p className="lede">Everything you have examined, kept only in this browser.</p>
        {log.length > 0 && <button className="btn" onClick={() => { clearLog(); setLog([]) }}>Clear the log</button>}
      </header>
      {log.length === 0 ? (
        <p className="empty">Nothing examined yet. <Link to="/">Lay a photo on the table</Link> to start a case.</p>
      ) : (
        <ol className="cases">
          {log.map((c) => (
            <li key={c.id} className={`case v-${c.verdict}`}>
              <img src={c.thumb} alt="" />
              <div>
                <p className="case-name">{c.name}</p>
                <p className="case-verdict"><strong>{WORD[c.verdict]}</strong>, scored {formatScore(c.p)}</p>
                <p className="quiet small">{c.kind === 'video' ? 'Video, ' : ''}{fmt.format(c.at)}</p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </main>
  )
}
