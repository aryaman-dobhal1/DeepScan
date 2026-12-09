import { useEffect, useRef } from 'react'
import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, NormalBlending, OrthographicCamera, Points, Scene, ShaderMaterial, Vector2, WebGLRenderer } from 'three'
import gsap from 'gsap'
import { onMood } from '../lib/mood'

/**
 * Dust in the light of the table. Three depth layers of particles drift on layered noise,
 * shift with the pointer (parallax by depth) and part around it. The room's mood changes
 * their colour and energy: graphite specks under the light box, glowing silver-halide
 * grains under the safelight, a faint tint of the verdict afterwards.
 * Purely atmospheric: it never encodes analysis results.
 */
const vert = /* glsl */ `
attribute vec3 aSeed;   // x, y in 0..1, depth 0..1
attribute float aSize;
uniform float uTime, uEnergy, uAspect, uPx;
uniform vec2 uPointer, uTarget;
uniform float uAttract;
varying float vDepth;
varying float vTw;

vec2 flow(vec2 p, float t) {
  return vec2(
    sin(p.y * 3.1 + t * 0.21) + sin(p.y * 7.3 - t * 0.13 + p.x * 2.0) * 0.5,
    cos(p.x * 2.7 - t * 0.17) + cos(p.x * 6.1 + t * 0.11 + p.y * 1.7) * 0.5
  );
}

void main() {
  float d = aSeed.z;
  float t = uTime * (0.35 + uEnergy * 0.65);
  vec2 p = aSeed.xy * 2.0 - 1.0;
  p += flow(aSeed.xy * 3.0 + d * 5.0, t) * (0.03 + 0.05 * d);
  p.y += mod(t * 0.012 * (0.4 + d), 2.0);                 // slow rise, like dust in warm air
  p.y = mod(p.y + 1.0, 2.0) - 1.0;
  p += uPointer * (0.02 + 0.06 * d);                       // parallax: near dust moves more
  p = mix(p, uTarget, uAttract * (0.15 + 0.25 * d) * (0.5 + 0.5 * sin(aSeed.x * 40.0)));

  vec2 toP = (p - uPointer * 1.0) * vec2(uAspect, 1.0);    // part around the pointer
  float r = length(toP);
  p += normalize(toP + 1e-5) / vec2(uAspect, 1.0) * smoothstep(0.28, 0.0, r) * 0.06 * d;

  vDepth = d;
  vTw = 0.6 + 0.4 * sin(uTime * (1.0 + aSeed.x * 3.0) + aSeed.y * 20.0);
  gl_Position = vec4(p, 0.0, 1.0);
  gl_PointSize = aSize * (0.6 + d * 1.6) * uPx;
}
`
const frag = /* glsl */ `
precision mediump float;
uniform vec3 uColor;
uniform float uAlpha;
varying float vDepth;
varying float vTw;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float m = smoothstep(0.5, 0.0, length(c));
  m *= m;
  gl_FragColor = vec4(uColor, m * uAlpha * (0.35 + vDepth * 0.65) * vTw);
}
`

const MOODS = {
  table: { color: '#3b4448', alpha: 0.38, energy: 0.25, attract: 0, blend: NormalBlending },
  dark: { color: '#ff7a55', alpha: 0.75, energy: 0.6, attract: 1, blend: AdditiveBlending },
  ai: { color: '#b8323f', alpha: 0.3, energy: 0.2, attract: 0, blend: NormalBlending },
  camera: { color: '#2c6b5a', alpha: 0.3, energy: 0.2, attract: 0, blend: NormalBlending },
  unclear: { color: '#9a6a1d', alpha: 0.3, energy: 0.2, attract: 0, blend: NormalBlending },
}

export default function Atmosphere() {
  const ref = useRef(null)

  useEffect(() => {
    const canvas = ref.current
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const small = window.matchMedia('(max-width: 900px), (pointer: coarse)').matches
    let renderer
    try {
      renderer = new WebGLRenderer({ canvas, alpha: true, antialias: false, powerPreference: 'low-power' })
    } catch { return }
    const dpr = Math.min(window.devicePixelRatio, 1.5)
    renderer.setPixelRatio(dpr)

    const N = small ? 500 : 1600
    const seed = new Float32Array(N * 3), size = new Float32Array(N)
    for (let i = 0; i < N; i++) {
      seed[i * 3] = Math.random(); seed[i * 3 + 1] = Math.random()
      seed[i * 3 + 2] = Math.pow(Math.random(), 1.6) // most dust is far away
      size[i] = Math.random() < 0.06 ? 5 + Math.random() * 4 : 1.2 + Math.random() * 2.2
    }
    const geo = new BufferGeometry()
    geo.setAttribute('position', new BufferAttribute(new Float32Array(N * 3), 3))
    geo.setAttribute('aSeed', new BufferAttribute(seed, 3))
    geo.setAttribute('aSize', new BufferAttribute(size, 1))
    const u = {
      uTime: { value: 0 }, uEnergy: { value: 0.25 }, uAspect: { value: 1 }, uPx: { value: dpr },
      uPointer: { value: new Vector2() }, uTarget: { value: new Vector2(-0.3, 0) }, uAttract: { value: 0 },
      uColor: { value: new Color(MOODS.table.color) }, uAlpha: { value: 0 },
    }
    const mat = new ShaderMaterial({ vertexShader: vert, fragmentShader: frag, uniforms: u, transparent: true, depthWrite: false })
    const points = new Points(geo, mat)
    points.frustumCulled = false
    const scene = new Scene()
    scene.add(points)
    const cam = new OrthographicCamera(-1, 1, 1, -1, 0, 1)

    const resize = () => {
      renderer.setSize(window.innerWidth, window.innerHeight, false)
      u.uAspect.value = window.innerWidth / window.innerHeight
    }
    resize()
    window.addEventListener('resize', resize)

    const pointer = new Vector2(), eased = new Vector2()
    const move = (e) => pointer.set((e.clientX / window.innerWidth) * 2 - 1, -((e.clientY / window.innerHeight) * 2 - 1))
    window.addEventListener('pointermove', move, { passive: true })

    const offMood = onMood((m) => {
      const s = MOODS[m] || MOODS.table
      mat.blending = s.blend
      const col = new Color(s.color)
      gsap.to(u.uColor.value, { r: col.r, g: col.g, b: col.b, duration: 1.2, ease: 'power2.inOut' })
      gsap.to(u.uAlpha, { value: s.alpha, duration: 1.4, ease: 'power2.inOut' })
      gsap.to(u.uEnergy, { value: s.energy, duration: 1.4 })
      gsap.to(u.uAttract, { value: s.attract, duration: 2.4, ease: 'power2.inOut' })
    })

    let raf, t0 = performance.now()
    const tick = () => {
      raf = requestAnimationFrame(tick)
      if (document.hidden) return
      eased.lerp(pointer, 0.06)
      u.uPointer.value.copy(eased)
      u.uTime.value = (performance.now() - t0) / 1000
      renderer.render(scene, cam)
    }
    if (reduce) { u.uAlpha.value = MOODS.table.alpha; renderer.render(scene, cam) } else raf = requestAnimationFrame(tick)

    return () => {
      cancelAnimationFrame(raf)
      offMood()
      window.removeEventListener('resize', resize)
      window.removeEventListener('pointermove', move)
      geo.dispose(); mat.dispose(); renderer.dispose()
    }
  }, [])

  return <canvas ref={ref} className="atmosphere" aria-hidden="true" />
}
