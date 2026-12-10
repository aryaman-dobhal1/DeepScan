import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { spectrum } from '../lib/engine'
import { SAMPLES } from '../lib/media'
import { drawSpectrum } from '../components/Spectrum'

export default function How() {
  return (
    <main className="doc">
      <header className="doc-head">
        <h1>How DeepScan reads a photo</h1>
        <p className="lede">
          A plain account of what the detector does, what the pictures on the print mean, and where it goes wrong.
          The examples on this page are illustrations, and each one says so.
        </p>
      </header>

      <section className="doc-sec" aria-labelledby="h-score">
        <h2 id="h-score">The score</h2>
        <p>
          The detector is a vision transformer, a ViT-S, trained by the CommunityForensics project (CVPR 2025) on images from
          4,803 generators and many real cameras. Caption bars and letterboxing are set aside first, so a meme is judged on its
          picture. Then the detector reads up to eight 384-pixel views: the centre, the whole picture, its two ends and four
          close-ups. The mean of the two strongest readings becomes a score from 0 to 100, so a generated area away from the
          centre still counts.
        </p>
        <Bands />
        <p className="small quiet">
          A score is how strongly the image resembles what the detector learned, not a probability that it is fake.
          DeepScan never shows 0 or 100, because the detector is never certain.
        </p>
      </section>

      <section className="doc-sec" aria-labelledby="h-map">
        <h2 id="h-map">The evidence map</h2>
        <p>
          To find out which parts of the picture mattered, DeepScan hides one area at a time with a heavy blur, reads the image
          again and measures how far the score moved. A window two grid squares wide visits sixteen positions over a five-by-five
          grid. Where hiding an area pulls the score away from the verdict, that area was holding the verdict up.
        </p>
        <MapIllustration />
        <p>
          This is called occlusion sensitivity. It shows what the detector relied on in its strongest square view, which is not
          the same as proving that an area was edited or generated. A camera photo can still have areas the detector leans on.
        </p>
      </section>

      <section className="doc-sec" aria-labelledby="h-meta">
        <h2 id="h-meta">What the file says about itself</h2>
        <p>
          Many generators and editors write a note into the file: Content Credentials (C2PA) from OpenAI, Adobe, Google and
          others, the IPTC “trained algorithmic media” source type, the prompt and settings that Stable Diffusion tools save, or
          the name of the editing app. DeepScan reads these in your browser. A file that says it was generated is called
          generated; a file that records editing is never passed as untouched. Most apps strip this information when a picture
          is shared, so its absence means nothing.
        </p>
      </section>

      <section className="doc-sec" aria-labelledby="h-freq">
        <h2 id="h-freq">The frequency fingerprint</h2>
        <p>
          Any image can be described as a sum of waves: broad, slow ones for the overall shapes and tight, fast ones for fine
          detail. The spectrum lays those waves out with the slowest at the centre. Some image generators build pictures by
          repeatedly scaling them up, which can leave a regular pattern that shows as bright dots or lines.
        </p>
        <FrequencyLab />
        <SampleSpectra />
        <p className="small quiet">
          The spectrum is shown for you to look at. It does not feed into the score, and newer generators often leave no visible
          pattern at all.
        </p>
      </section>

      <section className="doc-sec" aria-labelledby="h-tech">
        <h2 id="h-tech">The technology</h2>
        <dl className="spec-list">
          <div><dt>Model</dt><dd>CommunityForensics DeepfakeDet ViT-S, pinned to one exact revision, compressed to 4-bit weights (about 16 MB).</dd></div>
          <div><dt>Runtime</dt><dd>Transformers.js and ONNX Runtime in a Web Worker, so the page stays responsive. WebGPU when the browser has it, WebAssembly with threads when it doesn’t.</dd></div>
          <div><dt>Preparation</dt><dd>Flat white or black bands at the edges removed, then up to eight views, each scaled to 384 × 384 and normalised the way the model was trained. Score: mean of the two strongest views.</dd></div>
          <div><dt>Verdict</dt><dd>Strict on purpose. 30 and above: made by AI. 5 to 30: could be AI. Below 5: no traces found, which is never shown as proof the picture is real. Metadata that declares generation or editing overrides a low score.</dd></div>
          <div><dt>Evidence</dt><dd>Occlusion sensitivity: 16 blurred positions on a 5 × 5 grid, each scored and compared with the original.</dd></div>
          <div><dt>Spectrum</dt><dd>256 × 256 Fourier transform of the analysed square, with a Hann window and a log scale.</dd></div>
          <div><dt>Video</dt><dd>12 frames spread evenly across the video, each scored; the verdict uses the middle score.</dd></div>
          <div><dt>Display</dt><dd>The print, its development and the evidence contours are drawn by a single WebGL shader.</dd></div>
        </dl>
      </section>

      <section className="doc-sec" aria-labelledby="h-limits">
        <h2 id="h-limits">Where it goes wrong</h2>
        <ul className="limits-list">
          <li>Generators the detector never saw in training can pass with no traces found, especially after being reposted as memes. That is why a low score never means “genuine”.</li>
          <li>Heavy compression, filters, beauty modes and screenshots change the fine detail the detector reads.</li>
          <li>Photos of a screen add the screen’s own pixel pattern.</li>
          <li>It does not detect ordinary edits. A face or object pasted from one real photo into another, retouching, or a real photo with a false caption all pass. A small generated patch pasted into a real photo is usually missed too.</li>
          <li>It was trained mostly on faces and scenes; drawings, text and diagrams are outside what it knows.</li>
        </ul>
        <p>
          We tested it on openly licensed images from Wikimedia Commons: 56 from recent generators (Midjourney, ChatGPT, Grok,
          Nano Banana, Bing), 23 viral AI memes, 38 camera photos, and the same pictures turned into captioned memes. It called 38
          of the 56 generated images and 15 of the 23 viral memes generated, and flagged a few more as “could be AI”. It called
          none of the 38 photos generated, though 4 of 76 photo versions were flagged as “could be AI”. Many generated
          pictures still pass with no traces found, which is why that result never means real. That is a small test, not a measure of accuracy. Treat every result as evidence, not
          proof.
        </p>
        <div className="actions"><Link className="btn primary" to="/">Examine a photo</Link></div>
      </section>
    </main>
  )
}

function Bands() {
  return (
    <figure className="bands">
      <div className="bands-bar" aria-hidden="true">
        <span className="b-cam" style={{ width: '5%' }} />
        <span className="b-mid" style={{ width: '25%' }} />
        <span className="b-ai" style={{ width: '70%' }} />
      </div>
      <figcaption className="bands-key">
        <span><strong>0 to 5</strong> no traces found (not proof it’s real)</span>
        <span><strong>5 to 30</strong> could be AI</span>
        <span><strong>30 to 100</strong> made by AI</span>
      </figcaption>
    </figure>
  )
}

/** Hand-made figure: where the blur window travels. Not a real result. */
function MapIllustration() {
  const [pos, setPos] = useState(5)
  const r = Math.floor(pos / 4), c = pos % 4
  return (
    <figure className="illus">
      <p className="illus-tag">Illustration</p>
      <div className="illus-body">
        <div className="illus-print">
          <img src={SAMPLES[2].src} alt="A sample portrait with a blur window over one area" />
          <div className="illus-grid" aria-hidden="true">{Array.from({ length: 25 }, (_, i) => <span key={i} />)}</div>
          <span className="illus-win" style={{ left: `${c * 20}%`, top: `${r * 20}%` }} aria-hidden="true" />
        </div>
        <div>
          <label className="field">
            <span>Window position {pos + 1} of 16</span>
            <input type="range" min="0" max="15" value={pos} onChange={(e) => setPos(+e.target.value)} />
          </label>
          <p className="small">
            The window covers four grid squares. Each square is visited by up to four window positions, and its value is the
            average change across them, which is why the map comes out smooth.
          </p>
        </div>
      </div>
    </figure>
  )
}

/**
 * Add a faint repeating grid to a camera photo and watch the spectrum react.
 * The pattern is made up for the lesson; the spectrum is computed for real.
 */
function FrequencyLab() {
  const [amt, setAmt] = useState(0)
  const [period, setPeriod] = useState(4)
  const img = useRef(null)
  const view = useRef(null)
  const spec = useRef(null)
  const busy = useRef(false)
  const pending = useRef(null)

  useEffect(() => {
    const i = new Image()
    i.src = SAMPLES[1].src
    i.decode().then(() => { img.current = i; render(0, 4) })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const render = async (a, per) => {
    const i = img.current
    if (!i) return
    if (busy.current) { pending.current = [a, per]; return }
    busy.current = true
    const S = 384
    const c = view.current
    c.width = c.height = S
    const ctx = c.getContext('2d')
    const s = Math.min(i.naturalWidth, i.naturalHeight)
    ctx.drawImage(i, (i.naturalWidth - s) / 2, (i.naturalHeight - s) / 2, s, s, 0, 0, S, S)
    if (a > 0) {
      const d = ctx.getImageData(0, 0, S, S)
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        const k = (y * S + x) * 4
        const v = (Math.cos((2 * Math.PI * x) / per) + Math.cos((2 * Math.PI * y) / per)) * a * 9
        d.data[k] += v; d.data[k + 1] += v; d.data[k + 2] += v
      }
      ctx.putImageData(d, 0, 0)
    }
    const out = await spectrum(c, S, S)
    drawSpectrum(spec.current, out.log)
    busy.current = false
    if (pending.current) { const [pa, pp] = pending.current; pending.current = null; render(pa, pp) }
  }

  useEffect(() => { const t = setTimeout(() => render(amt, period), 60); return () => clearTimeout(t) }, [amt, period]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <figure className="illus lab">
      <p className="illus-tag">Illustration: an artificial pattern added to a camera photo</p>
      <div className="lab-body">
        <canvas ref={view} className="lab-img" role="img" aria-label="Camera photo with an optional repeating pattern added" />
        <canvas ref={spec} className="lab-spec" role="img" aria-label="The spectrum of the picture beside it" />
        <div className="lab-controls">
          <label className="field">
            <span>Pattern strength {amt === 0 ? '(off)' : ''}</span>
            <input type="range" min="0" max="1" step="0.05" value={amt} onChange={(e) => setAmt(+e.target.value)} />
          </label>
          <label className="field">
            <span>Repeats every {period} pixels</span>
            <input type="range" min="2" max="16" step="1" value={period} onChange={(e) => setPeriod(+e.target.value)} />
          </label>
          <p className="small">
            Raise the strength. A pattern that is barely visible in the photo shows up as sharp, bright dots in the spectrum.
            Tighter patterns put the dots further from the centre.
          </p>
        </div>
      </div>
    </figure>
  )
}

/** Real spectra of two sample prints, one from a camera and one from a generator. */
function SampleSpectra() {
  const a = useRef(null), b = useRef(null)
  useEffect(() => {
    let off = false
    ;[[SAMPLES[0], a], [SAMPLES[1], b]].forEach(async ([s, ref]) => {
      const i = new Image(); i.src = s.src; await i.decode()
      const out = await spectrum(i, i.naturalWidth, i.naturalHeight)
      if (!off) drawSpectrum(ref.current, out.log)
    })
    return () => { off = true }
  }, [])
  return (
    <figure className="pair">
      <div><img src={SAMPLES[0].src} alt="Sample generated by StyleGAN2" /><canvas ref={a} aria-hidden="true" /><p className="small"><strong>Generated</strong>, StyleGAN2</p></div>
      <div><img src={SAMPLES[1].src} alt="Sample camera photo" /><canvas ref={b} aria-hidden="true" /><p className="small"><strong>Camera</strong> photo</p></div>
      <figcaption className="small quiet">Real spectra of two sample prints. Differences are often subtle, and resizing a picture can hide them.</figcaption>
    </figure>
  )
}
