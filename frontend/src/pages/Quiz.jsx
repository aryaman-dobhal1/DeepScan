import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import gsap from 'gsap'
import { capture, formatScore, loadDetector, score, sigmoid, verdictOf } from '../lib/engine'
import { SAMPLES, openImage } from '../lib/media'

const INK = { ai: '#d62839', camera: '#1e6b57', unclear: '#b7791f' }
const LABEL = { ai: 'Generated', camera: 'Camera' }
const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
const shuffle = (a) => a.map((x) => [Math.random(), x]).sort((p, q) => p[0] - q[0]).map((x) => x[1])

/** Camera or generator? The visitor guesses, then sees the truth and what the detector said. */
export default function Quiz() {
  const [deck, setDeck] = useState(() => shuffle(SAMPLES))
  const [i, setI] = useState(0)
  const [guess, setGuess] = useState(null)
  const [answers, setAnswers] = useState([])
  const [scores, setScores] = useState({})
  const [status, setStatus] = useState('Loading the detector in the background')
  const card = useRef(null)

  // The detector reads every print while you look; nothing waits on it unless you are faster
  useEffect(() => {
    let off = false
    ;(async () => {
      try {
        await loadDetector()
        for (const s of SAMPLES) {
          if (off) return
          const m = await openImage(s.src, s.id)
          const [z] = await score([capture(m.el, m.w, m.h)])
          setScores((x) => ({ ...x, [s.id]: sigmoid(z) }))
        }
        setStatus(null)
      } catch {
        if (!off) setStatus('The detector couldn’t load, so only the true answers will be shown.')
      }
    })()
    return () => { off = true }
  }, [])

  useLayoutEffect(() => {
    if (reduced() || !card.current) return
    gsap.fromTo(card.current, { x: 60, rotate: 4, opacity: 0 }, { x: 0, rotate: -1.5, opacity: 1, duration: 0.5, ease: 'power3.out' })
  }, [i, deck])

  const done = i >= deck.length
  const s = deck[i]
  const p = s && scores[s.id]
  const answer = (g) => {
    if (guess) return
    setGuess(g)
    setAnswers((a) => [...a, { id: s.id, guess: g, truth: s.truth }])
    if (!reduced()) gsap.fromTo('.quiz-truth', { scale: 2, opacity: 0, rotate: -14 }, { scale: 1, opacity: 1, rotate: -6, duration: 0.3, ease: 'power4.in', delay: 0.05 })
  }
  const next = () => { setGuess(null); setI((v) => v + 1) }
  const again = () => { setDeck(shuffle(SAMPLES)); setI(0); setGuess(null); setAnswers([]) }

  const you = answers.filter((a) => a.guess === a.truth).length
  const det = answers.filter((a) => scores[a.id] != null && verdictOf(scores[a.id]) === a.truth).length

  useEffect(() => {
    const key = (e) => {
      if (done || e.target.closest?.('input, textarea, select')) return
      if (!guess && (e.key === 'c' || e.key === 'C')) answer('camera')
      if (!guess && (e.key === 'g' || e.key === 'G')) answer('ai')
      if (guess && (e.key === 'Enter' || e.key === 'ArrowRight')) next()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })

  return (
    <main className="quiz">
      <header className="quiz-head">
        <h1>Camera or generator?</h1>
        <p className="lede quiet">Look closely at each print and make your call. Then see the truth, and what the detector thought.</p>
        <p className="quiz-tally" aria-live="polite">
          {answers.length > 0 && <>You {you} of {answers.length}{scores && <>, detector {det} of {answers.length}</>}. </>}
          {status && <span className="small quiet">{status}.</span>}
        </p>
      </header>

      {!done ? (
        <section className="quiz-stage" aria-label={`Print ${i + 1} of ${deck.length}`}>
          <figure className="quiz-print" ref={card}>
            <img src={s.src} alt={`Print ${i + 1} of ${deck.length}. Was it taken with a camera or made by a generator?`} />
            {guess && <span className="quiz-truth stamp" style={{ '--ink': INK[s.truth] }}><span>{LABEL[s.truth]}</span></span>}
          </figure>
          <div className="quiz-side">
            <p className="quiz-count">{i + 1} <span>of {deck.length}</span></p>
            {!guess ? (
              <>
                <p>What made this picture?</p>
                <div className="quiz-choices">
                  <button className="btn big" onClick={() => answer('camera')}>A camera <kbd>C</kbd></button>
                  <button className="btn big" onClick={() => answer('ai')}>A generator <kbd>G</kbd></button>
                </div>
                <p className="small quiet">Look at hair edges, earrings, teeth, backgrounds and skin texture. Generators often slip on the details around a face.</p>
              </>
            ) : (
              <div className="quiz-reveal">
                <p className="quiz-you">{guess === s.truth ? 'You got it.' : 'Not this time.'} It was {s.truth === 'ai' ? 'made by a generator' : 'taken with a camera'}.</p>
                <p>
                  The detector scored it{' '}
                  {p != null ? <strong style={{ color: INK[verdictOf(p)] }}>{formatScore(p)}</strong> : <em>still reading…</em>}
                  {p != null && (verdictOf(p) === s.truth ? ', which is right.' : verdictOf(p) === 'unclear' ? ', could be AI.' : ', which is wrong.')}
                </p>
                <p className="small quiet">{s.credit}</p>
                <div className="actions">
                  <button className="btn primary" onClick={next}>{i + 1 < deck.length ? 'Next print' : 'See how you did'}</button>
                </div>
              </div>
            )}
          </div>
        </section>
      ) : (
        <section className="quiz-end">
          <p className="quiz-final"><span>{you}</span> of {deck.length}</p>
          <p className="lede">
            {you === deck.length ? 'A perfect eye. ' : you >= deck.length / 2 ? 'A good eye. ' : 'These are hard, and that is the point. '}
            The detector got {det} of {deck.length}.
            {' '}These samples come from older generators, which are easier for the detector than many current ones.
          </p>
          <div className="actions">
            <button className="btn primary" onClick={again}>Play again</button>
            <Link className="btn" to="/">Examine your own photo</Link>
          </div>
        </section>
      )}
    </main>
  )
}
