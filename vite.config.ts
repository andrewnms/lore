import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import { loreBridge } from './dev/bridge.ts'

export default defineConfig({
  plugins: [react(), loreBridge()],
  clearScreen: false,
  server: { port: 1430, strictPort: true, watch: { ignored: ['**/.dev-data/**', '**/src-tauri/**'] } },
  test: { environment: 'node', include: ['src/**/*.test.ts', 'dev/**/*.test.ts'] },
})
