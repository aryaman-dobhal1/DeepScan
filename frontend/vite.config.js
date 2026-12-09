import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Cross-origin isolation lets ONNX Runtime use WebAssembly threads (several times faster on CPU)
const isolation = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
}

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, headers: isolation },
  preview: { headers: isolation },
  worker: { format: 'es' },
})
