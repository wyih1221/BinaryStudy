import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': loadEnv(mode, process.cwd(), 'API_PROXY_TARGET').API_PROXY_TARGET
        || 'http://127.0.0.1:8082',
    },
  },
  build: {
    outDir: 'dist',
    // 生产包不输出 sourcemap：会把全部源码暴露给访客，也让产物体积翻倍
    sourcemap: false,
  },
}))
