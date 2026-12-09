/** Turns an occlusion map into what a person can read. */

const ROWS = ['top', 'middle', 'bottom']
const COLS = ['left', 'centre', 'right']

/** Support for the verdict per cell, 0..1. `delta` > 0 means hiding the cell lowered the AI score. */
export function supportMap(map, verdict) {
  const s = map.map((d) => (verdict === 'ai' ? Math.max(0, d) : verdict === 'camera' ? Math.max(0, -d) : Math.abs(d)))
  const max = Math.max(...s, 1e-6)
  return s.map((v) => v / max)
}

export function regionName(index, grid) {
  const r = Math.floor(index / grid), c = index % grid
  const third = (v) => Math.min(2, Math.floor((v / grid) * 3))
  const row = ROWS[third(r)], col = COLS[third(c)]
  if (row === 'middle' && col === 'centre') return 'centre'
  if (col === 'centre') return `${row} centre`
  if (row === 'middle') return `middle ${col}`
  return `${row} ${col}`
}

/** Centroid of the strongest blob, in 0..1 of the analysed square, for the grease-pencil ring. */
export function hotspot(support, grid) {
  let best = 0
  support.forEach((v, i) => { if (v > support[best]) best = i })
  let sx = 0, sy = 0, sw = 0
  support.forEach((v, i) => {
    if (v < 0.55) return
    const r = Math.floor(i / grid), c = i % grid
    if (Math.abs(r - Math.floor(best / grid)) > 1 || Math.abs(c - (best % grid)) > 1) return
    sx += (c + 0.5) * v; sy += (r + 0.5) * v; sw += v
  })
  return { index: best, x: sx / sw / grid, y: sy / sw / grid }
}

/** How concentrated the evidence is: share of total support held by the top quarter of cells. */
export function focus(support) {
  const sorted = [...support].sort((a, b) => b - a)
  const total = sorted.reduce((a, b) => a + b, 0) || 1
  return sorted.slice(0, Math.ceil(sorted.length / 4)).reduce((a, b) => a + b, 0) / total
}

export function sentence(verdict, region, concentrated) {
  const spread = concentrated
    ? 'The evidence is concentrated there.'
    : 'The evidence is spread across the image rather than sitting in one spot.'
  if (verdict === 'ai')
    return `Blurring the ${region} lowered the score the most, so that is where the detector found the strongest signs of a generator. ${spread}`
  if (verdict === 'camera')
    return `Blurring the ${region} raised the score the most, so that area did the most to convince the detector it came from a camera. ${spread}`
  return `The detector is split on this one. The ${region} moved its answer the most, but not far enough either way to call it.`
}
