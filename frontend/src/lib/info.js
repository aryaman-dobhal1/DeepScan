/** Plain facts about a file: what it is, how big, and any camera metadata it carries. */

export const bytes = (n) =>
  n == null ? null : n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1048576).toFixed(1)} MB`

const gcd = (a, b) => (b ? gcd(b, a % b) : a)
export function aspect(w, h) {
  const g = gcd(w, h)
  const r = `${w / g}:${h / g}`
  return w / g > 40 ? `${(w / h).toFixed(2)}:1` : r
}

const TYPE = { 'image/jpeg': 'JPEG', 'image/png': 'PNG', 'image/webp': 'WebP', 'image/gif': 'GIF', 'image/avif': 'AVIF', 'video/mp4': 'MP4 video', 'video/webm': 'WebM video', 'video/quicktime': 'QuickTime video' }

export async function describe(file, w, h, extra = {}) {
  const info = {
    name: file?.name || extra.name,
    type: file ? TYPE[file.type] || file.type || 'Unknown' : extra.type || 'Image',
    size: file ? bytes(file.size) : null,
    dims: `${w} × ${h} px`,
    aspect: aspect(w, h),
    megapixels: ((w * h) / 1e6).toFixed(1),
    ...(extra.duration ? { duration: extra.duration } : {}),
    exif: null,
  }
  if (file && /^image\/(jpeg|png|webp|heic|avif|tiff)/.test(file.type)) {
    try {
      const exifr = (await import('exifr/dist/lite.esm.mjs')).default
      const t = await exifr.parse(file, {
        pick: ['Make', 'Model', 'LensModel', 'Software', 'DateTimeOriginal', 'CreateDate', 'ExposureTime', 'FNumber', 'ISO', 'FocalLength', 'Artist', 'ImageDescription'],
        xmp: true,
      })
      if (t && Object.keys(t).length) info.exif = tidy(t)
    } catch { /* unreadable metadata is the same as none */ }
  }
  return info
}

function tidy(t) {
  const out = []
  const camera = [t.Make, t.Model].filter(Boolean).join(' ').replace(/^(\w+) \1/i, '$1')
  if (camera) out.push(['Camera', camera])
  if (t.LensModel) out.push(['Lens', t.LensModel])
  const when = t.DateTimeOriginal || t.CreateDate
  if (when) out.push(['Taken', when instanceof Date ? when.toLocaleString() : String(when)])
  const exp = [
    t.ExposureTime && (t.ExposureTime < 1 ? `1/${Math.round(1 / t.ExposureTime)} s` : `${t.ExposureTime} s`),
    t.FNumber && `f/${t.FNumber}`,
    t.ISO && `ISO ${t.ISO}`,
    t.FocalLength && `${t.FocalLength} mm`,
  ].filter(Boolean).join(', ')
  if (exp) out.push(['Exposure', exp])
  if (t.Software) out.push(['Software', String(t.Software)])
  if (t.Artist) out.push(['Artist', String(t.Artist)])
  if (t.ImageDescription) out.push(['Description', String(t.ImageDescription).slice(0, 160)])
  return out.length ? out : null
}
