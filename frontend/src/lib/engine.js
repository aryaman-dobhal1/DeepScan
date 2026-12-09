/**
 * Main-thread side of the detector. Prepares pixels exactly the way the model was trained
 * (shortest edge → 440, centre crop 384) and talks to the worker.
 */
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

/** Verdict bands. The model is confident on most images, so the middle band is narrow but real. */
export function verdictOf(p) {
  if (p >= 0.85) return 'ai'
  if (p <= 0.15) return 'camera'
  return 'unclear'
}

/** Scores never claim certainty: clamp to 0.01–99.99 and show more digits near the ends. */
export function formatScore(p) {
  const v = Math.min(99.99, Math.max(0.01, p * 100))
  return v >= 99.5 || v <= 0.5 ? v.toFixed(2) : v.toFixed(1)
}
