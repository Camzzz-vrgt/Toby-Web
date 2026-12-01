import { dotnet } from './_framework/dotnet.js'

const statusEl = document.getElementById('status')
const loadingEl = document.getElementById('loading')
const canvas = document.getElementById('canvas')
const setStatus = t => { statusEl.textContent = '\n' + t }

// letterbox the 640x480 game canvas at integer scale
function fitCanvas () {
  const W = 640, H = 480
  const s = Math.min(window.innerWidth / W, window.innerHeight / H)
  const sc = s
  canvas.style.width = (W * sc) + 'px'
  canvas.style.height = (H * sc) + 'px'
}
window.addEventListener('resize', fitCanvas)
fitCanvas()

const api = await dotnet
  .withDiagnosticTracing(false)
  .withApplicationArgumentsFromQuery()
  .create()

globalThis.__api = api
const { setModuleImports, getAssemblyExports, getConfig } = api
const config = getConfig()
setModuleImports('nlglue', {
  nlLogError: m => console.error(m)
})

// NOTE: <Module>..cctor runs at assembly LOAD time (getAssemblyExports), but
// LocalizationSystem.Load is a no-op on wasm — FS only needs to be ready by runMain.

// ---- save persistence: IDBFS at /nl-save ---------------------------------
let syncQueued = false
function mountSaves () {
  try {
    const FS = api.Module?.FS ?? globalThis.Module?.FS
  globalThis.__fs = FS
    if (!FS) { console.warn('no FS; saves are session-only'); return false }
    if (!FS.analyzePath('/nl-save').exists) FS.mkdir('/nl-save')
    FS.mount(FS.filesystems.IDBFS, {}, '/nl-save')
    FS.syncfs(true, err => { if (err) console.warn('idbfs load', err) })
    setInterval(() => {
      if (syncQueued) return
      syncQueued = true
      FS.syncfs(false, () => { syncQueued = false })
    }, 5000)
    return true
  } catch (e) { console.warn('idbfs mount failed', e); return false }
}

// ---- frame driver: rAF throttled to ~30fps -------------------------------
const gameExports = await getAssemblyExports(config.mainAssemblyName)
const webLoop = gameExports.Northernlight?.Core?.Web?.WebLoop
let last = 0
function tick (t) {
  requestAnimationFrame(tick)
  if (!webLoop || !webLoop.GameStarted()) return
  if (t - last < 32) return // ~30fps
  last = t
  try { webLoop.Frame() } catch (e) { console.error(e) }
}
requestAnimationFrame(tick)

// unlock audio + focus canvas on first input
for (const ev of ['pointerdown', 'keydown']) {
  window.addEventListener(ev, () => canvas.focus(), { once: true })
}
window.addEventListener('keydown', e => {
  if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight',' '].includes(e.key)) e.preventDefault()
})

// ---- asset preload: manifest + blob -> emscripten FS ---------------------
async function preloadAssets () {
  const FS = api.Module?.FS ?? globalThis.Module?.FS
  globalThis.__fs = FS
  if (!FS) throw new Error('emscripten FS unavailable')
  const manifest = await (await fetch('./assets.json')).json()
  const res = await fetch('./assets.bin')
  if (!res.ok || !res.body) throw new Error('assets.bin fetch failed: ' + res.status)
  const total = Number(res.headers.get('content-length') || 0)
  const reader = res.body.getReader()
  const chunks = []
  let got = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value); got += value.length
    if (total) setStatus('assets ' + (got / 1048576).toFixed(0) + ' / ' + (total / 1048576).toFixed(0) + ' MB')
  }
  const blob = new Uint8Array(got)
  let off = 0
  for (const c of chunks) { blob.set(c, off); off += c.length }

  const ensureDir = p => {
    const parts = p.split('/').filter(Boolean)
    let cur = ''
    for (const part of parts) {
      cur += '/' + part
      try { FS.mkdir(cur) } catch (e) { /* exists */ }
    }
  }
  setStatus('unpacking assets…')
  for (const [path, [start, len]] of Object.entries(manifest.files)) {
    ensureDir(path.slice(0, path.lastIndexOf('/')))
    FS.writeFile('/' + path, blob.subarray(start, start + len))
  }
}

setStatus('downloading assets…')
if (!navigator.gpu) {
  loadingEl.innerHTML = '<span class="err">NORTHERNLIGHT needs WebGPU.\nUse a recent Chrome or Edge.\nOn Firefox, set dom.webgpu.enabled = true in about:config.</span>'
  throw new Error('WebGPU unavailable')
}
mountSaves()
await preloadAssets()
try {
  await api.runMain() // async C# Main: requests WebGPU device, starts game, returns
  setStatus('starting…')
  loadingEl.style.display = 'none'
  canvas.focus()
} catch (e) {
  console.error('RUNMAIN-FAIL', e && e.superStack ? e.superStack : (e && e.stack), e && e.message)
  try { console.error('inner:', JSON.stringify(e.superStack || e)) } catch (_) {}
  const msg = String(e && (e.stack || e.message || e))
  const noGpu = !navigator.gpu || /WebGPU|adapter|GPUDevice/i.test(msg)
  loadingEl.innerHTML = '<span class="err">' + (noGpu
    ? 'NORTHERNLIGHT needs WebGPU.\nUse a recent Chrome or Edge.\nOn Firefox, set dom.webgpu.enabled = true in about:config.'
    : 'NORTHERNLIGHT failed to start:\n' + msg.replace(/</g, '&lt;')) + '</span>'
  throw e
}
