import { Suspense, lazy, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { NavLink, Route, Routes, useLocation } from 'react-router-dom'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import Lenis from 'lenis'
import Examine from './pages/Examine'

gsap.registerPlugin(ScrollTrigger)

const Live = lazy(() => import('./pages/Live'))
const Log = lazy(() => import('./pages/Log'))
const Compare = lazy(() => import('./pages/Compare'))
const How = lazy(() => import('./pages/How'))
const About = lazy(() => import('./pages/About'))
const Quiz = lazy(() => import('./pages/Quiz'))
const Atmosphere = lazy(() => import('./components/Atmosphere'))

const LINKS = [
  ['/', 'Examine'],
  ['/live', 'Live camera'],
  ['/log', 'Case log'],
  ['/quiz', 'Quiz'],
  ['/how', 'How it works'],
  ['/about', 'About'],
]
const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

export default function App() {
  const location = useLocation()
  const [menu, setMenu] = useState(false)
  const [ambient, setAmbient] = useState(false)
  const page = useRef(null)

  // Smooth scrolling, driven by GSAP's ticker so ScrollTrigger stays in step. Off for reduced motion and touch.
  useEffect(() => {
    if (reduced() || !window.matchMedia('(pointer: fine)').matches) return
    const lenis = new Lenis({ lerp: 0.12, wheelMultiplier: 1 })
    lenis.on('scroll', ScrollTrigger.update)
    const raf = (t) => lenis.raf(t * 1000)
    gsap.ticker.add(raf)
    gsap.ticker.lagSmoothing(0)
    window.__lenis = lenis
    return () => { gsap.ticker.remove(raf); lenis.destroy(); delete window.__lenis }
  }, [])

  // The particle field waits until the page is idle, so it never competes with first paint
  useEffect(() => {
    const id = (window.requestIdleCallback || setTimeout)(() => setAmbient(true), { timeout: 1500 })
    return () => (window.cancelIdleCallback || clearTimeout)(id)
  }, [])

  // Page change: back to the top, close the menu, move focus to the new page, and a short fade in
  useLayoutEffect(() => {
    setMenu(false)
    window.__lenis ? window.__lenis.scrollTo(0, { immediate: true }) : window.scrollTo(0, 0)
    const el = page.current
    if (!el) return
    el.focus({ preventScroll: true })
    if (!reduced()) gsap.fromTo(el, { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.45, ease: 'power2.out', clearProps: 'all' })
    requestAnimationFrame(() => ScrollTrigger.refresh())
  }, [location.pathname])

  useEffect(() => {
    if (!menu) return
    const esc = (e) => e.key === 'Escape' && setMenu(false)
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [menu])

  return (
    <>
      {ambient && <Suspense fallback={null}><Atmosphere /></Suspense>}
      <a className="skip" href="#content">Skip to content</a>
      <header className={`bar ${menu ? 'menu-open' : ''}`}>
        <NavLink to="/" className="mark" aria-label="DeepScan home">
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="3.5" width="17" height="17" rx="1" /><circle cx="12" cy="12" r="4.2" /><path d="M12 3.5v3M12 17.5v3M3.5 12h3M17.5 12h3" /></svg>
          DeepScan
        </NavLink>
        <button className="menu-btn" aria-expanded={menu} aria-controls="main-nav" onClick={() => setMenu((v) => !v)}>
          <span aria-hidden="true" />
          {menu ? 'Close' : 'Menu'}
        </button>
        <nav id="main-nav" aria-label="Main">
          {LINKS.map(([to, label]) => <NavLink key={to} to={to} end={to === '/'}>{label}</NavLink>)}
        </nav>
      </header>
      <div id="content" ref={page} tabIndex={-1}>
        <Suspense fallback={<main className="doc"><p className="quiet">Opening…</p></main>}>
          <Routes>
            <Route path="/" element={<Examine />} />
            <Route path="/live" element={<Live />} />
            <Route path="/log" element={<Log />} />
            <Route path="/compare" element={<Compare />} />
            <Route path="/how" element={<How />} />
            <Route path="/about" element={<About />} />
            <Route path="/quiz" element={<Quiz />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </div>
      <footer className="foot">
        <p>DeepScan runs a CommunityForensics detector (CVPR 2025) in your browser. Nothing you examine is uploaded.</p>
        <p>
          Built by <a href="https://aryaman-dobhal.vercel.app">Aryaman</a>. <a href="https://github.com/aryaman-dobhal1/DeepScan">Source on GitHub</a>.
        </p>
      </footer>
    </>
  )
}

function NotFound() {
  return (
    <main className="doc">
      <header className="doc-head">
        <h1>Nothing on the table here.</h1>
        <p className="lede">That page doesn’t exist. <NavLink to="/" className="linkish">Go back to the light table</NavLink>.</p>
      </header>
    </main>
  )
}
