import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { copyFileSync, createReadStream, existsSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

// Cross-origin isolation lets ONNX Runtime use WebAssembly threads (several times faster on CPU)
const isolation = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
}

// MediaPipe's face detector runtime: served from /mediapipe, copied from node_modules (not kept in git)
const MP_DIR = resolve('node_modules/@mediapipe/tasks-vision/wasm')
const MP_FILES = ['vision_wasm_internal.js', 'vision_wasm_internal.wasm', 'vision_wasm_nosimd_internal.js', 'vision_wasm_nosimd_internal.wasm']
const mediapipe = () => ({
  name: 'mediapipe-wasm',
  configureServer(server) {
    server.middlewares.use('/mediapipe', (req, res, next) => {
      const f = req.url.replace(/^\//, '').split('?')[0]
      if (!MP_FILES.includes(f)) return next()
      res.setHeader('Content-Type', f.endsWith('.wasm') ? 'application/wasm' : 'text/javascript')
      createReadStream(join(MP_DIR, f)).pipe(res)
    })
  },
  closeBundle() {
    const out = resolve('dist/mediapipe')
    if (!existsSync(out)) mkdirSync(out, { recursive: true })
    MP_FILES.forEach((f) => copyFileSync(join(MP_DIR, f), join(out, f)))
  },
})

export default defineConfig({
  plugins: [react(), mediapipe()],
  server: { port: 5173, headers: isolation },
  preview: { headers: isolation },
  worker: { format: 'es' },
})
