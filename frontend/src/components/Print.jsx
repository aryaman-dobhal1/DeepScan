import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'
import { Camera, Color, DataTexture, LinearFilter, LinearSRGBColorSpace, Mesh, NoColorSpace, PlaneGeometry, RGBAFormat, Scene, ShaderMaterial, Texture, Vector4, WebGLRenderer } from 'three'

/**
 * The photograph on the table. One full-frame quad and one shader:
 *  - uSafe: 1 under the darkroom safelight (red monochrome), 0 under normal light
 *  - uDev:  0 blank paper → 1 fully developed, with silver-grain noise that settles
 *  - uHeat: occlusion map (GRID×GRID), sampled with a cubic B-spline so it reads as a smooth
 *           field, drawn as a tint plus grease-pencil contour lines
 *  - uWipe: heat shows left of this x, the untouched photo right of it
 */
const vert = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`

const frag = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D uImg;
uniform sampler2D uHeat;
uniform float uGrid;
uniform vec4 uRect;      // analysed square: x, y, w, h in uv (y up)
uniform float uSafe, uDev, uHeatAmt, uWipe, uTime, uFill;
uniform vec3 uInk;

float hash(vec2 p) { p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }

vec4 cubicW(float v) {
  vec4 n = vec4(1.0, 2.0, 3.0, 4.0) - v;
  vec4 s = n * n * n;
  float x = s.x, y = s.y - 4.0 * s.x, z = s.z - 4.0 * s.y + 6.0 * s.x, w = 6.0 - x - y - z;
  return vec4(x, y, z, w) / 6.0;
}

// Bicubic B-spline from 4 bilinear taps
float heatAt(vec2 q) {
  vec2 tc = q * uGrid - 0.5;
  vec2 f = fract(tc); tc -= f;
  vec4 xc = cubicW(f.x), yc = cubicW(f.y);
  vec4 c = tc.xxyy + vec2(-0.5, 1.5).xyxy;
  vec4 s = vec4(xc.xz + xc.yw, yc.xz + yc.yw);
  vec4 o = (c + vec4(xc.yw, yc.yw) / s) / uGrid;
  float s0 = texture2D(uHeat, o.xz).r, s1 = texture2D(uHeat, o.yz).r;
  float s2 = texture2D(uHeat, o.xw).r, s3 = texture2D(uHeat, o.yw).r;
  float sx = s.x / (s.x + s.y), sy = s.z / (s.z + s.w);
  return mix(mix(s3, s2, sx), mix(s1, s0, sx), sy);
}

void main() {
  vec3 col = texture2D(uImg, vUv).rgb;
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  float grain = hash(floor(vUv * 900.0) + floor(uTime * 24.0)) - 0.5;

  // Development: paper white → image, shadows arrive first like real silver density
  float d = clamp(uDev, 0.0, 1.0);
  float density = smoothstep(0.0, 1.0, d * (1.6 - lum));
  vec3 developed = mix(vec3(0.985), col, clamp(density + d * 0.35, 0.0, 1.0));
  developed += grain * 0.07 * (1.0 - d);

  // Under the safelight everything is red monochrome
  float safeL = mix(0.62, lum * 0.8, density) + grain * 0.05;
  vec3 safe = vec3(0.74, 0.12, 0.05) * safeL;
  vec3 base = mix(developed, safe, uSafe);

  vec2 q = (vUv - uRect.xy) / uRect.zw;
  float inside = step(0.0, q.x) * step(q.x, 1.0) * step(0.0, q.y) * step(q.y, 1.0);
  float shown = uHeatAmt * step(vUv.x, uWipe);

  float h = inside * heatAt(q);
  // Outside the analysed square the detector never looks: knock it back while heat is on
  base = mix(base, base * 0.55 + 0.4, (1.0 - inside) * shown * 0.6);

  // A light wash on the strongest areas only; the contour lines carry the rest
  float t = smoothstep(0.5, 1.0, h);
  vec3 tint = mix(base, mix(base, uInk, 0.6), t * 0.55);
  // Contour lines at five levels, like an examiner's grease-pencil topography
  float lv = h * 5.0;
  float fw = fwidth(lv);
  float dist = abs(fract(lv - 0.5) - 0.5);
  float line = 1.0 - smoothstep(fw * 0.6, fw * 1.6, dist);
  line *= smoothstep(0.15, 0.3, h) * (0.45 + 0.55 * h);
  vec3 contours = mix(tint, uInk * 0.9, line);
  // Filled view: a continuous field, strongest areas most saturated
  vec3 field = mix(base * (1.0 - 0.25 * h), uInk, smoothstep(0.05, 1.0, h) * 0.62);
  vec3 heated = mix(contours, field, uFill);

  vec3 col2 = mix(base, heated, shown * inside);
  // A soft lens vignette while the print sits under the safelight
  float vig = dot(vUv - 0.5, vUv - 0.5);
  col2 *= 1.0 - uSafe * vig * 0.9;
  gl_FragColor = vec4(col2, 1.0);
}
`

const Print = forwardRef(function Print({ source, width, height, rect, maxHeight = '70vh', className = '', view, children, ...rest }, ref) {
  const wrap = useRef(null)
  const canvasRef = useRef(null)
  const gl = useRef(null)

  useImperativeHandle(ref, () => ({
    get uniforms() { return gl.current?.mat.uniforms },
    setHeat(values, grid) {
      const g = gl.current
      if (!g) return
      const data = new Uint8Array(grid * grid * 4)
      // Row 0 of the map is the top of the image; texture rows go bottom-up
      values.forEach((v, i) => {
        const r = Math.floor(i / grid), c = i % grid
        const k = ((grid - 1 - r) * grid + c) * 4
        data[k] = Math.round(Math.max(0, Math.min(1, v)) * 255)
        data[k + 3] = 255
      })
      g.heat.dispose()
      g.heat = new DataTexture(data, grid, grid, RGBAFormat)
      g.heat.magFilter = g.heat.minFilter = LinearFilter
      g.heat.needsUpdate = true
      g.mat.uniforms.uHeat.value = g.heat
      g.mat.uniforms.uGrid.value = grid
    },
    get element() { return wrap.current },
    /** Render at a higher resolution while zoomed in, so the photo stays sharp. */
    setDetail(zoom) {
      const g = gl.current
      if (!g || !wrap.current) return
      const box = wrap.current.getBoundingClientRect()
      const cap = 4096 / Math.max(box.width, box.height, 1)
      g.renderer.setPixelRatio(Math.min(Math.min(window.devicePixelRatio, 2) * zoom, cap))
      g.renderer.setSize(box.width, box.height, false)
      g.dirty = true
    },
  }))

  useEffect(() => {
    const canvas = canvasRef.current
    const renderer = new WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true })
    renderer.outputColorSpace = LinearSRGBColorSpace
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))

    const img = new Texture(source)
    img.colorSpace = NoColorSpace
    img.minFilter = LinearFilter
    img.generateMipmaps = false
    img.needsUpdate = true
    const heat = new DataTexture(new Uint8Array(4), 1, 1, RGBAFormat)
    heat.needsUpdate = true

    const mat = new ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      uniforms: {
        uImg: { value: img },
        uHeat: { value: heat },
        uGrid: { value: 1 },
        uRect: { value: new Vector4(0, 0, 1, 1) },
        uSafe: { value: 0 },
        uDev: { value: 1 },
        uHeatAmt: { value: 0 },
        uWipe: { value: 1 },
        uTime: { value: 0 },
        uFill: { value: 0 },
        uInk: { value: new Color('#d62839') },
      },
    })
    const scene = new Scene()
    scene.add(new Mesh(new PlaneGeometry(2, 2), mat))
    const cam = new Camera()
    gl.current = { renderer, mat, heat, img }

    const fit = () => {
      if (!wrap.current) return
      const box = wrap.current.getBoundingClientRect()
      renderer.setSize(box.width, box.height, false)
      if (gl.current) gl.current.dirty = true
    }
    const ro = new ResizeObserver(fit)
    ro.observe(wrap.current)
    fit()

    let raf, last = -1
    const tick = (t) => {
      raf = requestAnimationFrame(tick)
      const u = mat.uniforms
      // Grain only moves while the print is still developing; afterwards render on demand
      const still = u.uDev.value >= 1 && u.uSafe.value <= 0
      if (!still) u.uTime.value = t / 1000
      const key = [u.uSafe.value, u.uDev.value, u.uHeatAmt.value, u.uWipe.value, u.uFill.value, still ? 0 : u.uTime.value, u.uHeat.value.id, u.uInk.value.getHex()].join()
      if (key === last && !gl.current.dirty) return
      last = key
      gl.current.dirty = false
      renderer.render(scene, cam)
    }
    raf = requestAnimationFrame(tick)

    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      gl.current?.heat.dispose()
      img.dispose(); mat.dispose(); renderer.dispose()
      gl.current = null
    }
  }, [width, height]) // eslint-disable-line react-hooks/exhaustive-deps

  // Swap the photo in place, so uniforms and heat survive (videos change frame mid-examination)
  useEffect(() => {
    const g = gl.current
    if (!g) return
    g.img.image = source
    g.img.needsUpdate = true
    g.dirty = true
  }, [source])

  useEffect(() => {
    const g = gl.current
    if (!g) return
    const r = rect || { x: 0, y: 0, s: Math.min(width, height) }
    g.mat.uniforms.uRect.value.set(r.x / width, 1 - (r.y + r.s) / height, r.s / width, r.s / height)
    g.dirty = true
  }, [rect?.x, rect?.y, rect?.s, width, height]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div
      ref={wrap}
      {...rest}
      className={`print ${className}`}
      style={{ aspectRatio: `${width} / ${height}`, '--ar': width / height, '--print-max': maxHeight }}
    >
      <div
        className="print-stage"
        style={view ? { transform: `translate(${view.x}px, ${view.y}px) scale(${view.z})` } : undefined}
      >
        <canvas ref={canvasRef} aria-hidden="true" />
        {children}
      </div>
    </div>
  )
})

export default Print
