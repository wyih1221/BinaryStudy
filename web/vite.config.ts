import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

// Every dev page already owns a Vite WebSocket. Browser networking handles
// ping/pong even when timers in a background tab are throttled.
function desktopTabs(): Plugin {
  return {
    name: 'binarystudy-desktop-tabs',
    apply: 'serve',
    configureServer(server) {
      let idleSince: number | undefined
      server.ws.on('connection', socket => {
        idleSince = undefined
        const heartbeat = setInterval(() => {
          if (socket.readyState === socket.OPEN) socket.ping()
        }, 15000)
        socket.once('close', () => {
          clearInterval(heartbeat)
          if (!server.ws.clients.size) idleSince = performance.now()
        })
      })
      server.middlewares.use((req, _res, next) => {
        // Cover navigation and refresh before the new page's socket connects.
        if (req.headers['sec-fetch-dest'] === 'document') idleSince = performance.now()
        next()
      })
      server.middlewares.use('/__binarystudy/tabs', (_req, res) => {
        const tabs = server.ws.clients.size
        const idleMs = tabs || idleSince === undefined ? 0 : performance.now() - idleSince
        res.setHeader('Content-Type', 'application/json')
        res.setHeader('Cache-Control', 'no-store')
        res.end(JSON.stringify({ tabs, idleMs }))
      })
    },
  }
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), desktopTabs()],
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
