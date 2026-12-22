import { clamp } from './sim/Noise.ts'

type Way = 'left' | 'right'
const KEYS: Record<string, Way | 'go'> = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'go', KeyW: 'go', Space: 'go' }
/** Degrees of tilt ignored around level, and degrees for full speed. */
const LEVEL = 1.5
const TIPPED = 15

/** How far a device leans to the right, in degrees, as seen on a screen rotated by `angle`. */
export function lean(beta: number, gamma: number, angle = 0) {
  const r = Math.PI / 180, a = angle * r
  // Gravity in the device's axes, then turned to match the screen.
  const x = Math.cos(beta * r) * Math.sin(gamma * r), y = -Math.sin(beta * r)
  return Math.asin(clamp(x * Math.cos(a) - y * Math.sin(a), -1, 1)) / r
}
/** Degrees away from level to -1 to 1. */
export const tipped = (degrees: number) => Math.sign(degrees) * clamp((Math.abs(degrees) - LEVEL) / (TIPPED - LEVEL), 0, 1)

interface Actions { /** A key or a thumb has just gone down. */ press(what: Way | 'go'): void; pause(): void; mute(): void; tilt(on: boolean): void; /** The first touch. */ touched(): void }

/** Keys, thumbs and tilting. Each key and thumb is its own source, so letting go of one never lets go of another. */
export class Input {
  private held = new Map<string, Way>()
  private leaning?: number
  private act: Actions
  private zone: HTMLElement
  private marks: Record<Way, HTMLElement>
  private controller = new AbortController()

  /** `zone` is the area that thumbs can use: each half steers that way. */
  constructor(zone: HTMLElement, act: Actions) {
    this.act = act; this.zone = zone
    this.marks = { left: zone.querySelector('.left')!, right: zone.querySelector('.right')! }
    const options = { signal: this.controller.signal }
    addEventListener('keydown', e => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const key = KEYS[e.code]
      // Space presses whichever button has the focus.
      if (key && !(e.code === 'Space' && e.target instanceof HTMLButtonElement && e.target.matches(':focus-visible'))) {
        e.preventDefault()
        if (e.repeat) return
        if (key !== 'go') this.hold(e.code, key)
        act.press(key)
      } else if (e.repeat) return
      else if (e.code === 'KeyP' || e.code === 'Escape') act.pause()
      else if (e.code === 'KeyM') act.mute()
    }, options)
    addEventListener('keyup', e => this.free(e.code), options)
    addEventListener('blur', () => this.clear(), options)
    addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') act.touched() }, options)

    zone.addEventListener('pointerdown', e => {
      if (e.button) return
      e.preventDefault()
      try { zone.setPointerCapture(e.pointerId) } catch { /* It has already gone. */ }
      this.hold(`p${e.pointerId}`, this.under(e))
    }, options)
    // A thumb can slide from one half to the other.
    zone.addEventListener('pointermove', e => { const id = `p${e.pointerId}`, was = this.held.get(id), now = this.under(e); if (was && was !== now) this.hold(id, now) }, options)
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) zone.addEventListener(type, e => this.free(`p${e.pointerId}`), options)
    zone.addEventListener('contextmenu', e => e.preventDefault(), options)
  }
  private under(e: PointerEvent): Way { const box = this.zone.getBoundingClientRect(); return e.clientX - box.left < box.width / 2 ? 'left' : 'right' }
  private hold(source: string, way: Way) { this.held.delete(source); this.held.set(source, way); this.show() }
  private free(source: string) { if (this.held.delete(source)) this.show() }
  private show() { const way = this.pressed; this.marks.left.classList.toggle('held', way < 0); this.marks.right.classList.toggle('held', way > 0) }
  /** The newest press wins, so changing direction never waits for the other thumb to lift. */
  private get pressed() { const last = [...this.held.values()].at(-1); return last ? (last === 'left' ? -1 : 1) : 0 }
  /** -1 for left to 1 for right. */
  get side() { return this.pressed || (this.leaning ?? 0) }
  clear() { this.held.clear(); this.show(); if (this.leaning) this.leaning = 0 }

  private read = (e: DeviceOrientationEvent) => {
    if (e.beta === null || e.gamma === null) return
    const first = this.leaning === undefined
    this.leaning = tipped(lean(e.beta, e.gamma, screen.orientation?.angle ?? Number((window as { orientation?: number }).orientation ?? 0)))
    if (first) this.act.tilt(true)
  }
  /** Call this from a tap, because that's when iOS asks for permission. The first reading turns tilt on, so without a sensor it stays off. */
  async toggleTilt() {
    if (this.leaning !== undefined) { removeEventListener('deviceorientation', this.read); this.leaning = undefined; return this.act.tilt(false) }
    const D = window.DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> } | undefined
    if (D?.requestPermission && await D.requestPermission().catch(() => 'denied') !== 'granted') return
    addEventListener('deviceorientation', this.read, { signal: this.controller.signal })
  }
  dispose() { this.controller.abort() }
}
