import { defineConfig } from 'vite'

export default defineConfig({
  publicDir: false,
  ssr: {
    noExternal: true,
  },
  build: {
    ssr: true,
    rollupOptions: { input: { index: 'mcp/index.ts', http: 'mcp/http.ts' } },
    outDir: 'build/mcp',
    emptyOutDir: true,
    target: 'node22',
  },
})
