/**
 * Find the picture inside a meme or screenshot: strip flat bands along the edges (caption bars, letterboxing,
 * borders) so the detector reads the image, not the white space and lettering around it.
 *
 * Works on a small RGBA copy (any size). A row or column counts as "flat" when most of its pixels sit close to
 * one colour; black text on a white bar still leaves the bar mostly white. Returns the kept rectangle as fractions.
 */
const NEAR = 18 // max per-channel distance from the band colour
const SHARE = 0.8 // share of pixels that must match for a line to be flat

function lineFlat(rgba, w, start, step, count) {
  // Band colour: the most common colour among a coarse 8-level quantisation
  const hist = new Map()
  for (let k = 0, i = start; k < count; k++, i += step) {
    const key = ((rgba[i] >> 5) << 6) | ((rgba[i + 1] >> 5) << 3) | (rgba[i + 2] >> 5)
    hist.set(key, (hist.get(key) || 0) + 1)
  }
  let best = 0, top = -1
  for (const [key, n] of hist) if (n > top) { top = n; best = key }
  if (top / count < SHARE * 0.8) return false
  let sr = 0, sg = 0, sb = 0, n = 0
  for (let k = 0, i = start; k < count; k++, i += step) {
    const key = ((rgba[i] >> 5) << 6) | ((rgba[i + 1] >> 5) << 3) | (rgba[i + 2] >> 5)
    if (key === best) { sr += rgba[i]; sg += rgba[i + 1]; sb += rgba[i + 2]; n++ }
  }
  const r = sr / n, g = sg / n, b = sb / n
  // Caption bars and letterboxing are close to white or black; photo backgrounds (sky, walls) are not
  const lum = 0.299 * r + 0.587 * g + 0.114 * b
  if (lum > 40 && lum < 222) return false
  if (Math.max(r, g, b) - Math.min(r, g, b) > 24) return false
  let near = 0
  for (let k = 0, i = start; k < count; k++, i += step) {
    if (Math.abs(rgba[i] - r) < NEAR && Math.abs(rgba[i + 1] - g) < NEAR && Math.abs(rgba[i + 2] - b) < NEAR) near++
  }
  return near / count >= SHARE
}

/**
 * @returns {{ x: number, y: number, w: number, h: number, trimmed: boolean }} fractions of the original
 */
export function contentRect(rgba, w, h) {
  const row = (y) => lineFlat(rgba, w, y * w * 4, 4, w)
  const col = (x) => lineFlat(rgba, w, x * 4, w * 4, h)
  // A band must be flat for most of its lines; allow a few busy lines (the lettering) inside it.
  const scan = (n, flat) => {
    let edge = 0, run = 0, busy = 0
    for (let i = 0; i < n * 0.45; i++) {
      if (flat(i)) { run++; busy = 0; edge = i + 1 } else if (++busy > Math.max(3, n * 0.12) || run < 2) break
    }
    return run >= Math.max(2, n * 0.03) ? edge : 0
  }
  // Lettering can make a bar's lines busy for long stretches, so also accept a band whose rows are mostly flat
  const band = (n, flat) => {
    const a = scan(n, flat)
    if (a) return a
    let flats = 0, last = 0
    for (let i = 0; i < n * 0.4; i++) if (flat(i)) { flats++; last = i + 1 }
    return flats > last * 0.5 && last > n * 0.06 ? last : 0
  }
  const top = band(h, row), bottom = band(h, (i) => row(h - 1 - i))
  const left = band(w, col), right = band(w, (i) => col(w - 1 - i))
  const x = left, y = top, cw = w - left - right, ch = h - top - bottom
  // Ignore results that would throw most of the image away: a flat photo (sky, studio wall) is not a border
  if (cw < w * 0.35 || ch < h * 0.35 || (top + bottom + left + right) < Math.min(w, h) * 0.02) return { x: 0, y: 0, w: 1, h: 1, trimmed: false }
  return { x: x / w, y: y / h, w: cw / w, h: ch / h, trimmed: true }
}
