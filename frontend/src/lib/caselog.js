/** Past examinations, kept only in this browser. */
const KEY = 'deepscan.cases.v1'
const MAX = 24

export function readLog() {
  try { return JSON.parse(localStorage.getItem(KEY)) || [] } catch { return [] }
}

export function addCase(entry) {
  const log = [{ ...entry, id: crypto.randomUUID(), at: Date.now() }, ...readLog()].slice(0, MAX)
  try { localStorage.setItem(KEY, JSON.stringify(log)) } catch { /* storage full: skip */ }
  return log
}

export function clearLog() {
  localStorage.removeItem(KEY)
}

/** Small JPEG of any drawable for the log. */
export function thumb(source, w, h, size = 120) {
  const k = size / Math.max(w, h)
  const c = document.createElement('canvas')
  c.width = Math.round(w * k); c.height = Math.round(h * k)
  c.getContext('2d').drawImage(source, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.7)
}
