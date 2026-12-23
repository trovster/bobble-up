import { LoadingManager } from 'three'
import { HEADS } from '../heads.ts'
import { Haptics } from '../Haptics.ts'
import { Input } from '../Input.ts'
import { Sound } from '../Sound.ts'
import { readBest, readButtons, readHead, readMuted, saveBest, saveButtons, saveHead, saveMuted } from '../Storage.ts'
import { clamp, lerp, smooth } from '../sim/Noise.ts'
import { Run, STEP, TUNE } from '../sim/Run.ts'
import type { End, Event } from '../sim/Run.ts'
import { HALF, PLACES, apart, wrap } from '../sim/World.ts'
import { Doll } from './Doll.ts'
import type { Mood } from './Doll.ts'
import { Effects } from './Effects.ts'
import { loadFabrics } from './Fabric.ts'
import { Scenery } from './Scenery.ts'
import { Stage } from './Stage.ts'
import { Tower } from './Tower.ts'

type State = 'title' | 'playing' | 'crashed' | 'results' | 'paused'
const ENDS: Record<End, [title: string, advice: string]> = {
  fell: ['Dropped a stitch!', 'Move early, then let your head settle.'],
  moth: ['Moth-eaten!', 'Grow your bobble. Moths eat that first.'],
}
const PARTY = ['#ffc531', '#f0397a', '#35b8ab', '#ffffff'] as const
/** Seconds for the cloth to cover the picture, for the camera to pull back, and before the results. */
const WIPE = 0.42
const PULL = 1.1
const TUMBLE = { fell: 0.75, moth: 1.15 }
const RAD = Math.PI / 180
const IDS = ['name', 'line', 'best', 'go', 'height', 'goal', 'toast', 'hint', 'bobble', 'count', 'total', 'end', 'advice', 'high', 'highBest', 'steady', 'ups', 'found', 'news', 'again', 'mute', 'pause', 'resume', 'wipe', 'medal', 'tilt', 'stand', 'choose'] as const

/** Vibration: milliseconds on, off, on… A plain bounce is worked out from its strength. */
const FEEL = { spring: [30, 30, 50], up: [30, 40, 30, 40, 90], moth: [30], bite: [60, 40, 60], rip: [250, 50, 120, 60, 80, 70, 50], fall: [80, 60, 50, 60, 30] }

export class Game {
  static async create(app: HTMLElement, progress: (part: number) => void, ready: () => void) {
    const manager = new LoadingManager()
    const loaded = new Promise<void>((done, fail) => {
      manager.onProgress = (_, now, all) => progress(now / all * 0.9)
      manager.onLoad = done; manager.onError = url => fail(new Error(`Couldn't load ${url}`))
    })
    loadFabrics(manager)
    // The tape measures are drawn with the font.
    await Promise.all([loaded, document.fonts.load('700 36px "Grandstander Variable"')])
    const game = new Game(app)
    await game.stage.renderer.compileAsync(game.stage.scene, game.stage.camera)
    progress(1)
    game.start(ready)
    return game
  }

  readonly stage: Stage
  readonly input: Input
  run!: Run
  doll!: Doll
  private app: HTMLElement
  private scenery = new Scenery()
  private effects = new Effects()
  private tower?: Tower
  private dolls = new Map<string, Doll>()
  private sound?: Sound
  private state: State = 'title'
  private head = readHead()
  private haptics = new Haptics(document.getElementById('thumbs')!)
  private best = readBest()
  private buttons = readButtons()
  private muted = readMuted()
  private calm = matchMedia('(prefers-reduced-motion: reduce)')
  private options = new URLSearchParams(location.search)

  /** The best when the run began. */
  private goal = 0
  private passed = false
  private kept = 0
  private was = { x: 0, y: 0, sway: 0 }
  private owed = 0
  private since = 0
  private time = 0
  private last = 0
  /** The doll's own swing on the title, and its fall after the end. */
  private idle = { sway: 0, swinging: 0 }
  private wreck = { x: 0, y: 0, vx: 0, vy: 0, spin: 0 }
  private glee = 0
  private mood: Mood = 'open'
  private steered = false
  private low = 0
  private jolt = 0
  /** 0 on the title to 1 in play. */
  private pull = 0
  private swap?: { at: number; done: boolean }
  private leaving?: { at: number; then: () => void }
  private toastEnds = 0
  private controller = new AbortController()
  private watch: ResizeObserver
  private frame = 0
  private stats?: HTMLElement
  private pace = { time: 0, frames: 0 }
  private ui: Record<(typeof IDS)[number], HTMLElement>

  private constructor(app: HTMLElement) {
    this.app = app
    this.ui = Object.fromEntries(IDS.map(id => [id, document.getElementById(id)!])) as typeof this.ui
    const canvas = app.querySelector('canvas')!, { options } = this
    this.stage = new Stage(canvas)
    this.stage.scene.add(this.scenery.root, this.effects.root)

    this.input = new Input(document.getElementById('thumbs')!, {
      press: what => {
        this.wake()
        if (this.state === 'title' && what !== 'go') this.choose(what === 'left' ? -1 : 1)
        else if (what === 'go' && (this.state === 'title' || this.state === 'results')) this.go()
      },
      pause: () => (this.state === 'paused' ? this.resume() : this.pause()),
      mute: () => this.mute(),
      tilt: on => { this.ui.tilt.setAttribute('aria-pressed', String(on)); app.classList.toggle('tilting', on); this.toast(on ? 'Tilt to steer' : '') },
      touched: () => app.classList.add('touch'),
    })
    if (matchMedia('(pointer: coarse)').matches || options.has('touch')) app.classList.add('touch')
    this.ui.tilt.hidden = !('DeviceOrientationEvent' in window) || !matchMedia('(pointer: coarse)').matches

    const { signal } = this.controller, on = (id: string, act: () => void) => document.getElementById(id)!.addEventListener('click', act, { signal })
    on('go', () => this.go()); on('again', () => this.go()); on('resume', () => this.resume()); on('pause', () => this.pause()); on('mute', () => this.mute()); on('tilt', () => void this.input.toggleTilt())
    on('previous', () => this.choose(-1)); on('next', () => this.choose(1)); on('restart', () => this.go()); on('heads', () => this.home()); on('leave', () => this.home())
    // On the title a swipe changes the head, and a tap pokes it.
    let from: { x: number; y: number } | undefined
    app.addEventListener('pointerdown', e => { from = (e.target as Element).closest('button, .card, #thumbs') ? undefined : { x: e.clientX, y: e.clientY } }, { signal })
    app.addEventListener('pointercancel', () => { from = undefined }, { signal })
    app.addEventListener('pointerup', e => {
      this.wake()
      if (!from || this.state !== 'title') return
      const dx = e.clientX - from.x, still = Math.hypot(dx, e.clientY - from.y) < 14
      from = undefined
      if (Math.abs(dx) > 36) this.choose(dx < 0 ? 1 : -1)
      else if (still) this.poke(e.clientX / app.clientWidth)
    }, { signal })
    for (const type of ['keydown', 'click'] as const) addEventListener(type, () => this.wake(), { signal })
    addEventListener('blur', () => this.pause(), { signal })
    addEventListener('pagehide', () => this.keep(), { signal })
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.pause(); else this.sound?.setActive(this.state !== 'paused') }, { signal })

    this.watch = new ResizeObserver(() => this.fit()); this.watch.observe(canvas)
    if (options.has('stats')) { this.stats = document.createElement('div'); this.stats.className = 'stats'; app.append(this.stats) }
    this.showMute(); this.haptics.button(this.ui.go)
    const named = HEADS.findIndex(h => h.id === options.get('head'))
    if (named >= 0) this.head = named
    if (this.locked(this.head)) this.head = 0
    this.enterTitle()
    this.fit()
    if (options.has('height') || options.has('seed')) { this.launch(); this.pull = 1 }
  }
  private start(ready: () => void) {
    this.last = performance.now()
    let first = true
    const loop = (now: number) => {
      this.frame = requestAnimationFrame(loop)
      const ms = now - this.last; this.last = now
      this.tick(clamp(ms / 1000, 0, 0.1))
      if (first) { first = false; ready() } else this.stage.pace(ms)
      if (this.stats) this.count(ms)
    }
    this.frame = requestAnimationFrame(loop)
  }
  private count(ms: number) {
    const p = this.pace, { info } = this.stage.renderer
    p.time += ms; p.frames++
    if (p.time > 500) { this.stats!.textContent = `${Math.round(p.frames / p.time * 1000)} fps  ${info.render.calls} calls  ${Math.round(info.render.triangles / 1000)}k triangles`; p.time = p.frames = 0 }
  }
  private fit() {
    const canvas = this.stage.renderer.domElement
    if (canvas.clientWidth && canvas.clientHeight) this.stage.resize(canvas.clientWidth, canvas.clientHeight)
  }

  // Screens

  private set(state: State) { this.state = state; this.since = 0; this.app.dataset.state = state }
  /** Sound can only start inside a press. */
  private wake() {
    try { this.sound ??= new Sound(this.muted) } catch { return }
    if (this.state !== 'paused') this.sound.setActive(true)
  }
  private mute() { this.muted = !this.muted; saveMuted(this.muted); this.wake(); this.sound?.setMuted(this.muted); this.showMute() }
  private showMute() { this.ui.mute.setAttribute('aria-pressed', String(this.muted)) }
  private locked(head: number) { return HEADS[head]!.buttons > this.buttons && !this.options.has('unlock') }

  /** Puts the chosen doll into the picture. */
  private dress() {
    const { id } = HEADS[this.head]!, locked = this.locked(this.head), key = id + locked
    let doll = this.dolls.get(key)
    if (!doll) this.dolls.set(key, doll = new Doll(id, locked))
    if (doll !== this.doll) { if (this.doll) this.stage.scene.remove(...this.doll.both); this.doll = doll; this.stage.scene.add(...doll.both) }
    doll.root.visible = true; doll.spin = 0
  }
  private enterTitle() {
    this.set('title'); this.pull = 0; this.low = -2.6
    this.clearTower(); this.effects.clear(); this.dress(); this.feel(this.locked(this.head) ? 'blink' : 'open')
    this.showHead(); this.sound?.rush(0); this.sound?.setActive(true)
  }
  private clearTower() { if (!this.tower) return; this.tower.dispose(); this.stage.scene.remove(this.tower.root); this.tower = undefined }
  private showHead() {
    const { ui } = this, head = HEADS[this.head]!, locked = this.locked(this.head)
    ui.name.textContent = head.name; ui.line.textContent = locked ? `Find ${head.buttons - this.buttons} more buttons` : head.line
    ui.best.textContent = this.best ? `Best ${metres(this.best)}` : ''
    ui.total.textContent = this.buttons.toLocaleString('en-GB'); ui.total.parentElement!.hidden = !this.buttons
    ui.go.toggleAttribute('disabled', locked); ui.go.firstElementChild!.textContent = locked ? 'Not sewn yet' : 'Bounce'
  }
  private choose(way: 1 | -1) {
    if (this.leaving || this.pull) return
    this.head = (this.head + way + HEADS.length) % HEADS.length
    if (!this.locked(this.head)) saveHead(HEADS[this.head]!.id)
    this.swap = { at: this.time, done: false }; this.idle.swinging += way * 7
    this.sound?.swing(way); this.showHead()
  }
  /** A tap on the title sets the head going, away from the tap. */
  private poke(across: number) {
    this.idle.swinging += (across < this.middle ? 1 : -1) * 9; this.doll.bounce(0.7)
    this.sound?.poke(); if (!this.locked(this.head)) { this.feel('wide'); this.glee = 0.45 }
  }
  /** Where the doll stands on the title: 0 is the left of the picture, and 1 the right. */
  private get middle() { return this.stage.width > this.stage.height ? 0.72 : 0.5 }
  private home() { this.cover(() => { if (this.locked(this.head)) this.head = readHead(); this.enterTitle() }) }
  private go() {
    if (this.leaving || (this.state === 'results' && this.since < 0.4)) return
    if (this.state === 'title') { if (!this.locked(this.head)) this.launch() } else this.cover(() => { this.launch(); this.pull = 1 })
  }
  /** Draws a cloth over the picture, changes what's behind it, then draws it away. */
  private cover(then: () => void) {
    if (this.leaving) return
    this.leaving = { at: this.time + WIPE, then }
    this.ui.wipe.dataset.on = 'in'
  }

  private launch() {
    const { options, stage } = this, from = Math.max(0, Number(options.get('height')) || 0), seed = Number(options.get('seed')) || Math.floor(Math.random() * 1e9)
    this.swap = undefined; this.dress(); this.effects.clear(); this.clearTower()
    this.run = new Run(seed, e => this.hear(e), from)
    this.goal = this.best; this.passed = false; this.kept = 0
    this.tower = new Tower(this.run, from, this.goal); stage.scene.add(this.tower.root)
    this.was = { x: 0, y: from, sway: 0 }; this.owed = 0; this.glee = 0; this.jolt = 0; this.low = this.run.floor; this.steered = false
    this.ui.goal.textContent = this.goal ? `Best ${metres(this.goal)}` : ''
    this.ui.count.textContent = '0'; this.showBobble(); this.toast(from ? PLACES.findLast(p => from >= p.from)!.name : '')
    this.set('playing'); this.input.clear(); this.sound?.setActive(true); this.sound?.bounce(0); this.doll.bounce(1)
    ;(document.activeElement as HTMLElement | null)?.blur()
  }
  private pause() {
    this.input.clear()
    if (this.state !== 'playing' || this.leaving) return
    this.keep(); this.set('paused')
    this.haptics.stop(); this.sound?.rush(0); this.sound?.setActive(false)
    this.ui.resume.focus({ preventScroll: true })
  }
  private resume() { if (this.state !== 'paused' || this.leaving) return; this.set('playing'); this.input.clear(); this.sound?.setActive(true); (document.activeElement as HTMLElement | null)?.blur() }

  /** Saves the best and the buttons so far. */
  private keep() {
    if (!this.run || this.state === 'title' || this.options.has('height')) return
    if (this.run.buttons > this.kept) { this.buttons += this.run.buttons - this.kept; this.kept = this.run.buttons; saveButtons(this.buttons) }
    if (this.run.height > this.best) { this.best = this.run.height; saveBest(this.best) }
  }
  private results() {
    const { run, ui } = this, [title, advice] = ENDS[run.end!], before = this.buttons - this.kept
    ui.end.textContent = title; ui.advice.textContent = advice
    ui.high.textContent = metres(run.height); ui.highBest.textContent = metres(this.best); ui.steady.textContent = String(run.steady); ui.ups.textContent = String(run.ups); ui.found.textContent = String(run.buttons)
    ui.medal.hidden = !(run.height > this.goal && !this.options.has('height'))
    const fresh = HEADS.filter(h => h.buttons > before && h.buttons <= this.buttons).at(-1), next = HEADS.find(h => h.buttons > this.buttons)
    ui.news.textContent = fresh ? `${fresh.name} is sewn and ready to play!` : next ? `${next.buttons - this.buttons} more buttons for ${next.name}` : ''
    ui.news.classList.toggle('fresh', !!fresh)
    this.set('results')
    if (!this.app.classList.contains('touch')) ui.again.focus({ preventScroll: true })
  }
  private toast(text: string) { const { toast } = this.ui; if (text) toast.textContent = text; toast.toggleAttribute('data-show', !!text); this.toastEnds = this.time + 1.6 }
  private showBobble() { const { bobble } = this.ui, n = this.run.bobble; [...bobble.children].forEach((c, i) => c.classList.toggle('on', i < n)); bobble.setAttribute('aria-valuenow', String(n)) }
  private feel(mood: Mood) { if (mood !== this.mood || this.state === 'title') { this.mood = mood; this.doll.feel(mood) } }

  // Playing

  private hear(e: Event) {
    const { run, effects, sound, haptics, doll } = this, calm = this.calm.matches
    if (e.type === 'bounce') {
      const strength = clamp(e.speed / TUNE.jump, 0.4, 1.4)
      this.tower!.landed(e.step, strength, e.spring); if (!calm) doll.bounce(e.up ? 1.7 : strength)
      effects.puff(run.x, run.y, e.up ? 1.6 : strength * 0.5)
      if (e.step.kind === 'loose') { effects.unravel(run.x + apart(e.step.x, run.x), run.y, e.step.half, this.tower!.wool(e.step)); sound?.unravel() }
      if (e.up) {
        sound?.up(); this.toast('Bobble up!'); effects.confetti(run.x, run.y + 1, PARTY); this.glee = 1.2; haptics.play(FEEL.up)
      } else if (e.spring) { sound?.spring(); haptics.play(FEEL.spring); this.toast('Boing!'); this.glee = 0.8 } else {
        sound?.bounce(e.fresh && e.steady ? run.bobble : 0); haptics.play([12 + Math.round(strength * 10)])
        if (e.fresh && e.steady) this.glee = 0.4
      }
      this.showBobble()
    } else if (e.type === 'button') { sound?.button(); effects.confetti(e.button.x, e.button.y, ['#fff6e4', '#ffc531'], 5); this.ui.count.textContent = String(run.buttons) }
    else if (e.type === 'moth') {
      this.tower!.shoo(e.moth, e.how); haptics.play(e.how === 'ate' ? FEEL.bite : FEEL.moth); const y = e.moth.y
      if (e.how === 'ate') { sound?.bite(); this.toast('Phew! Only your bobble'); effects.tuft(run.x, run.y + 3, '#ff8a3c', 18); this.showBobble(); if (!calm) this.jolt = 0.6 }
      else if (e.how === 'stomped') { sound?.squash(); effects.tuft(run.x, y, '#c9b196'); doll.bounce(1); this.glee = 0.6 } else { sound?.knock(); effects.tuft(run.x, y, '#c9b196', 8) }
    } else if (e.type === 'place') { this.toast(PLACES[e.index]!.name); sound?.place() }
    else {
      this.wreck = { x: run.x, y: run.y, vx: run.vx * 0.4, vy: e.end === 'moth' ? 9 : run.vy, spin: e.end === 'moth' ? (Math.random() < 0.5 ? -1 : 1) * 7 : 2.5 }
      if (e.end === 'moth') { sound?.rip(); effects.burst(run.x, run.y + 1.8, doll.colors); if (!calm) this.jolt = 1; this.feel('dizzy') } else sound?.fall()
      haptics.play(e.end === 'moth' ? FEEL.rip : FEEL.fall); this.keep(); this.set('crashed')
    }
  }
  private play(dt: number) {
    const { run } = this, { side } = this.input
    if (side) this.steered = true
    this.owed += dt
    while (this.owed >= STEP && !run.end) { this.owed -= STEP; this.was = { x: run.x, y: run.y, sway: run.sway }; run.step(side) }
    if (this.goal > 8 && !this.passed && run.height > this.goal && !run.end) { this.passed = true; this.toast('New best!'); this.sound?.record(); this.effects.confetti(run.x, run.y + 2, PARTY, 30) }
  }

  private tick(dt: number) {
    const calm = this.calm.matches
    if (this.leaving && this.time >= this.leaving.at) { const { then } = this.leaving; this.leaving = undefined; then(); this.ui.wipe.dataset.on = 'out' }
    if (this.state !== 'paused' || this.leaving) { this.time += dt; this.since += dt }
    if (this.toastEnds && this.time > this.toastEnds) { this.toastEnds = 0; this.ui.toast.removeAttribute('data-show') }
    if (this.state === 'playing') this.play(dt)
    else if (this.state === 'crashed' && this.since > TUMBLE[this.run.end!]) this.results()
    if (this.state !== 'paused') this.draw(dt, calm)
    this.stage.render(calm ? 0.8 : 1)
  }

  private draw(dt: number, calm: boolean) {
    const { stage, doll, state, idle } = this, { camera } = stage, aspect = stage.width / stage.height, title = state === 'title', run = title ? undefined : this.run, t = this.owed / STEP
    let x = 0, y = 0
    if (!run) {
      // The same spring as in play, so a poke feels the same.
      idle.swinging += (-TUNE.wag * TUNE.wag * idle.sway - 2 * 0.14 * TUNE.wag * idle.swinging) * dt; idle.sway += idle.swinging * dt
      const s = this.swap
      if (s) {
        const part = (this.time - s.at) / 0.42
        if (part > 0.5 && !s.done) { s.done = true; this.dress(); this.feel(this.locked(this.head) ? 'blink' : 'happy'); this.glee = 0.7; doll.root.rotation.y = 0; this.doll.bounce(0.8) }
        this.doll.root.rotation.y = part < 1 && !calm ? smooth(0, 1, part) * Math.PI * 2 : 0
        if (part >= 1) this.swap = undefined
      }
      this.doll.update({ x, y, vx: 0, vy: 0, sway: idle.sway + (calm ? 0 : 0.05 * Math.sin(this.time * 1.6)), swinging: idle.swinging, bobble: 0, dt, time: this.time, calm })
      if (this.glee && !this.locked(this.head)) { this.glee = Math.max(0, this.glee - dt); if (!this.glee) this.feel('open') }
    } else {
      this.pull = Math.min(1, this.pull + dt / PULL)
      if (run.end) {
        const w = this.wreck; w.vy = Math.max(-26, w.vy - TUNE.gravity * dt); w.x += w.vx * dt; w.y += w.vy * dt; doll.spin += w.spin * dt
        x = w.x; y = w.y; doll.root.visible = y > this.low - 5
      } else {
        x = this.was.x + apart(run.x, this.was.x) * t; x = Math.abs(x) > HALF ? wrap(x) : x; y = lerp(this.was.y, run.y, t); doll.spin = 0
        this.glee = Math.max(0, this.glee - dt)
        this.feel(this.glee ? 'happy' : run.vy < -10 && y < run.floor + 3 ? 'wide' : 'open')
        if (run.soaring && !calm && Math.random() < dt * 60) this.effects.trail(x, y, PARTY)
      }
      doll.update({ x, y, vx: run.end ? 0 : run.vx, vy: run.end ? this.wreck.vy : run.vy, sway: lerp(this.was.sway, run.sway, t), swinging: run.swinging, bobble: run.bobble, dt, time: this.time, calm })
      this.low += (run.floor - this.low) * (1 - Math.exp(-dt * 10))
      this.sound?.rush(run.end ? 0 : Math.abs(run.vy))
    }
    this.effects.update(dt)

    // The camera: close to the doll on the title, then back to show the whole width of the tower.
    // Upright, it stands between the logo and the choices, wherever they are.
    const over = this.ui.stand.offsetTop / stage.height, under = this.ui.choose.offsetTop / stage.height
    const close = aspect > 1 ? Math.max(6.6, 9.5 / aspect) : Math.max(4.7 / Math.max(0.1, under - over), 5.6 / aspect), far = Math.max(15, 10.9 / aspect), k = calm ? Math.round(this.pull) : smooth(0, 1, this.pull)
    const tall = lerp(close, far, k), across = tall * aspect, aside = -(this.middle - 0.5) * across * (1 - k)
    const middle = lerp(aspect > 1 ? close * 0.24 : 2.1 - (0.5 - (over + under) / 2) * close, this.low + far / 2, k), jolt = this.jolt ** 2 * 0.5, shake = (n: number) => jolt * Math.sin(this.time * n)
    this.jolt = Math.max(0, this.jolt - dt * 2.4)
    const slope = Math.tan(camera.fov / 2 * RAD), d = tall / 2 / slope
    camera.position.set(aside + shake(61), middle + d * 0.05 + shake(73), d); camera.lookAt(aside + shake(61), middle + shake(73), 0); camera.updateMatrixWorld()
    stage.shine(aside, middle, Math.max(tall, Math.min(across, 30)) * 1.15)
    this.scenery.update({ y: middle, d, slope, aspect, time: this.time, calm }); this.scenery.light(stage, Math.max(0, middle - 3))
    if (!run) return
    this.tower!.update({ time: lerp(run.time - STEP, run.time, t), dt, low: middle - tall / 2 - 1, high: middle + tall / 2 + 2, settled: this.options.has('height') ? 99 : run.time, calm })

    // Everything on top of the picture.
    this.write('height', metres(run.height))
    const touch = this.app.classList.contains('touch'), tilting = this.app.classList.contains('tilting')
    this.write('hint', state !== 'playing' ? '' : !this.steered ? (tilting ? 'Tilt to steer' : touch ? 'Hold the left or right side to steer' : 'Steer with ← and →') : this.goal < 60 && !run.ups && run.time > 2.5 && run.time < 16 ? 'Land with a steady head three times to bobble up' : '')
  }
  private write(id: 'height' | 'hint', text: string) { const e = this.ui[id]; if (id === 'hint') { e.toggleAttribute('data-show', !!text); if (!text) return } if (e.textContent !== text) e.textContent = text }

  dispose() {
    cancelAnimationFrame(this.frame); this.controller.abort(); this.input.dispose(); this.watch.disconnect(); this.stats?.remove()
    this.clearTower(); this.scenery.dispose(); this.stage.dispose(); this.haptics.stop(); this.sound?.setActive(false)
  }
}
const metres = (m: number) => `${Math.floor(m).toLocaleString('en-GB')} m`
