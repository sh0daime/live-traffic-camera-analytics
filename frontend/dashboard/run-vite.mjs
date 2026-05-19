/**
 * Force the real project directory as cwd before Vite starts.
 * On WSL, a wrong cwd (UNC → Windows fallback) makes Vite skip vite.config.js
 * and serve nothing useful (HTTP 404 for /).
 */
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const dashboardDir = dirname(fileURLToPath(import.meta.url))
const viteBin = join(dashboardDir, 'node_modules/vite/bin/vite.js')
const childArgs = process.argv.slice(2)

const child = spawn(process.execPath, [viteBin, ...childArgs], {
  cwd: dashboardDir,
  stdio: 'inherit',
  env: { ...process.env, PWD: dashboardDir },
  shell: false,
})

child.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal)
  process.exit(code ?? 1)
})
