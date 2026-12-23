// Takes the icons and the social card from the running game: npm run artwork [-- URL]. See docs/artwork.md.
// Needs `npm run dev` running (default http://localhost:5173/), Playwright's headless Chromium or Chrome, and playwright-core (npx fetches it).
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..'), URL_ = process.argv[2] ?? 'http://localhost:5173/'
const cache = join(homedir(), 'Library/Caches/ms-playwright')
const BIN = [process.env.CHROME_BIN, ...(existsSync(cache) ? readdirSync(cache).filter(d => d.startsWith('chromium_headless_shell-')).map(d => join(cache, d, 'chrome-headless-shell-mac-arm64/chrome-headless-shell')) : []), '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(p => p && existsSync(p))
if (!BIN) throw new Error('No Chrome found: set CHROME_BIN')
const profile = mkdtempSync(join(tmpdir(), 'artwork-')), portFile = join(profile, 'DevToolsActivePort')
const chrome = spawn(BIN, ['--headless', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--hide-scrollbars', '--mute-audio', 'about:blank'], { stdio: 'ignore' })
const sleep = ms => new Promise(r => setTimeout(r, ms))

try {
  for (let t = 0; !existsSync(portFile) || !readFileSync(portFile, 'utf8').includes('\n'); t++) { if (t > 100) throw new Error('Chrome did not start'); await sleep(100) }
  const port = readFileSync(portFile, 'utf8').split('\n')[0]
  const target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t => t.type === 'page')
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
  let id = 0
  const pending = new Map()
  ws.onmessage = ({ data }) => { const m = JSON.parse(data), call = pending.get(m.id); if (!call) return; pending.delete(m.id); m.error ? call.rej(new Error(m.error.message)) : call.res(m.result) }
  const send = (method, params = {}) => new Promise((res, rej) => { const n = ++id; pending.set(n, { res, rej }); ws.send(JSON.stringify({ id: n, method, params })) })
  const run = async expression => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
    return r.result.value
  }
  const open = async (query, width, height, scale) => {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: false })
    await send('Page.navigate', { url: URL_ + query })
    await sleep(500)
    for (let t = 0; !(await run(`!!window.game && !!document.querySelector('#splash.done')`)); t++) { if (t > 200) throw new Error(`The game did not load from ${URL_} (it must be the dev server)`); await sleep(100) }
    await sleep(600)
  }
  const shot = async (file, clip, options = {}) => { writeFileSync(join(ROOT, file), Buffer.from((await send('Page.captureScreenshot', { format: 'png', clip, ...options })).data, 'base64')); console.log(file) }
  await send('Page.enable')

  // The icon: Bob's head on its own, on the teal felt of the logo's second B. iOS and Android cut their own corners.
  await open('?head=bob', 512, 512, 2)
  await run(`(async () => {
    game.tick = () => {}
    document.querySelectorAll('#title, .top').forEach(e => e.style.visibility = 'hidden')
    const [{ Mesh, PlaneGeometry }, { cloth }] = await Promise.all([import('/node_modules/.vite/deps/three.js'), import('/src/view/Props.ts')])
    const { stage, doll, scenery } = game, { camera } = stage, wall = new Mesh(new PlaneGeometry(14, 14), cloth('felt', '#33c4c0', 12).clone())
    wall.material.normalScale.set(0.3, 0.3)
    wall.position.set(0, 2.24, -1.6); stage.scene.add(wall); scenery.root.visible = false
    doll.update({ x: 0, y: 0, vx: 0, vy: 0, sway: 0.13, swinging: 0, bobble: 0, dt: 0.001, time: 0, calm: true }); doll.feel('open'); for (const o of doll.body.children) o.visible = o === doll.head
    camera.position.set(0.19, 2.24, 6.8); camera.lookAt(0.19, 2.24, 0); stage.shine(0, 2.14, 12); stage.render(1)
  })()`)
  await sleep(300)
  await shot('brand/icon.png', { x: 0, y: 0, width: 512, height: 512, scale: 1 })
  for (const [name, size] of [['favicon-32', 32], ['apple-touch-icon', 180], ['icon-192', 192], ['icon-512', 512]]) execFileSync('sips', ['-z', size, size, join(ROOT, 'brand/icon.png'), '--out', join(ROOT, `public/assets/ui/${name}.png`)])

  // The social card: the logo and tagline, beside a climb.
  await open('?seed=16&height=9&head=bob', 1200, 630, 1)
  await run(`(() => {
    const tick = game.tick.bind(game); game.tick = () => {}
    Object.defineProperty(game.input, 'side', { get: () => 0 })
    for (let i = 0; i < 20; i++) tick(1 / 60)
    document.querySelectorAll('#hud, .top').forEach(e => e.style.visibility = 'hidden')
    const { stage, doll, tower, scenery } = game, { camera } = stage, y = 13.2, d = 28, slope = Math.tan(camera.fov * Math.PI / 360)
    const pose = { x: 0.2, y: 11.1, vx: 3, vy: 6, sway: 0.24, swinging: 0, bobble: 2, dt: 1 / 60, time: 1, calm: false }
    for (let i = 0; i < 90; i++) doll.update(pose)
    doll.feel('happy')
    tower.update({ time: 1, dt: 0, low: y - 9, high: y + 9, settled: 99, calm: true })
    scenery.update({ y, d, slope, aspect: 1200 / 630 * 1.6, time: 1, calm: true })
    camera.position.set(-6.4, y + 1.2, d); camera.lookAt(-6.4, y, 0); stage.shine(-4, y, 30); stage.render(1)
    const logo = document.querySelector('.logo').cloneNode(); logo.className = ''
    logo.style.cssText = 'position:absolute;z-index:8;left:36px;top:46px;width:740px;height:auto;filter:drop-shadow(0 8px 14px rgb(40 15 50 / 0.45))'
    const line = document.createElement('p'); line.textContent = 'Big head, tiny jumps.'
    line.style.cssText = 'position:absolute;z-index:8;left:36px;top:506px;width:740px;margin:0;text-align:center;color:#fff;font-size:44px;line-height:1.2;font-weight:800;text-shadow:0 3px 0 rgb(40 15 50 / 0.75),0 0 18px rgb(40 15 50 / 0.8)'
    game.app.append(logo, line)
  })()`)
  await sleep(400)
  await shot('public/assets/img/og-image.jpg', { x: 0, y: 0, width: 1200, height: 630, scale: 1 }, { format: 'jpeg', quality: 88 })
  ws.close()
} finally {
  chrome.kill('SIGKILL')
  rmSync(profile, { recursive: true, force: true, maxRetries: 4 })
}
