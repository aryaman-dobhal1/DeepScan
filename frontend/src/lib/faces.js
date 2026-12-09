/** Finding faces, so faces away from the centre can be scored on their own. Loaded only on request (about 11 MB). */
let detector = null

async function load() {
  if (detector) return detector
  const { FaceDetector, FilesetResolver } = await import('@mediapipe/tasks-vision')
  const files = await FilesetResolver.forVisionTasks('/mediapipe')
  detector = await FaceDetector.createFromOptions(files, {
    baseOptions: { modelAssetPath: '/models/blaze_face_short_range.tflite', delegate: 'CPU' },
    runningMode: 'IMAGE',
    minDetectionConfidence: 0.5,
  })
  return detector
}

/**
 * Faces in a drawable, largest first. The detector works on a copy at most 1280px wide,
 * then each box is widened into a square with room for hair and jaw, which is what the model was trained on.
 */
export async function findFaces(source, w, h) {
  const d = await load()
  const k = Math.min(1, 1280 / Math.max(w, h))
  const c = document.createElement('canvas')
  c.width = Math.round(w * k); c.height = Math.round(h * k)
  c.getContext('2d').drawImage(source, 0, 0, c.width, c.height)
  const { detections } = d.detect(c)
  return detections
    .map((det) => {
      const b = det.boundingBox
      const cx = (b.originX + b.width / 2) / k, cy = (b.originY + b.height / 2) / k
      const s = Math.min(Math.max(b.width, b.height) / k * 1.9, w, h)
      const x = Math.min(Math.max(0, cx - s / 2), w - s), y = Math.min(Math.max(0, cy - s / 2.2), h - s)
      return { x: Math.round(x), y: Math.round(y), s: Math.round(s), confidence: det.categories[0]?.score ?? 0 }
    })
    .filter((f) => f.s >= 48)
    .sort((a, b) => b.s - a.s)
    .slice(0, 8)
}

/** A face crop as its own canvas, ready to be examined like any photo. */
export function cropFace(source, f, max = 768) {
  const size = Math.min(max, f.s)
  const c = document.createElement('canvas')
  c.width = c.height = size
  const ctx = c.getContext('2d')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(source, f.x, f.y, f.s, f.s, 0, 0, size, size)
  return c
}
