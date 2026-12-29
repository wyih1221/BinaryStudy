import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

const page = readFileSync(new URL('./startup.html', import.meta.url), 'utf8')
const logo = readFileSync(new URL('../web/public/brand-logo.png', import.meta.url))
const token = randomUUID()
let issued = false
let state
let worker
let shutdownTimer

function fail(message) {
  state = { error: message }
}

function startServices() {
  state = { progress: 0, message: '正在等待启动…' }
  const shell = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  worker = spawn(shell, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'scripts/desktop.ps1'], {
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'ignore'],
  })
  const lines = createInterface({ input: worker.stdout })
  lines.on('line', line => {
    const progress = /^BinaryStudyProgress (\d+) (.+)$/.exec(line)
    const ready = /^BinaryStudyPort (\d+)$/.exec(line)
    if (progress) state = { progress: Number(progress[1]), message: progress[2] }
    if (ready) state = { progress: 100, message: '启动完成', port: Number(ready[1]) }
    if (line.startsWith('BinaryStudyError ')) fail(line.slice('BinaryStudyError '.length))
  })
  worker.on('error', error => fail(error.message))
  worker.on('close', () => {
    worker = undefined
    if (!state.port && !state.error) fail('启动程序提前退出，请检查项目目录和 PowerShell 环境。')
  })
}

function stopLoadingPage() {
  clearTimeout(shutdownTimer)
  if (server.listening) server.close()
  server.closeAllConnections()
  process.stdin.unref()
}

// Closing the browser releases the launcher's stdin even during startup.
const server = createServer((req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('X-Frame-Options', 'DENY')
  if (req.headers.host !== '127.0.0.1:' + server.address().port) {
    res.writeHead(404).end()
    return
  }
  if (req.url === '/' && req.method === 'GET') {
    // Only the initial direct Chrome navigation receives the token. Reloads use sessionStorage.
    const initial = !issued && req.headers['sec-fetch-site'] === 'none' &&
      req.headers['sec-fetch-mode'] === 'navigate' && req.headers['sec-fetch-dest'] === 'document'
    if (initial) issued = true
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      .end(page.replace('__STARTUP_TOKEN__', initial ? token : ''))
  } else if (req.url === '/logo.png') {
    res.writeHead(200, { 'Content-Type': 'image/png' }).end(logo)
  } else if (req.headers['x-binarystudy-token'] !== token) {
    res.writeHead(404).end()
  } else if (req.url === '/status' && req.method === 'GET') {
    if (!state) startServices()
    if (state.port) {
      // Allow a refresh during navigation without keeping a server per window.
      res.once('finish', () => {
        clearTimeout(shutdownTimer)
        shutdownTimer = setTimeout(stopLoadingPage, 5000)
      })
    }
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(state))
  } else if (req.url === '/retry' && req.method === 'POST' && state?.error) {
    if (!worker) startServices()
    res.writeHead(204).end()
  } else {
    res.writeHead(404).end()
  }
})

server.listen(0, '127.0.0.1', () => {
  console.log('http://127.0.0.1:' + server.address().port + '/')
})
process.stdin.resume()
process.stdin.on('end', stopLoadingPage)
