import { useEffect, useRef } from 'react'

/** The frequency fingerprint: the image's 2D Fourier spectrum, brightest at low frequencies. */
export default function Spectrum({ data }) {
  const ref = useRef(null)
  useEffect(() => {
    const c = ref.current
    if (!c || !data) return
    const n = Math.sqrt(data.length)
    c.width = c.height = n
    const ctx = c.getContext('2d')
    const img = ctx.createImageData(n, n)
    for (let i = 0; i < data.length; i++) {
      const v = data[i] / 255
      // Silver-gelatin tones: deep graphite shadows to a warm paper highlight
      img.data[i * 4] = 20 + v * 231
      img.data[i * 4 + 1] = 24 + v * 228
      img.data[i * 4 + 2] = 26 + v * 220
      img.data[i * 4 + 3] = 255
    }
    ctx.putImageData(img, 0, 0)
  }, [data])
  return (
    <figure className="spectrum" data-reveal>
      <canvas ref={ref} role="img" aria-label="Frequency spectrum of the analysed square" />
      <figcaption>
        <strong>Frequency fingerprint.</strong> Camera photos fade smoothly from the bright centre outward. Many
        generators leave a grid of bright dots or lines here, from the way they scale images up.
      </figcaption>
    </figure>
  )
}
