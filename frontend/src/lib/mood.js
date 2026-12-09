/** The room's lighting, shared between the page and the ambient particle field. */
const listeners = new Set()
let current = 'table'

export function setMood(mood) {
  current = mood
  listeners.forEach((fn) => fn(mood))
}
export function onMood(fn) {
  listeners.add(fn)
  fn(current)
  return () => listeners.delete(fn)
}
