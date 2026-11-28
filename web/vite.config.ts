import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
  },
  build: {
    outDir: 'dist',
    // 生产包不输出 sourcemap：会把全部源码暴露给访客，也让产物体积翻倍
    sourcemap: false,
  },
})
