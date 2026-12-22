import { clamp, lerp, mulberry32 } from './Noise.ts'

/** Leave at one side and you come back in at the other. This is half the width. */
export const HALF = 5
export const wrap = (x: number) => ((x + HALF) % (HALF * 2) + HALF * 2) % (HALF * 2) - HALF
/** How far it is from b to a, the short way round. Minus is to the left. */
export const apart = (a: number, b: number) => wrap(a - b)

export type Kind = 'ground' | 'cushion' | 'ruler' | 'loose'
export interface Mover { id: number; x: number; y: number; /** How far it goes each side of x, and how fast. */ swing: number; pace: number; phase: number }
export interface Step extends Mover { kind: Kind; half: number; /** A coiled spring in the middle, which bounces you higher. */ spring: boolean; gone: boolean }
export interface Moth extends Mover { gone: boolean }
export interface Button { id: number; x: number; y: number; gone: boolean }
export const at = (m: Mover, time: number) => m.swing ? m.x + m.swing * Math.sin(time * m.pace + m.phase) : m.x

export const PLACES = [{ from: 0, name: 'The Garden' }, { from: 60, name: 'The Washing Line' }, { from: 140, name: 'The Clouds' }, { from: 240, name: 'The Stars' }] as const
export const placeAt = (y: number) => PLACES.findLastIndex(p => y >= p.from || p.from === 0)
const HARDEST = 350

/** The tower: a function of its seed, built upwards in order and dropped from the bottom. */
export class World {
  steps: Step[] = []
  buttons: Button[] = []
  moths: Moth[] = []
  readonly seed: number
  private random: () => number
  private last: Step
  private id = 1
  private moth = 0
  private row = 0
  private treat = 0

  constructor(seed: number, from = 0) {
    this.seed = seed; this.random = mulberry32(seed)
    this.last = { id: 0, kind: 'ground', x: 0, y: from, half: from ? 1.6 : 99, swing: 0, pace: 0, phase: 0, spring: false, gone: false }
    if (from) this.last.kind = 'cushion'
    this.moth = Math.max(80, from + 8); this.treat = from + 5
    this.steps.push(this.last)
  }

  /** Builds up to this height. */
  fill(top: number) { while (this.last.y < top) this.grow() }
  drop(below: number) {
    const keep = (t: { y: number; gone: boolean }) => t.y > below && !t.gone
    if (this.steps[0] && !keep(this.steps[0]) || this.steps.some(s => s.gone)) this.steps = this.steps.filter(keep)
    this.buttons = this.buttons.filter(keep); this.moths = this.moths.filter(keep)
  }

  private grow() {
    const { random, last } = this, r = () => random()
    const y = last.y + lerp(1.5, 2.2, clamp(last.y / HARDEST, 0, 1)) + r() * 0.65, hard = clamp(y / HARDEST, 0, 1)
    // Tenths of a metre, so that the shapes can be shared.
    let half = Math.round((lerp(1.35, 0.85, hard) + r() * 0.25) * 10) / 10, kind: Kind = 'cushion', swing = 0
    const pick = r(), ruler = y > PLACES[1].from ? lerp(0.2, 0.36, hard) : 0, loose = y > PLACES[2].from && this.row < 2 ? lerp(0.16, 0.34, hard) : 0
    if (pick < ruler) { kind = 'ruler'; half = Math.min(1.2, half); swing = Math.min(1 + r() * 2.2, HALF - 0.6 - half) } else if (pick < ruler + loose) kind = 'loose'
    this.row = kind === 'loose' ? this.row + 1 : 0
    const side = HALF - 0.55 - half - swing, far = lerp(3.2, 4.8, hard)
    let x = (r() * 2 - 1) * side
    // Not too far from the last one, and never straight above it, or there is nothing to steer for.
    const off = apart(x, last.x), wanted = Math.sign(off || 1) * clamp(Math.abs(off), 1.1, far)
    x = clamp(wrap(last.x + wanted), -side, side)
    const step: Step = { id: this.id++, kind, x, y, half, swing, pace: swing ? lerp(0.9, 1.7, hard) * (0.85 + r() * 0.3) : 0, phase: r() * 6.28, spring: kind === 'cushion' && y > 15 && r() < 0.09, gone: false }
    this.steps.push(step)

    // A second way up, less often as you climb.
    if (r() < lerp(0.65, 0.12, hard)) {
      const w = 0.9, x2 = clamp(wrap(x + HALF + (r() - 0.5) * 2), -(HALF - 0.55 - w), HALF - 0.55 - w)
      if (Math.abs(apart(x2, x)) > half + swing + w + 0.5) this.steps.push({ id: this.id++, kind: 'cushion', x: x2, y: y + (r() - 0.5) * 0.8, half: w, swing: 0, pace: 0, phase: 0, spring: false, gone: false })
    }
    // Buttons, along the jump from one to the next.
    if (y > this.treat) {
      this.treat = y + 5 + r() * 7
      const count = 3 + Math.floor(r() * 3), way = apart(x, last.x)
      for (let i = 1; i <= count; i++) { const t = i / (count + 1); this.buttons.push({ id: this.id++, x: wrap(last.x + way * t), y: lerp(last.y, y, t) + 1.3 + Math.sin(t * Math.PI) * 1.3, gone: false }) }
    }
    if (y > this.moth) {
      this.moth = y + lerp(25, 11, hard) * (0.8 + r() * 0.6)
      const swing = 1.3 + r() * 1.2, room = HALF - 0.8 - swing
      this.moths.push({ id: this.id++, x: clamp(wrap(x + HALF), -room, room), y: y + 1.5 + r() * 0.8, swing, pace: lerp(0.8, 1.5, hard), phase: r() * 6.28, gone: false })
    }
    this.last = step
  }
}
