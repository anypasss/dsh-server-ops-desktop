/**
 * dsh-server-ops-desktop — Host half.
 *
 * Owns the server registry on disk and the SSH probe transport, exposed to the
 * browser half through one exact HTTP route. No dsh-go dependency: the route is
 * registered on the standard web server and the probe uses the Windows OpenSSH
 * client with key authentication only.
 */
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, chmodSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'

const execFileAsync = promisify(execFile)

const HOME = homedir()
const DSH_HOME = process.env.DSH_HOME || join(HOME, '.dsh')
const REGISTRY_DIR = join(DSH_HOME, 'server-ops')
const REGISTRY_FILE = join(REGISTRY_DIR, 'servers.json')
const SSH_KEY = join(HOME, '.ssh', 'dsh_server_ops')
const SSH_PUB = SSH_KEY + '.pub'
const KNOWN_HOSTS = join(HOME, '.ssh', 'known_hosts')
const SSH_EXE = join(process.env.SystemRoot || 'C:\\WINDOWS', 'System32', 'OpenSSH', 'ssh.exe')

const ROUTE_PATH = '/server-ops/api'

/** Runs on the remote Linux host through POSIX sh; one `KEY=value` per line. */
const PROBE_SCRIPT = [
  'export LC_ALL=C',
  'printf "HOST=%s\\n" "$(hostname 2>/dev/null)"',
  'printf "OS=%s\\n" "$(. /etc/os-release 2>/dev/null; printf "%s" "$PRETTY_NAME")"',
  'printf "UP=%s\\n" "$(cut -d. -f1 /proc/uptime 2>/dev/null)"',
  'printf "LOAD=%s\\n" "$(awk \'{printf "%s / %s / %s", $1, $2, $3}\' /proc/loadavg 2>/dev/null)"',
  'printf "MEM=%s\\n" "$(free -m 2>/dev/null | awk \'/Mem:/ {printf "%s/%s MB", $3, $2}\')"',
  'printf "DISK=%s\\n" "$(df -h / 2>/dev/null | awk \'NR==2 {printf "%s/%s (%s)", $3, $2, $5}\')"',
  'printf "CORES=%s\\n" "$(nproc 2>/dev/null)"',
  'printf "TS=%s\\n" "$(date "+%m-%d %H:%M" 2>/dev/null)"',
  'printf "DONE=1\\n"',
].join('\n')

function blankRegistry() {
  return { version: 1, default: '', servers: [] }
}

function loadRegistry() {
  try {
    const parsed = JSON.parse(readFileSync(REGISTRY_FILE, 'utf8'))
    if (parsed && Array.isArray(parsed.servers)) {
      return { version: 1, default: String(parsed.default || ''), servers: parsed.servers }
    }
  } catch {}
  return blankRegistry()
}

function saveRegistry(registry) {
  mkdirSync(REGISTRY_DIR, { recursive: true })
  const tmp = `${REGISTRY_FILE}.tmp-${process.pid}`
  writeFileSync(tmp, JSON.stringify(registry, null, 2) + '\n', 'utf8')
  try { renameSync(tmp, REGISTRY_FILE) } catch { writeFileSync(REGISTRY_FILE, JSON.stringify(registry, null, 2) + '\n', 'utf8') }
  try { chmodSync(REGISTRY_FILE, 0o600) } catch {}
}

function slugify(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
}

function makeId(name, host) {
  let id = slugify(name)
  if (!id || /^[0-9]+$/.test(id)) id = slugify(host)
  if (!id || /^[0-9]+$/.test(id)) id = 'srv-' + Date.now().toString(36).slice(-5)
  return id
}

function normalizeInput(input) {
  const raw = input && typeof input === 'object' ? input : {}
  const port = Number(raw.port || 22)
  return {
    name: String(raw.name || '').trim().slice(0, 40),
    host: String(raw.host || '').trim().slice(0, 120),
    port: Number.isInteger(port) && port > 0 && port < 65536 ? port : 22,
    user: String(raw.user || 'root').trim().slice(0, 40),
  }
}

function formatUptime(raw) {
  const total = Number.parseInt(raw, 10)
  if (!Number.isFinite(total) || total < 0) return '—'
  const days = Math.floor(total / 86400)
  const hours = Math.floor((total % 86400) / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  if (days > 0) return `${days} 天 ${hours} 小时`
  if (hours > 0) return `${hours} 小时 ${minutes} 分`
  return `${minutes} 分钟`
}

function parseProbe(stdout) {
  const values = new Map()
  for (const line of String(stdout).split(/\r?\n/)) {
    const at = line.indexOf('=')
    if (at > 0) values.set(line.slice(0, at).trim(), line.slice(at + 1).trim())
  }
  if (!values.has('HOST') && !values.has('DONE')) {
    throw new Error('远端未返回状态（可能不是 Linux 或 sh 不可用）')
  }
  return {
    online: true,
    hostname: values.get('HOST') || '—',
    os: values.get('OS') || 'Linux',
    load: values.get('LOAD') || '—',
    mem: values.get('MEM') || '—',
    disk: values.get('DISK') || '—',
    cores: values.get('CORES') || '—',
    uptime: formatUptime(values.get('UP')),
    checked: values.get('TS') || '刚刚',
    at: new Date().toISOString(),
  }
}

function errorText(error) {
  const stderr = error && error.stderr ? String(error.stderr).trim() : ''
  const message = error && error.message ? String(error.message) : String(error)
  const text = stderr || message
  if (/Permission denied/i.test(text)) return '认证失败：服务器的 authorized_keys 里没有本插件公钥'
  if (/Connection refused/i.test(text)) return '连接被拒绝：端口或地址不对'
  if (/timed out|Timeout/i.test(text)) return '连接超时：网络不通或被防火墙拦截'
  if (/Host key verification failed/i.test(text)) return '主机密钥校验失败：请检查 known_hosts'
  return text || '未知错误'
}

async function probeServer(server) {
  if (!existsSync(SSH_EXE)) throw new Error('未找到 ssh.exe：' + SSH_EXE)
  if (!existsSync(SSH_KEY)) throw new Error('未找到私钥：' + SSH_KEY + '（请先生成 dsh_server_ops 密钥）')
  const b64 = Buffer.from(PROBE_SCRIPT, 'utf8').toString('base64')
  const args = [
    '-i', SSH_KEY,
    '-p', String(server.port || 22),
    '-o', 'BatchMode=yes',
    '-o', 'IdentitiesOnly=yes',
    '-o', 'StrictHostKeyChecking=accept-new',
    '-o', 'UserKnownHostsFile=' + KNOWN_HOSTS,
    '-o', 'ConnectTimeout=6',
    '-o', 'ServerAliveInterval=5',
    '-o', 'ServerAliveCountMax=1',
    '-o', 'PreferredAuthentications=publickey',
    `${server.user}@${server.host}`,
    `echo ${b64} | base64 -d | sh`,
  ]
  const { stdout } = await execFileAsync(SSH_EXE, args, { timeout: 20000, maxBuffer: 256 * 1024, windowsHide: true })
  return parseProbe(stdout)
}

function publicKey() {
  try {
    const key = readFileSync(SSH_PUB, 'utf8').trim()
    return key.startsWith('ssh-') || key.startsWith('ecdsa-') ? key : ''
  } catch { return '' }
}

async function dispatch(body) {
  const action = String((body && body.action) || '')
  const reg = loadRegistry()

  if (action === 'list') {
    return {
      ok: true,
      servers: reg.servers,
      selectedId: reg.default,
      publicKey: publicKey(),
      keyPath: SSH_KEY,
      sshExe: SSH_EXE,
    }
  }

  if (action === 'add') {
    const input = normalizeInput(body.server)
    if (!input.host) throw new Error('地址必填')
    if (!input.user) throw new Error('账号必填')
    if (!/^[A-Za-z0-9._:-]+$/.test(input.host)) throw new Error('地址格式不对')
    if (!/^[A-Za-z0-9._-]+$/.test(input.user)) throw new Error('账号格式不对')

    let server = reg.servers.find((s) => s.host === input.host && Number(s.port) === input.port && s.user === input.user) || null
    const isNew = server === null
    if (!server) {
      let id = makeId(input.name || input.host, input.host)
      if (reg.servers.some((s) => s.id === id)) id = id + '-' + Date.now().toString(36).slice(-4)
      server = { id, name: input.name || input.host, host: input.host, port: input.port, user: input.user, addedAt: new Date().toISOString() }
    } else if (input.name && server.name !== input.name) {
      server.name = input.name
    }

    let status = null
    let error = null
    try { status = await probeServer(server) } catch (e) { error = errorText(e) }

    if (isNew) reg.servers.push(server)
    if (!reg.default) reg.default = server.id
    saveRegistry(reg)
    return { ok: true, server, status, error, servers: reg.servers, selectedId: reg.default }
  }

  if (action === 'rename') {
    const id = String((body && body.id) || '')
    const server = reg.servers.find((s) => s.id === id)
    if (!server) throw new Error('服务器不存在：' + (id || '(空)'))

    const raw = body ? body.name : undefined
    if (raw === undefined || raw === null) throw new Error('名称不能为空')
    if (typeof raw !== 'string') throw new Error('名称必须是文本')
    if (raw.length === 0) throw new Error('名称不能为空')
    const name = raw.trim()
    if (!name) throw new Error('名称不能只包含空白字符')
    if (name.length > 40) throw new Error('名称过长：最多 40 个字符（当前 ' + name.length + ' 个）')
    if (/[\u0000-\u001f\u007f]/.test(name)) throw new Error('名称不能包含换行或控制字符')

    server.name = name
    saveRegistry(reg)
    return { ok: true, server, servers: reg.servers, selectedId: reg.default }
  }

  if (action === 'remove') {
    const id = String((body && body.id) || '')
    const before = reg.servers.length
    reg.servers = reg.servers.filter((s) => s.id !== id)
    if (reg.default === id) reg.default = reg.servers.length ? reg.servers[0].id : ''
    saveRegistry(reg)
    return { ok: true, removed: before !== reg.servers.length, servers: reg.servers, selectedId: reg.default }
  }

  if (action === 'select') {
    const id = String((body && body.id) || '')
    if (!reg.servers.some((s) => s.id === id)) throw new Error('服务器不存在')
    reg.default = id
    saveRegistry(reg)
    return { ok: true, selectedId: id, servers: reg.servers }
  }

  if (action === 'probe') {
    const id = String((body && body.id) || '')
    const server = reg.servers.find((s) => s.id === id)
    if (!server) throw new Error('服务器不存在')
    try {
      const status = await probeServer(server)
      return { ok: true, id, status, servers: reg.servers, selectedId: reg.default }
    } catch (e) {
      return { ok: false, id, error: errorText(e), servers: reg.servers, selectedId: reg.default }
    }
  }

  if (action === 'probeAll') {
    const results = {}
    for (const s of reg.servers) {
      try { results[s.id] = { ok: true, status: await probeServer(s) } }
      catch (e) { results[s.id] = { ok: false, error: errorText(e) } }
    }
    return { ok: true, results, servers: reg.servers, selectedId: reg.default }
  }

  throw new Error('未知操作：' + action)
}

function sendJson(res, status, payload) {
  const data = Buffer.from(JSON.stringify(payload), 'utf8')
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': String(data.length),
  })
  res.end(data)
}

async function handleRequest(req, res) {
  try {
    if (req.method !== 'POST') {
      sendJson(res, 405, { ok: false, error: 'method not allowed' })
      return
    }
    const chunks = []
    let size = 0
    for await (const chunk of req) {
      size += chunk.length
      if (size > 256 * 1024) { sendJson(res, 413, { ok: false, error: 'body too large' }); return }
      chunks.push(chunk)
    }
    let body = {}
    const text = Buffer.concat(chunks).toString('utf8')
    if (text.trim()) {
      try { body = JSON.parse(text) } catch { sendJson(res, 400, { ok: false, error: 'invalid JSON' }); return }
    }
    const payload = await dispatch(body)
    sendJson(res, 200, payload)
  } catch (error) {
    sendJson(res, 200, { ok: false, error: errorText(error) })
  }
}

export const name = 'dsh-server-ops-desktop'

export function apply(ctx) {
  ctx.inject(['webServer'], (ctx) => {
    ctx.effect(() => ctx.webServer.register({
      kind: 'exact',
      path: ROUTE_PATH,
      handler: handleRequest,
    }))
  })
}
