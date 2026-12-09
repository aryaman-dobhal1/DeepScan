/**
 * Detection worker. Everything heavy runs here so the page keeps animating at 60fps.
 *
 * Model: CommunityForensics ViT-S/16 @ 384px (CVPR 2025), trained on 2.7M images from
 * 4,803 generators. One sigmoid logit: > 0 means "made by a generator".
 *
 * Messages in:  { id, type: 'load' | 'score' | 'explain' | 'spectrum', ...payload }
 * Messages out: { id, type: 'progress' | 'partial' | 'done' | 'error', ... }
 */
import { AutoModelForImageClassification, Tensor, env } from '@huggingface/transformers'

const MODEL_ID = 'buildborderless/CommunityForensics-DeepfakeDet-ViT'
const REVISION = 'ac6ee457bea904a373065754107451793b56db00' // pinned: the repo's weights changed once already
export const SIZE = 384
const MEAN = [0.48145466, 0.4578275, 0.40821073]
const STD = [0.26862954, 0.26130258, 0.27577711]

env.allowLocalModels = false

let model = null
let loading = null

const post = (msg) => self.postMessage(msg)

export let device = 'wasm'

async function gpuAvailable() {
  try { return !!(navigator.gpu && (await navigator.gpu.requestAdapter())) } catch { return false }
}

function load(id) {
  if (model) return Promise.resolve()
  if (!loading) {
    const progress_callback = (p) => {
      if (p.status === 'progress' && p.file?.endsWith('.onnx')) post({ id, type: 'progress', loaded: p.loaded, total: p.total })
    }
    // 4-bit weights: 16 MB, and as accurate as 8-bit on our checks. GPU when the browser has WebGPU.
    const open = (dev) => AutoModelForImageClassification.from_pretrained(MODEL_ID, { revision: REVISION, dtype: 'q4', device: dev, progress_callback })
    loading = (async () => {
      if (await gpuAvailable()) {
        try { model = await open('webgpu'); device = 'webgpu'; return } catch (e) { console.warn('WebGPU failed, using CPU', e) }
      }
      model = await open('wasm'); device = 'wasm'
    })().catch((e) => { loading = null; throw e })
  }
  return loading
}

/** RGBA bytes (SIZE×SIZE) → normalised CHW floats written into `out` at `offset`. */
function toCHW(rgba, out, offset) {
  const plane = SIZE * SIZE
  for (let i = 0, p = 0; p < plane; p++, i += 4) {
    out[offset + p] = (rgba[i] / 255 - MEAN[0]) / STD[0]
    out[offset + plane + p] = (rgba[i + 1] / 255 - MEAN[1]) / STD[1]
    out[offset + 2 * plane + p] = (rgba[i + 2] / 255 - MEAN[2]) / STD[2]
  }
}

async function logits(images) {
  const n = images.length
  const per = 3 * SIZE * SIZE
  const data = new Float32Array(n * per)
  images.forEach((img, k) => toCHW(img, data, k * per))
  const { logits } = await model({ pixel_values: new Tensor('float32', data, [n, 3, SIZE, SIZE]) })
  return Array.from(logits.data)
}

/** Separable box blur, three passes ≈ gaussian. Used as the "hidden" version of a region. */
function blur(rgba, radius) {
  const w = SIZE
  const a = new Float32Array(rgba)
  const b = new Float32Array(a.length)
  const pass = (src, dst, horizontal) => {
    for (let line = 0; line < w; line++) {
      for (let c = 0; c < 3; c++) {
        let acc = 0
        const at = (i) => {
          const j = Math.min(w - 1, Math.max(0, i))
          return horizontal ? (line * w + j) * 4 + c : (j * w + line) * 4 + c
        }
        for (let i = -radius; i <= radius; i++) acc += src[at(i)]
        for (let i = 0; i < w; i++) {
          dst[at(i)] = acc / (2 * radius + 1)
          acc += src[at(i + radius + 1)] - src[at(i - radius)]
        }
      }
    }
  }
  for (let k = 0; k < 3; k++) { pass(a, b, true); pass(b, a, false) }
  const out = new Uint8ClampedArray(rgba.length)
  for (let i = 0; i < out.length; i++) out[i] = (i & 3) === 3 ? 255 : a[i]
  return out
}

/**
 * Occlusion sensitivity. The image is split into a GRID×GRID lattice; a window of 2×2 cells
 * slides over it one cell at a time and is replaced with a heavy blur. How far the logit moves
 * when a region is hidden is how much the detector relied on that region.
 */
const GRID = 5
async function explain(id, rgba, base) {
  const soft = blur(rgba, 14)
  const cell = SIZE / GRID
  const positions = []
  for (let r = 0; r < GRID - 1; r++) for (let c = 0; c < GRID - 1; c++) positions.push([r, c])

  const sum = new Float32Array(GRID * GRID)
  const cnt = new Float32Array(GRID * GRID)
  const BATCH = GRID - 1 // one row of windows per inference call
  for (let s = 0; s < positions.length; s += BATCH) {
    const chunk = positions.slice(s, s + BATCH)
    const imgs = chunk.map(([r, c]) => {
      const img = new Uint8ClampedArray(rgba)
      const x0 = Math.round(c * cell), y0 = Math.round(r * cell), x1 = Math.round((c + 2) * cell), y1 = Math.round((r + 2) * cell)
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const i = (y * SIZE + x) * 4
        img[i] = soft[i]; img[i + 1] = soft[i + 1]; img[i + 2] = soft[i + 2]
      }
      return img
    })
    const out = await logits(imgs)
    chunk.forEach(([r, c], k) => {
      const delta = base - out[k] // > 0: hiding it made the image look less generated
      for (const [dr, dc] of [[0, 0], [0, 1], [1, 0], [1, 1]]) {
        sum[(r + dr) * GRID + c + dc] += delta
        cnt[(r + dr) * GRID + c + dc] += 1
      }
    })
    const map = Array.from(sum, (v, i) => (cnt[i] ? v / cnt[i] : 0))
    post({ id, type: 'partial', done: Math.min(s + BATCH, positions.length), total: positions.length, window: chunk[chunk.length - 1], map, grid: GRID })
  }
  return Array.from(sum, (v, i) => (cnt[i] ? v / cnt[i] : 0))
}

/** 2D FFT log-magnitude spectrum of a 256×256 greyscale image, centred. */
function spectrum(gray, n = 256) {
  const re = new Float64Array(n * n), im = new Float64Array(n * n)
  // Hann window so the image border doesn't paint a bright cross through the spectrum
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const wv = 0.25 * (1 - Math.cos((2 * Math.PI * x) / (n - 1))) * (1 - Math.cos((2 * Math.PI * y) / (n - 1)))
    re[y * n + x] = gray[y * n + x] * wv
  }
  const fft1d = (r, i, off, stride) => {
    // iterative radix-2 Cooley–Tukey on a strided line
    for (let a = 1, j = 0; a < n; a++) {
      let bit = n >> 1
      for (; j & bit; bit >>= 1) j ^= bit
      j ^= bit
      if (a < j) {
        const ia = off + a * stride, ij = off + j * stride
        ;[r[ia], r[ij]] = [r[ij], r[ia]]; [i[ia], i[ij]] = [i[ij], i[ia]]
      }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang)
      for (let s = 0; s < n; s += len) {
        let cr = 1, ci = 0
        for (let k = 0; k < len / 2; k++) {
          const u = off + (s + k) * stride, v = off + (s + k + len / 2) * stride
          const tr = r[v] * cr - i[v] * ci, ti = r[v] * ci + i[v] * cr
          r[v] = r[u] - tr; i[v] = i[u] - ti; r[u] += tr; i[u] += ti
          const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr
        }
      }
    }
  }
  for (let y = 0; y < n; y++) fft1d(re, im, y * n, 1)
  for (let x = 0; x < n; x++) fft1d(re, im, x, n)

  const mag = new Float64Array(n * n)
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const sy = (y + n / 2) % n, sx = (x + n / 2) % n // fftshift
    const k = sy * n + sx
    mag[y * n + x] = Math.log1p(Math.hypot(re[k], im[k]))
  }
  const norm = (arr, loQ, hiQ) => {
    const sorted = Float64Array.from(arr).sort()
    const lo = sorted[Math.floor(sorted.length * loQ)], hi = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * hiQ))]
    const out = new Uint8ClampedArray(n * n)
    for (let k = 0; k < out.length; k++) out[k] = Math.max(0, Math.min(255, ((arr[k] - lo) / (hi - lo || 1)) * 255))
    return out
  }
  // Log view shows structure across the whole range; the linear view shows only the strongest peaks
  const lin = mag.map((v) => Math.expm1(v))
  return { log: norm(mag, 0.02, 0.999), lin: norm(lin, 0, 0.9995) }
}

self.onmessage = async ({ data }) => {
  const { id, type } = data
  try {
    if (type === 'load') {
      await load(id)
      post({ id, type: 'done', device })
    } else if (type === 'score') {
      await load(id)
      post({ id, type: 'done', logits: await logits(data.images) })
    } else if (type === 'explain') {
      await load(id)
      post({ id, type: 'done', map: await explain(id, data.image, data.base), grid: GRID })
    } else if (type === 'spectrum') {
      post({ id, type: 'done', ...spectrum(data.gray) })
    }
  } catch (e) {
    post({ id, type: 'error', message: String(e?.message || e) })
  }
}
