import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  build: {
    assetsInlineLimit: 0,
  },
  test: {
    environment: 'node',
    // Node 25's experimental storage otherwise shadows jsdom's browser storage.
    execArgv: ['--no-experimental-webstorage'],
    restoreMocks: true,
    clearMocks: true,
  },
})
