/**
 * Main-thread side of the detector. Prepares pixels exactly the way the model was trained
 * (shortest edge → 440, centre crop 384) and talks to the worker.
 */
import { contentRect } from './trim'

export const SIZE = 384
const RESIZE = 440

let worker = null
let seq = 0
const pending = new Map()

function getWorker() {
  if (!worker) {
    worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }) => {
      const job = pending.get(data.id)
      if (!job) return
      if (data.type === 'progress' || data.type === 'partial') job.onEvent?.(data)
      else {
        pending.delete(data.id)
        data.type === 'error' ? job.reject(new Error(data.message)) : job.resolve(data)
      }
    }
  }
  return worker
}

function call(type, payload = {}, onEvent, transfer = []) {
  const id = ++seq
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject, onEvent })
    getWorker().postMessage({ id, type, ...payload }, transfer)
  })
}

export const sigmoid = (z) => 1 / (1 + Math.exp(-z))

/** Download (or open from cache) the detector. onProgress gets { loaded, total } in bytes. */
export let device = null
export async function loadDetector(onProgress) {
  const r = await call('load', {}, (e) => e.type === 'progress' && onProgress?.(e))
  device = r.device
  return r
}

/**
 * The square the model actually looks at, in source pixels. Matches the model's
 * preprocessing: resize the shortest edge to 440, then take the centre 384.
 */
export function analysedRect(w, h) {
  const s = Math.min(w, h) * (SIZE / RESIZE)
  return { x: (w - s) / 2, y: (h - s) / 2, s }
}

/** Draw the analysed square of any drawable (img, video, bitmap) into SIZE×SIZE RGBA. */
export function capture(source, w, h, size = SIZE) {
  const r = analysedRect(w, h)
  const c = new OffscreenCanvas(size, size)
  const ctx = c.getContext('2d', { willReadFrequently: true })
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(source, r.x, r.y, r.s, r.s, 0, 0, size, size)
  return ctx.getImageData(0, 0, size, size).data
}

/** Any rectangle of a drawable, stretched to size×size RGBA (the model only takes squares). */
export function captureRect(source, x, y, sw, sh, size = SIZE) {
  const c = new OffscreenCanvas(size, size)
  const ctx = c.getContext('2d', { willReadFrequently: true })
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(source, x, y, sw, sh, 0, 0, size, size)
  return ctx.getImageData(0, 0, size, size).data
}

/** The picture inside any caption bars or letterboxing, in source pixels. */
export function findContent(source, w, h) {
  const k = Math.min(1, 160 / Math.max(w, h))
  const c = new OffscreenCanvas(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)))
  const ctx = c.getContext('2d', { willReadFrequently: true })
  ctx.drawImage(source, 0, 0, c.width, c.height)
  const t = contentRect(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height)
  return { x: t.x * w, y: t.y * h, w: t.w * w, h: t.h * h, trimmed: t.trimmed }
}

/**
 * The views DeepScan reads. One centre square misses whatever sits off-centre, and in a meme it is partly
 * caption bar, so the picture is also read whole and in overlapping squares across its width or height.
 * Squares can carry an evidence map; the whole-picture view is stretched, so it can't.
 */
export function viewsOf(w, h, content = { x: 0, y: 0, w, h }) {
  const { x: cx, y: cy, w: cw, h: ch } = content
  const m = Math.min(cw, ch), cs = m * (SIZE / RESIZE)
  const views = [
    { key: 'centre', name: 'Centre', x: cx + (cw - cs) / 2, y: cy + (ch - cs) / 2, sw: cs, sh: cs },
    { key: 'whole', name: 'Whole picture', x: cx, y: cy, sw: cw, sh: ch },
  ]
  if (Math.abs(cw - ch) > m * 0.08) {
    for (const [k, name] of [[0, cw > ch ? 'Left' : 'Top'], [2, cw > ch ? 'Right' : 'Bottom']])
      views.push({ key: `side${k}`, name, x: cx + ((cw - m) * k) / 2, y: cy + ((ch - m) * k) / 2, sw: m, sh: m })
  }
  // Closer squares in each quarter, for detail that is small in a big picture
  const s = Math.max(Math.min(SIZE, m), m * 0.6)
  if (s < m * 0.95) {
    for (const [a, b, name] of [[0, 0, 'Top left'], [1, 0, 'Top right'], [0, 1, 'Bottom left'], [1, 1, 'Bottom right']])
      views.push({ key: `q${a}${b}`, name: `${name} close-up`, x: cx + (cw - s) * a, y: cy + (ch - s) * b, sw: s, sh: s })
  }
  return views.map((v) => ({ ...v, square: Math.abs(v.sw - v.sh) < 1 }))
}

/**
 * Read every view and combine them. A generated region anywhere in the picture should be enough to raise the
 * score, but one odd tile in a real photo shouldn't be, so the score is the mean of the two strongest views.
 * Evidence is mapped on the strongest square view.
 *
 * (A second detector, a SigLIP AI-vs-human classifier, was tested and dropped: it called about half of the real test
 * photos generated in one form or another, flipping when a caption bar was added.)
 */
export async function examine(source, w, h, { trim = true } = {}) {
  const content = trim ? findContent(source, w, h) : { x: 0, y: 0, w, h, trimmed: false }
  const views = viewsOf(w, h, content)
  const logits = await score(views.map((v) => captureRect(source, v.x, v.y, v.sw, v.sh)))
  views.forEach((v, i) => { v.logit = logits[i]; v.p = sigmoid(logits[i]) })
  const logit = topTwo(logits)
  const focusView = views.filter((v) => v.square).reduce((a, b) => (b.logit > a.logit ? b : a))
  return {
    logit, p: sigmoid(logit), views, content,
    focus: { x: focusView.x, y: focusView.y, s: focusView.sw, key: focusView.key, name: focusView.name },
  }
}

/** Mean of the two strongest views: a generated area anywhere counts, one odd square doesn't decide alone. */
export const topTwo = (logits) => {
  const top = [...logits].sort((a, b) => b - a)
  return top.length > 1 ? (top[0] + top[1]) / 2 : top[0]
}


export async function score(images) {
  const { logits } = await call('score', { images })
  return logits
}

export async function explain(image, base, onPartial) {
  return call('explain', { image, base }, (e) => e.type === 'partial' && onPartial?.(e))
}

export async function spectrum(source, w, h) {
  const rgba = capture(source, w, h, 256)
  const gray = new Float32Array(256 * 256)
  for (let i = 0; i < gray.length; i++) gray[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2]
  const { log, lin } = await call('spectrum', { gray }, null, [gray.buffer])
  return { log, lin }
}

/**
 * Verdict bands, deliberately strict: generated pictures that slip past the detector usually score low, not
 * middling, so a modest score already counts and "camera" only ever means "no traces found", never "real".
 * Set from DeepScan's test set: no real photo in it scored at or above VIT_MAYBE.
 */
export const VIT_AI = 0.3
export const VIT_MAYBE = 0.05
export function verdictOf(p) {
  if (p >= VIT_AI) return 'ai'
  if (p < VIT_MAYBE) return 'camera'
  return 'unclear'
}

/** Scores never claim certainty: clamp to 0.01–99.99 and show more digits near the ends. */
export function formatScore(p) {
  const v = Math.min(99.99, Math.max(0.01, p * 100))
  return v >= 99.5 || v <= 0.5 ? v.toFixed(2) : v.toFixed(1)
}
