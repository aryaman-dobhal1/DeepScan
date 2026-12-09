/** Past examinations, kept only in this browser (localStorage). */
const KEY = 'deepscan.cases.v1'
const MAX = 24

export function readLog() {
  try { return JSON.parse(localStorage.getItem(KEY)) || [] } catch { return [] }
}

function write(log) {
  // Full cases carry a 512px print and two spectra; if storage fills, shed the oldest heavy fields first
  let list = log
  for (let tries = 0; tries < 30; tries++) {
    try { localStorage.setItem(KEY, JSON.stringify(list)); return list } catch {
      const i = list.findLastIndex((c) => c.print || c.spectrum)
      if (i < 0) list = list.slice(0, -1)
      else list = list.map((c, j) => (j === i ? { ...c, print: undefined, spectrum: undefined, light: true } : c))
      if (!list.length) return list
    }
  }
  return list
}

export function addCase(entry) {
  return write([{ ...entry, id: crypto.randomUUID(), at: Date.now() }, ...readLog()].slice(0, MAX))
}

export function removeCase(id) {
  return write(readLog().filter((c) => c.id !== id))
}

export function getCase(id) {
  return readLog().find((c) => c.id === id)
}

export function clearLog() {
  localStorage.removeItem(KEY)
}

/** Encode the spectrum compactly: 8-bit bins as base64. */
export const packBytes = (arr) => {
  let s = ''
  for (let i = 0; i < arr.length; i += 0x8000) s += String.fromCharCode.apply(null, arr.subarray(i, i + 0x8000))
  return btoa(s)
}
export const unpackBytes = (b64) => {
  if (!b64) return null
  const s = atob(b64)
  const out = new Uint8ClampedArray(s.length)
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i)
  return out
}

/** Small JPEG of any drawable. */
export function thumb(source, w, h, size = 120, q = 0.7) {
  const k = Math.min(1, size / Math.max(w, h))
  const c = document.createElement('canvas')
  c.width = Math.round(w * k); c.height = Math.round(h * k)
  c.getContext('2d').drawImage(source, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', q)
}

export function exportLog() {
  const blob = new Blob([JSON.stringify({ app: 'DeepScan', exported: new Date().toISOString(), cases: readLog() }, null, 1)], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `deepscan-cases-${new Date().toISOString().slice(0, 10)}.json`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
