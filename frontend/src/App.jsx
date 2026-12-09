import { NavLink, Route, Routes } from 'react-router-dom'
import Examine from './pages/Examine'
import Live from './pages/Live'
import Log from './pages/Log'

export default function App() {
  return (
    <>
      <a className="skip" href="#content">Skip to content</a>
      <header className="bar">
        <NavLink to="/" className="mark" aria-label="DeepScan home">
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="3.5" width="17" height="17" rx="1" /><circle cx="12" cy="12" r="4.2" /><path d="M12 3.5v3M12 17.5v3M3.5 12h3M17.5 12h3" /></svg>
          DeepScan
        </NavLink>
        <nav aria-label="Main">
          <NavLink to="/" end>Examine</NavLink>
          <NavLink to="/live">Live camera</NavLink>
          <NavLink to="/log">Case log</NavLink>
        </nav>
      </header>
      <div id="content">
        <Routes>
          <Route path="/" element={<Examine />} />
          <Route path="/live" element={<Live />} />
          <Route path="/log" element={<Log />} />
          <Route path="*" element={<Examine />} />
        </Routes>
      </div>
      <footer className="foot">
        <p>
          DeepScan runs a CommunityForensics detector (CVPR 2025) in your browser. Nothing you examine is uploaded.
        </p>
        <p>
          Built by <a href="https://aryaman-dobhal.vercel.app">Aryaman</a>. <a href="https://github.com/aryaman-dobhal1/DeepScan">Source on GitHub</a>.
        </p>
      </footer>
    </>
  )
}
