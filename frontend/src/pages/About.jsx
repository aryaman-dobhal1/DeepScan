import { Link } from 'react-router-dom'
import { SAMPLES } from '../lib/media'

export default function About() {
  return (
    <main className="doc">
      <header className="doc-head">
        <h1>About DeepScan</h1>
        <p className="lede">
          DeepScan is a photo examiner for the question people now ask of every striking face online: was this taken, or
          generated? It gives an answer, shows its working, and is honest about how sure it can be.
        </p>
      </header>

      <section className="doc-sec" aria-labelledby="a-private">
        <h2 id="a-private">Your photos stay on your device</h2>
        <p>
          There is no upload and no server doing the work. The detector downloads once into your browser’s cache, and every
          examination runs on your own processor or graphics chip. The case log lives in this browser’s storage; clearing it,
          or clearing your browser data, removes it for good. DeepScan sets no cookies and has no analytics.
        </p>
      </section>

      <section className="doc-sec" aria-labelledby="a-model">
        <h2 id="a-model">The detector</h2>
        <p>
          DeepScan uses the CommunityForensics ViT-S detector from the paper <em>Community Forensics: Using Thousands of
          Generators to Train Fake Image Detectors</em> (CVPR 2025), in the ONNX conversion published as
          buildborderless/CommunityForensics-DeepfakeDet-ViT on Hugging Face. DeepScan adds the evidence map, the frequency
          fingerprint and the interface around it; it does not retrain or change the model.
        </p>
      </section>

      <section className="doc-sec" aria-labelledby="a-limits">
        <h2 id="a-limits">What it is not</h2>
        <p>
          It is not a forensic tool for courts, newsrooms or moderation decisions, and it has not been independently tested for
          accuracy. Use it to look closer, then look for other evidence: where the picture first appeared, who posted it, and
          whether other photos of the same moment exist.
        </p>
        <p><Link to="/how" className="linkish">Read how it works and where it goes wrong</Link></p>
      </section>

      <section className="doc-sec" aria-labelledby="a-credits">
        <h2 id="a-credits">Sample prints</h2>
        <ul className="credits">
          {SAMPLES.map((s) => (
            <li key={s.id}><img src={s.src} alt="" /><span className="small">{s.credit}</span></li>
          ))}
        </ul>
      </section>

      <section className="doc-sec" aria-labelledby="a-made">
        <h2 id="a-made">Made by</h2>
        <p>
          Built by <a href="https://aryaman-dobhal.vercel.app">Aryaman Dobhal</a>. The source is on{' '}
          <a href="https://github.com/aryaman-dobhal1/DeepScan">GitHub</a>. Set in Schibsted Grotesk and Big Shoulders Display.
        </p>
      </section>
    </main>
  )
}
