/** Checks that sit beside the detector: stress tests, error level analysis, and the shareable report card. */
import { analysedRect, examine, formatScore, verdictOf } from './engine'

const canvas = (w, h) => {
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h))
  return c
}
const draw = (src, w, h, sw, sh) => {
  const c = canvas(w, h)
  const ctx = c.getContext('2d')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(src, 0, 0, sw ?? src.width, sh ?? src.height, 0, 0, c.width, c.height)
  return c
}
const viaJpeg = (c, q) => new Promise((res, rej) => {
  c.toBlob(async (b) => {
    if (!b) return rej(new Error('encode failed'))
    try { res(await createImageBitmap(b)) } catch (e) { rej(e) }
  }, 'image/jpeg', q)
})

/**
 * The same photo, roughed up the way the internet roughs photos up.
 * Every version is scored by the real detector; nothing here is simulated.
 */
export const VARIANTS = [
  { key: 'original', name: 'As examined', note: 'The photo you opened' },
  { key: 'social', name: 'Shared on social media', note: 'At most 1080 px, JPEG quality 72' },
  { key: 'jpeg30', name: 'Heavily compressed', note: 'JPEG quality 30' },
  { key: 'half', name: 'Half size', note: 'Scaled to 50%' },
  { key: 'quarter', name: 'Thumbnail', note: 'Scaled to 25%' },
  { key: 'screenshot', name: 'Screenshot of a screen', note: 'Scaled 75%, brightened, saved as JPEG 85' },
]

async function makeVariant(key, src, w, h) {
  const full = draw(src, w, h, w, h)
  switch (key) {
    case 'original': return { el: full, w, h }
    case 'social': {
      const k = Math.min(1, 1080 / Math.max(w, h))
      const c = draw(full, w * k, h * k)
      const b = await viaJpeg(c, 0.72)
      return { el: b, w: b.width, h: b.height }
    }
    case 'jpeg30': { const b = await viaJpeg(full, 0.3); return { el: b, w: b.width, h: b.height } }
    case 'half': { const c = draw(full, w / 2, h / 2); return { el: c, w: c.width, h: c.height } }
    case 'quarter': { const c = draw(full, w / 4, h / 4); return { el: c, w: c.width, h: c.height } }
    case 'screenshot': {
      const c = draw(full, w * 0.75, h * 0.75)
      const ctx = c.getContext('2d')
      ctx.globalCompositeOperation = 'screen'
      ctx.fillStyle = 'rgba(40, 42, 48, 0.35)'
      ctx.fillRect(0, 0, c.width, c.height)
      const b = await viaJpeg(c, 0.85)
      return { el: b, w: b.width, h: b.height }
    }
    default: throw new Error(key)
  }
}

export async function stressTest(src, w, h, onRow) {
  const rows = []
  for (const v of VARIANTS) {
    const m = await makeVariant(v.key, src, w, h)
    const { p } = await examine(m.el, m.w, m.h)
    const row = { ...v, p, verdict: verdictOf(p), dims: `${m.w} × ${m.h}` }
    rows.push(row)
    onRow?.(rows.slice())
  }
  return rows
}

/**
 * Error level analysis: re-save as JPEG and amplify the difference.
 * Areas edited or pasted after the last save often re-compress differently. A visual aid only; it is not part of the score.
 */
export async function errorLevel(src, w, h, quality = 0.9) {
  const k = Math.min(1, 1600 / Math.max(w, h))
  const a = draw(src, w * k, h * k, w, h)
  const b = await viaJpeg(a, quality)
  const bc = draw(b, a.width, a.height)
  const da = a.getContext('2d').getImageData(0, 0, a.width, a.height)
  const db = bc.getContext('2d').getImageData(0, 0, a.width, a.height).data
  const out = new ImageData(a.width, a.height)
  const diffs = new Float32Array(a.width * a.height)
  for (let i = 0, j = 0; i < da.data.length; i += 4, j++) {
    diffs[j] = (Math.abs(da.data[i] - db[i]) + Math.abs(da.data[i + 1] - db[i + 1]) + Math.abs(da.data[i + 2] - db[i + 2])) / 3
  }
  // A fixed gain, as in classic ELA, so a clean photo looks calm and real differences stand out
  const GAIN = 14 / 255
  for (let j = 0; j < diffs.length; j++) {
    const v = Math.min(1, Math.sqrt(diffs[j] * GAIN))
    // Fixer-green to paper-white ramp on graphite
    out.data[j * 4] = 26 + v * 225
    out.data[j * 4 + 1] = 30 + v * 222
    out.data[j * 4 + 2] = 32 + v * 219
    out.data[j * 4 + 3] = 255
  }
  const c = canvas(a.width, a.height)
  c.getContext('2d').putImageData(out, 0, 0)
  return c
}

/** Blur a copy of the analysed square inside a painted mask, the same way the evidence sweep hides areas. */
export function squareOf(src, w, h, size = 384, rect = null) {
  const r = rect || analysedRect(w, h)
  const c = canvas(size, size)
  const ctx = c.getContext('2d')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(src, r.x, r.y, r.s, r.s, 0, 0, size, size)
  return c
}

const INK = { ai: '#d62839', camera: '#5b6467', unclear: '#b7791f' }
const WORD = { ai: 'MADE BY AI', camera: 'NO TRACES FOUND', unclear: 'COULD BE AI' }
const HEAD = { ai: 'Most likely made by a generator', camera: 'No AI traces found. That does not make it real', unclear: 'This could be AI' }

function wrap(ctx, text, x, y, max, lh) {
  const words = text.split(' ')
  let line = ''
  for (const w of words) {
    const t = line ? `${line} ${w}` : w
    if (ctx.measureText(t).width > max && line) { ctx.fillText(line, x, y); y += lh; line = w } else line = t
  }
  if (line) ctx.fillText(line, x, y)
  return y + lh
}

/** A 1080 × 1350 card: the developed print with its evidence, the score, the reason and the caveat. */
export async function reportCard({ printCanvas, w, h, p, verdict, reason, name }) {
  await document.fonts.ready
  const W = 1080, H = 1350
  const c = canvas(W, H)
  const ctx = c.getContext('2d')
  ctx.fillStyle = '#e8eceb'; ctx.fillRect(0, 0, W, H)
  // The print, with a paper border and shadow
  const maxW = 900, maxH = 660
  const k = Math.min(maxW / w, maxH / h)
  const pw = w * k, ph = h * k, px = (W - pw) / 2, py = 70
  ctx.save()
  ctx.shadowColor = 'rgba(26,30,32,0.35)'; ctx.shadowBlur = 40; ctx.shadowOffsetY = 18
  ctx.fillStyle = '#fbfcfb'; ctx.fillRect(px - 18, py - 18, pw + 36, ph + 36)
  ctx.restore()
  ctx.drawImage(printCanvas, px, py, pw, ph)
  // Stamp
  ctx.save()
  ctx.translate(px + pw - 40, py + ph - 40)
  ctx.rotate(-0.12)
  ctx.font = '800 54px "Big Shoulders Display Variable", "Arial Narrow", sans-serif'
  const sw = ctx.measureText(WORD[verdict]).width + 40
  ctx.strokeStyle = INK[verdict]; ctx.lineWidth = 5; ctx.strokeRect(-sw, -74, sw, 74)
  ctx.lineWidth = 2; ctx.strokeRect(-sw + 8, -66, sw - 16, 58)
  ctx.fillStyle = INK[verdict]; ctx.textAlign = 'center'
  ctx.fillText(WORD[verdict], -sw / 2, -19)
  ctx.restore()
  // Score and words
  let y = py + ph + 170
  ctx.fillStyle = INK[verdict]
  ctx.font = '800 150px "Big Shoulders Display Variable", "Arial Narrow", sans-serif'
  ctx.fillText(formatScore(p), 90, y)
  const sx = 90 + ctx.measureText(formatScore(p)).width + 22
  ctx.fillStyle = '#5b6467'; ctx.font = '500 26px "Schibsted Grotesk Variable", system-ui, sans-serif'
  ctx.fillText('AI score,', sx, y - 34); ctx.fillText('out of 100', sx, y - 2)
  y += 60
  ctx.fillStyle = '#1a1e20'; ctx.font = '700 40px "Schibsted Grotesk Variable", system-ui, sans-serif'
  ctx.fillText(HEAD[verdict] + '.', 90, y)
  y += 48
  ctx.font = '400 26px "Schibsted Grotesk Variable", system-ui, sans-serif'
  if (reason) y = wrap(ctx, reason, 90, y, 900, 36)
  ctx.fillStyle = '#5b6467'; ctx.font = '400 21px "Schibsted Grotesk Variable", system-ui, sans-serif'
  wrap(ctx, `Evidence, not proof. Detectors miss some generators and can be fooled by compression and filters, and this one does not look for ordinary edits. ${name ? `File: ${name}. ` : ''}Checked ${new Date().toLocaleDateString()} with DeepScan, in the browser.`, 90, H - 92, 900, 29)
  return new Promise((res) => c.toBlob(res, 'image/png'))
}
