/**
 * Spawn run-vite.mjs using paths derived from npm_package_json so this works even when
 * Windows Node falls back to C:\Windows after WSL UNC cwd issues.
 *
 * If npm hands us a \\wsl...\package.json path while running win32 Node, Vite breaks
 * resolving its own package during config load. In that case we re-exec under WSL.
 */
const { spawnSync } = require('node:child_process')
const { dirname, join } = require('node:path')

const pkg = process.env.npm_package_json
if (!pkg) {
  console.error('vite-npm-launch: run via npm (e.g. npm run dev)')
  process.exit(1)
}

const ev = process.env.npm_lifecycle_event || ''
const passThrough =
  ev === 'build' ? ['build'] : ev === 'preview' ? ['preview'] : []

function shellSingleQuoted(s) {
  return `'${String(s).replace(/'/g, `'\\''`)}'`
}

/** @returns {{ distro: string, posixDir: string } | null} */
function wslUncToPosixDir(packageJsonPath) {
  if (typeof packageJsonPath !== 'string') return null
  const normalized = packageJsonPath.replace(/\//g, '\\')
  let m = normalized.match(/^\\\\wsl\.localhost\\([^\\]+)\\(.+)$/i)
  if (!m) m = normalized.match(/^\\\\wsl\$\\([^\\]+)\\(.+)$/i)
  if (!m) return null
  const distro = m[1]
  const tail = m[2].replace(/\\/g, '/')
  const parts = tail.split('/').filter(Boolean)
  if (parts.length < 2) return null
  parts.pop() // package.json
  const posixDir = `/${parts.join('/')}`
  return { distro, posixDir }
}

function launchViaWsl({ distro, posixDir }) {
  const argsSuffix =
    passThrough.length > 0 ? ` ${passThrough.join(' ')}` : ''
  const bashCmd = `cd ${shellSingleQuoted(posixDir)} && exec node run-vite.mjs${argsSuffix}`
  return spawnSync('wsl', ['-d', distro, '--', 'bash', '-lc', bashCmd], {
    stdio: 'inherit',
    shell: false,
    env: process.env,
  })
}

function launchLocal() {
  const dashboardDir = dirname(pkg)
  return spawnSync(
    process.execPath,
    [join(dashboardDir, 'run-vite.mjs'), ...passThrough],
    {
      cwd: dashboardDir,
      stdio: 'inherit',
      shell: false,
      env: { ...process.env, PWD: dashboardDir },
    }
  )
}

const wsl = process.platform === 'win32' ? wslUncToPosixDir(pkg) : null
const r = wsl ? launchViaWsl(wsl) : launchLocal()

process.exit(r.status === null ? 1 : r.status)
