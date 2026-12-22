import { clamp } from './Noise.ts'
import { HALF, World, apart, at, placeAt, wrap } from './World.ts'
import type { Button, Moth, Step } from './World.ts'

export const STEP = 1 / 60
const G = 28
const rise = (height: number) => Math.sqrt(2 * G * height)
/** Metres and seconds. */
export const TUNE = {
  gravity: G, jump: rise(3.3), spring: rise(7.5), up: rise(14), fall: 22,
  speed: 9, push: 46, brake: 34,
  /** Half the width of the feet, and the ball that is its head. */
  foot: 0.38, head: { y: 2.2, r: 0.95 },
  /** The spring under the head: how fast it swings, how soon it settles, how hard a push throws it, and the most it can swing (radians) and still be steady. */
  wag: 10, settle: 0.3, throw: 0.8, steady: 0.2,
  /** Grows before it launches you. */
  full: 3,
  /** The picture's bottom edge stays this far below the highest point. */
  deep: 7.5, out: 3.2,
}
export type End = 'fell' | 'moth'
export type Event =
  | { type: 'bounce'; step: Step; steady: boolean; /** Higher than any landing before. */ fresh: boolean; spring: boolean; up: boolean; speed: number }
  | { type: 'button'; button: Button }
  | { type: 'moth'; moth: Moth; how: 'stomped' | 'knocked' | 'ate' }
  | { type: 'place'; index: number }
  | { type: 'end'; end: End }

export class Run {
  readonly world: World
  x = 0; y: number; vx = 0; vy = 0
  /** The head's lean to the right, in radians, and how fast that is changing. */
  sway = 0; swinging = 0
  bobble = 0
  time = 0
  peak: number
  floor: number
  buttons = 0; steady = 0; ups = 0
  end?: End
  private landed: number
  private place: number
  private tell: (event: Event) => void

  constructor(seed: number, tell: (event: Event) => void = () => {}, from = 0) {
    this.world = new World(seed, from); this.tell = tell
    this.y = this.peak = this.landed = from; this.floor = from - 2.6
    this.place = placeAt(from); this.vy = TUNE.jump
    this.world.fill(this.floor + 45)
  }
  /** How far the head will swing from here if it is left alone. */
  get wobble() { return Math.hypot(this.sway, this.swinging / TUNE.wag) }
  /** Too fast for a moth to stop. */
  get soaring() { return this.vy > TUNE.jump + 0.5 }
  get height() { return Math.max(0, this.peak) }

  /** One step. `side` is -1 for left to 1 for right. */
  step(side: number) {
    if (this.end) return
    const { world } = this, before = this.vx, rate = (side ? TUNE.push : TUNE.brake) * STEP
    this.time += STEP
    this.vx += clamp(clamp(side, -1, 1) * TUNE.speed - this.vx, -rate, rate)
    this.swinging += (-TUNE.wag * TUNE.wag * this.sway - 2 * TUNE.settle * TUNE.wag * this.swinging) * STEP - TUNE.throw * (this.vx - before)
    this.sway += this.swinging * STEP
    this.vy = Math.max(-TUNE.fall, this.vy - TUNE.gravity * STEP)
    const from = this.y
    this.x = wrap(this.x + this.vx * STEP); this.y += this.vy * STEP

    this.touch(from)
    if (this.end) return
    this.peak = Math.max(this.peak, this.y)
    this.floor = Math.max(this.floor, this.peak - TUNE.deep)
    const place = placeAt(this.peak)
    if (place > this.place) { this.place = place; this.tell({ type: 'place', index: place }) }
    world.fill(this.floor + 45); world.drop(this.floor - TUNE.out - 1)
    if (this.y < this.floor - TUNE.out) this.finish('fell')
  }

  private touch(from: number) {
    const { world, time } = this
    if (this.vy < 0) {
      let under: Step | undefined
      // What has left the picture is no longer there to land on.
      for (const s of world.steps) if (!s.gone && s.y >= this.floor && from >= s.y && this.y <= s.y && (!under || s.y > under.y) && (s.kind === 'ground' || Math.abs(apart(this.x, at(s, time))) < s.half + TUNE.foot)) under = s
      if (under) this.land(under)
    }
    for (const b of world.buttons) {
      if (b.gone) continue
      const dx = apart(b.x, this.x), up = b.y - this.y
      // The head sweeps up most of them.
      if (Math.hypot(dx - this.sway * 0.8, up - TUNE.head.y) < TUNE.head.r + 0.35 || (Math.abs(dx) < 0.75 && up > -0.3 && up < 1.2)) { b.gone = true; this.buttons++; this.tell({ type: 'button', button: b }) }
    }
    for (const m of world.moths) {
      if (m.gone) continue
      const dx = apart(at(m, time), this.x), up = m.y - this.y
      const over = this.vy < 0 && Math.abs(dx) < 0.95 && up < 0.35 && up > -0.5
      if (!over && Math.hypot(dx - this.sway * 0.8, up - TUNE.head.y) > TUNE.head.r + 0.28 && Math.hypot(dx, up - 0.6) > 0.75) continue
      m.gone = true
      if (this.soaring) this.tell({ type: 'moth', moth: m, how: 'knocked' })
      else if (over) { this.vy = TUNE.jump; this.tell({ type: 'moth', moth: m, how: 'stomped' }) }
      else if (this.bobble) { this.bobble = 0; this.vy = Math.min(this.vy, 0); this.tell({ type: 'moth', moth: m, how: 'ate' }) }
      else return this.finish('moth')
    }
  }
  private land(step: Step) {
    const speed = -this.vy, fresh = step.y > this.landed + 0.01, steady = this.wobble < TUNE.steady
    const spring = step.spring && Math.abs(apart(this.x, step.x)) < 0.9
    this.y = step.y; this.vy = spring ? TUNE.spring : TUNE.jump
    if (step.kind === 'loose') step.gone = true
    let up = false
    if (fresh) {
      this.landed = step.y
      if (steady) { this.bobble++; this.steady++ }
      if (this.bobble >= TUNE.full) { up = true; this.bobble = 0; this.ups++; this.vy = TUNE.up }
    }
    this.tell({ type: 'bounce', step, steady, fresh, spring, up, speed })
  }
  private finish(end: End) { this.end = end; this.tell({ type: 'end', end }) }
}
export { HALF }
