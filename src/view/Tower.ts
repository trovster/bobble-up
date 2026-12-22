import { BoxGeometry, CanvasTexture, CylinderGeometry, Group, Mesh, PlaneGeometry, SRGBColorSpace } from 'three'
import type { MeshStandardMaterial, Object3D } from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { clamp, hash } from '../sim/Noise.ts'
import type { Run } from '../sim/Run.ts'
import { HALF, apart, at, placeAt } from '../sim/World.ts'
import type { Button, Moth, Step } from '../sim/World.ts'
import { plain, sew } from './Fabric.ts'
import { Maker, ball, cloth, cord, cut, drape, hard, hem, lathe, seam, stuff } from './Props.ts'

/** The front of every step is just behind the doll's toes, so its head always passes in front. */
const THICK = 0.52, DEEP = 1.5, FRONT = 0.25
/** The cushions of each place. The piping is the next one along. */
const CUSHIONS = [
  ['#f0397a', '#ffc531', '#27a99c', '#ff7a3c'], ['#ff7a3c', '#fff0d0', '#e8437a', '#ffc531'],
  ['#5c6fc9', '#27a99c', '#fff0d0', '#8d58c4'], ['#ffc531', '#f0397a', '#5fc6bd', '#ff8a4c'],
] as const
const LOOSE = ['#ffffff', '#ffffff', '#c9f0ea', '#ffd0dc']
const BUTTONS = ['#ffc531', '#f0397a', '#35b8ab', '#ff7a3c', '#ffffff']
const TAPE = 0.94

const made = new Map<string, Group>()
const once = (key: string, make: () => Group) => { if (!made.has(key)) made.set(key, make()); return made.get(key)!.clone() }

/** A stuffed cushion, piped round the middle and stitched along the front. */
const cushion = (half: number, color: string, trim: string) => once(`c${half}${color}`, () => {
  const w = half * 2, y = -THICK / 2, r = 0.3, x = half - r, z = DEEP / 2 - r
  const pad = stuff(new RoundedBoxGeometry(w, THICK, DEEP, 6, 0.24), 0.018, 3).translate(0, y, 0)
  const corner = (cx: number, cz: number, from: number) => [0, 1, 2, 3].map(i => { const a = from + (i / 3) * Math.PI / 2; return [cx + Math.cos(a) * r, y, cz + Math.sin(a) * r] as [number, number, number] })
  const loop = [...corner(x, z, 0), ...corner(-x, z, Math.PI / 2), ...corner(-x, -z, Math.PI), ...corner(x, -z, Math.PI * 1.5)]
  return new Maker().add(cloth('felt', color), drape(pad, 1.6)).add(cloth('cord', trim, 1), cord(loop, 0.055, true, 90))
    .add(cloth('felt', '#fff6e4', 2), seam([[-half + 0.28, -0.115, DEEP / 2 - 0.02], [half - 0.28, -0.115, DEEP / 2 - 0.02]], 0.24, 0.026)).build()
})
/** Knitting that nobody finished: holes, and ends hanging down. */
const loose = (half: number, color: string) => once(`l${half}${color}`, () => {
  const wool = cloth('knit', color, 1, 0.22), y = -0.14, maker = new Maker().add(wool, drape(stuff(new RoundedBoxGeometry(half * 2, 0.36, 1.2, 4, 0.17), 0.03, 4).translate(0, y, 0), 1.5))
  for (let i = 0; i < 6; i++) {
    const x = -half + 0.2 + (i / 5) * (half * 2 - 0.4), long = 0.35 + 0.6 * hash(i, Math.round(half * 10), 3)
    maker.add(cloth('cord', color, 1, 0.22), cord([[x, y - 0.08, 0.5], [x + 0.08, y - 0.2 - long * 0.4, 0.56], [x - 0.09, y - 0.2 - long * 0.75, 0.5], [x + 0.05, y - 0.2 - long, 0.54]], 0.032))
  }
  return maker.build()
})
let marks: MeshStandardMaterial | undefined
/** A wooden ruler, threaded onto a string. */
const ruler = (half: number) => once(`r${half}`, () => {
  marks ??= plain('#fff', { map: painted(1024, 128, (c, w, h) => {
    c.fillStyle = '#eebb58'; c.fillRect(0, 0, w, h)
    for (let i = 0; i < 60; i++) { c.fillStyle = `rgba(${i % 3 ? '120,70,20' : '255,235,170'},${0.05 + 0.06 * hash(i, 1, 5)})`; c.fillRect(0, hash(i, 2, 5) * h, w, 1 + hash(i, 3, 5) * 3) }
    c.fillStyle = '#3a2414'
    for (let i = 0; i <= 60; i++) c.fillRect(i * w / 60 - 2, 0, 4, i % 10 === 0 ? 62 : i % 5 === 0 ? 46 : 30)
    c.font = '700 54px Grandstander Variable, sans-serif'; c.textAlign = 'center'
    for (let i = 1; i < 6; i++) c.fillText(String(i), i * w / 6, 116)
  }) })
  const wood = cloth('wood', '#eebb58', 1), group = new Group(), box = new Mesh(new RoundedBoxGeometry(half * 2, 0.36, 1.2, 3, 0.07).translate(0, -0.18, 0), [wood, wood, wood, wood, marks, wood])
  box.castShadow = box.receiveShadow = true; box.frustumCulled = false
  group.add(box)
  return group
})
/** A mattress spring with a red cap, like the one under the doll's head. The coil is 1 m tall, to be scaled. */
const spring = () => once('spring', () => {
  const group = new Group()
  group.add(new Maker().add(hard('#d3d9e0', 0.22, 0.9), cord(Array.from({ length: 49 }, (_, i) => { const a = i / 12 * Math.PI * 2; return [Math.cos(a) * 0.36, i / 48, Math.sin(a) * 0.36] as [number, number, number] }), 0.05, false, 160)).build(),
    new Maker().add(hard('#d8303f', 0.22), lathe([[0, -0.06], [0.5, -0.06], [0.54, 0], [0.5, 0.07], [0, 0.1]], 30)).add(cloth('felt', '#fff3dc', 2), hem(0.4, 0.09, 12, 0.13, 0.026, true)).build())
  return group
})
/** How tall it stands. */
const SPRUNG = 0.62

/** Four holes, a rim, and thread through the middle. */
const button = (color: string) => once(`b${color}`, () => new Maker()
  .add(hard(color, 0.25), lathe([[0, -0.04], [0.3, -0.04], [0.34, 0], [0.33, 0.06], [0.27, 0.07], [0.24, 0.04], [0, 0.04]], 26).rotateX(Math.PI / 2))
  .add(hard('#3a2440', 0.8), ...[[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([x, y]) => new CylinderGeometry(0.04, 0.04, 0.11, 10).rotateX(Math.PI / 2).translate(x! * 0.085, y! * 0.085, 0))).build())

function moth() {
  const root = new Group(), fur = cloth('felt', '#9a8270', 3)
  root.add(new Maker().add(fur, stuff(ball(0.3, 24).scale(0.85, 1.25, 0.8), 0.02, 9, 0.015)).add(cloth('felt', '#efe0c4', 2), stuff(ball(0.25, 20).scale(1.15, 0.6, 1), 0.02, 9, 0.02).translate(0, 0.17, 0.03))
    .add(hard('#ffffff', 0.3), ...[-1, 1].map(s => ball(0.12, 16).translate(s * 0.12, 0.34, 0.22))).add(hard('#1c1730', 0.2), ...[-1, 1].map(s => ball(0.055, 12).translate(s * 0.1, 0.33, 0.325)))
    .add(fur, ...[-1, 1].map(s => new BoxGeometry(0.2, 0.05, 0.06).rotateZ(s * 0.45).translate(s * 0.13, 0.47, 0.28)))
    .add(cloth('felt', '#5d4a40', 2), ...[-1, 1].map(s => cord([[s * 0.06, 0.42, 0.1], [s * 0.16, 0.62, 0.12], [s * 0.34, 0.72, 0.12]], 0.022)), ...[-1, 1].map(s => ball(0.045, 8).translate(s * 0.35, 0.725, 0.12)))
    .add(hard('#ffffff', 0.3), ...[-1, 1].map(s => cut([[-0.035, 0], [0.035, 0], [0, -0.1]], 0.03, 0.005).translate(s * 0.05, 0.2, 0.3))).build())
  for (const s of [-1, 1]) {
    const wing = new Group(), side = (points: [number, number][]) => points.map(([x, y]) => [x * s, y] as [number, number])
    wing.add(new Maker().add(cloth('felt', '#c9b196', 1), cut(side([[0, 0.1], [0.35, 0.5], [0.82, 0.62], [0.95, 0.38], [0.72, 0.02], [0, -0.02]]), 0.08, 0.03)).add(cloth('felt', '#b0937a', 1), cut(side([[0, 0.02], [0.62, -0.02], [0.66, -0.3], [0.4, -0.5], [0.1, -0.25]]), 0.08, 0.03).translate(0, 0, -0.04))
      .add(cloth('felt', '#fff3dc', 2), seam([[s * 0.12, 0.13, 0.05], [s * 0.42, 0.42, 0.05], [s * 0.8, 0.5, 0.05]], 0.13, 0.018)).add(cloth('felt', '#e8563f', 2), ball(0.1, 14).scale(1, 1, 0.35).translate(s * 0.68, 0.33, 0.04)).build())
    wing.position.set(s * 0.14, 0.02, -0.04); root.add(wing)
  }
  return root
}

function painted(w: number, h: number, draw: (c: CanvasRenderingContext2D, w: number, h: number) => void) {
  const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h
  draw(canvas.getContext('2d')!, w, h)
  const map = new CanvasTexture(canvas); map.colorSpace = SRGBColorSpace; map.anisotropy = 8
  return map
}

interface Item { root: Group; /** What slides along, for a ruler. */ moves: Object3D; dip: number; dipping: number; spring?: Object3D; press: number }
interface Stray { root: Object3D; vx: number; vy: number; fall: number; spin: number; age: number; wings?: Object3D[] }

/** Everything you can touch, and the tape measures at the sides. */
export class Tower {
  readonly root = new Group()
  private run: Run
  private from: number
  private items = new Map<number, Item>()
  private buttons = new Map<number, Group>()
  private moths = new Map<number, Group>()
  private strays: Stray[] = []
  private tapes = new Map<number, { root: Group; free: () => void }>()
  private best = new Group()

  constructor(run: Run, from: number, best: number) {
    this.run = run; this.from = from
    if (best > 8) {
      // Where the best climb so far ended.
      const gold = cloth('felt', '#ffc531', 2, 0.25)
      this.best.add(sew(Array.from({ length: 14 }, (_, i) => ({ x: -4.35 + i * 0.67, y: 0, z: -1.1, angle: 0.05 * Math.sin(i * 5), length: 0.42 })), gold, 0.7))
      this.best.add(new Maker().add(cloth('felt', '#ffc531', 0.7, 0.1), cut([[-4.6, 0.42], [-3.3, 0], [-4.6, -0.42]], 0.1, 0.03).translate(0, 0, 1.45)).add(cloth('felt', '#fff6e4', 2), seam([[-4.5, 0.26, 1.52], [-3.65, 0, 1.52], [-4.5, -0.26, 1.52]], 0.2, 0.024)).build())
      this.best.position.y = best; this.root.add(this.best)
    }
  }

  private make(s: Step): Item {
    const root = new Group(), set = CUSHIONS[placeAt(s.y)]!, i = s.id % set.length
    let moves: Object3D = root, coil: Object3D | undefined
    if (s.kind === 'ruler') {
      const reach = s.swing + s.half + 0.12, string = new Mesh(STRING, hard('#fff3dc', 0.9)); string.scale.x = reach * 2; string.position.set(0, -0.18, 0); string.frustumCulled = false
      root.add(string)
      for (const side of [-1, 1]) { const bead = new Mesh(BEAD, hard(set[i]!, 0.3)); bead.position.set(side * reach, -0.18, 0); bead.castShadow = true; root.add(bead) }
      moves = ruler(s.half); root.add(moves); root.position.set(s.x, s.y, FRONT - 0.6)
    } else { root.add(s.kind === 'loose' ? loose(s.half, this.wool(s)) : cushion(s.half, set[i]!, set[(i + 1) % set.length]!)); root.position.set(s.x, s.y, FRONT - (s.kind === 'loose' ? 0.6 : DEEP / 2)) }
    if (s.spring) { coil = spring(); coil.position.z = 0.1; root.add(coil) }
    this.root.add(root)
    return { root, moves, dip: 0, dipping: 0, spring: coil, press: 0 }
  }
  wool(s: Step) { return LOOSE[placeAt(s.y)]! }

  landed(s: Step, strength: number, sprung: boolean) { const item = this.items.get(s.id); if (item) { item.dipping = -4.2 * strength; if (sprung) item.press = 1 } }
  /** A moth leaves: knocked away, squashed, or full up. */
  shoo(m: Moth, how: 'stomped' | 'knocked' | 'ate') {
    const root = this.moths.get(m.id); if (!root) return
    this.moths.delete(m.id)
    const away = Math.sign(root.position.x - this.run.x) || 1
    this.strays.push({ root, age: 0, wings: how === 'ate' ? root.children.slice(1) : undefined, ...(how === 'ate' ? { vx: away * 5, vy: 5, fall: -6, spin: 0 } : how === 'knocked' ? { vx: away * 11, vy: 9, fall: 26, spin: -away * 13 } : { vx: 0, vy: -3, fall: 24, spin: away * 5 }) })
    if (how === 'stomped') root.scale.y = 0.45
  }

  /** `low` and `high` are the edges of the picture, and `settled` is the time since it began. */
  update(o: { time: number; dt: number; low: number; high: number; settled: number; calm: boolean }) {
    const { run } = this, { world } = run, { time, dt, low, high } = o, seen = (y: number) => y > low - 2 && y < high + 2
    const keep = <T extends { id: number; y: number; gone: boolean }>(all: T[], shown: Map<number, Group>, make: (t: T) => Group, place: (g: Group, t: T) => void) => {
      const live = new Set<number>()
      for (const t of all) { if (t.gone || !seen(t.y)) continue; live.add(t.id); let g = shown.get(t.id); if (!g) { g = make(t); shown.set(t.id, g); this.root.add(g) } place(g, t) }
      for (const [id, g] of shown) if (!live.has(id)) { this.root.remove(g); shown.delete(id) }
    }
    const live = new Set<number>()
    for (const s of world.steps) {
      if (s.kind === 'ground' || s.gone || !seen(s.y)) continue
      live.add(s.id)
      let item = this.items.get(s.id)
      if (!item) this.items.set(s.id, item = this.make(s))
      item.dipping += (-item.dip * 240 - item.dipping * 11) * dt; item.dip += item.dipping * dt; item.press = Math.max(0, item.press - dt * 3.4)
      if (s.kind === 'ruler') { item.moves.position.x = at(s, time) - s.x; item.moves.position.y = item.dip * 0.6; item.moves.rotation.z = clamp(-s.swing * s.pace * Math.cos(time * s.pace + s.phase) * 0.02, -0.08, 0.08) } else item.root.position.y = s.y + item.dip
      // They pop up one after another as a climb begins.
      const t = clamp((o.settled - 0.15 - (s.y - this.from) * 0.035) / 0.35, 0, 1), pop = o.calm ? 1 : t === 1 ? 1 : 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2
      item.root.scale.set(pop, pop * (1 + item.dip * 0.9), pop); item.root.visible = pop > 0.01
      if (item.spring) {
        // The feet push it down, and it wobbles once they have gone.
        const over = run.y - s.y, under = over >= 0 && (run.vy < 0 || item.press > 0.5) && Math.abs(apart(run.x, s.x)) < 0.9, tall = SPRUNG * (1 + 0.6 * Math.sin(item.press * 16) * item.press), h = Math.max(0.08, under ? Math.min(tall, over) : tall)
        item.spring.children[0]!.scale.y = h; item.spring.children[1]!.position.y = h
      }
    }
    for (const [id, item] of this.items) if (!live.has(id)) { this.root.remove(item.root); this.items.delete(id) }

    keep<Button>(world.buttons, this.buttons, b => button(BUTTONS[b.id % BUTTONS.length]!), (g, b) => { g.position.set(b.x, b.y + (o.calm ? 0 : 0.07 * Math.sin(time * 3 + b.id)), 0.5); g.rotation.y = o.calm ? 0.3 : 0.75 * Math.sin(time * 2.2 + b.id * 0.6); g.visible = o.settled > 0.5 })
    keep<Moth>(world.moths, this.moths, moth, (g, m) => {
      const x = at(m, time), way = Math.cos(time * m.pace + m.phase)
      g.position.set(x, m.y + 0.12 * Math.sin(time * 5 + m.id), 0.5); g.rotation.set(0, way * 0.5, -way * 0.18); this.flap(g.children.slice(1), time * 19 + m.id)
    })
    this.strays = this.strays.filter(s => {
      s.age += dt; s.vy -= s.fall * dt
      s.root.position.x += s.vx * dt; s.root.position.y += s.vy * dt; s.root.position.z += dt * 2; s.root.rotation.z += s.spin * dt
      if (s.wings) this.flap(s.wings, time * 30)
      if (s.age < 1.6) return true
      this.root.remove(s.root); return false
    })

    // Ten metres of tape at a time.
    const wanted = new Set<number>()
    for (let i = Math.floor(low / 10); i * 10 < high; i++) { if (i < 0) continue; wanted.add(i); if (!this.tapes.has(i)) { const tape = this.tape(i); this.tapes.set(i, tape); this.root.add(tape.root) } }
    for (const [i, tape] of this.tapes) if (!wanted.has(i)) { this.root.remove(tape.root); tape.free(); this.tapes.delete(i) }
  }
  private flap(wings: Object3D[], t: number) { wings.forEach((w, i) => { w.rotation.y = (i ? 1 : -1) * (0.25 + 0.85 * Math.sin(t)) }) }

  private tape(i: number) {
    const root = new Group(), map = painted(128, 1360, (c, w, h) => {
      const m = h / 10
      c.fillStyle = '#ffd04e'; c.fillRect(0, 0, w, h)
      for (let n = 0; n < 160; n++) { c.fillStyle = `rgb(150 90 0 / ${0.03 + 0.05 * hash(n, i, 2)})`; c.fillRect(0, hash(n, 3, 9) * h, w, 1.5) }
      c.fillStyle = '#e0a020'; c.fillRect(0, 0, 3, h); c.fillRect(w - 3, 0, 3, h)
      c.textAlign = 'center'; c.textBaseline = 'middle'
      for (let q = 0; q < 40; q++) { const y = h - q * m / 4, whole = q % 4 === 0; c.fillStyle = q % 20 ? '#3a2a4a' : '#d8303f'; const long = whole ? 34 : q % 2 ? 14 : 22; for (const top of q ? [y] : [y, 0]) { c.fillRect(0, top - 2.5, long, 5); c.fillRect(w - long, top - 2.5, long, 5) } }
      // The numbers sit just above their marks.
      for (const n of [0, 5]) { c.fillStyle = '#d8303f'; const text = String(i * 10 + n); c.font = `800 ${text.length > 2 ? 46 : 58}px Grandstander Variable, sans-serif`; if (i || n) c.fillText(text, w / 2, h - n * m - 44) }
      c.fillStyle = '#3a2a4a'; c.font = '700 32px Grandstander Variable, sans-serif'
      for (let n = 1; n < 10; n++) if (n !== 5) c.fillText(String(i * 10 + n), w / 2, h - n * m - 28)
    }), material = plain('#ffffff', { map, roughness: 0.55 })
    for (const side of [-1, 1]) {
      const strip = new Mesh(STRIP, material); strip.position.set(side * HALF, i * 10 + 5, 1.35); strip.receiveShadow = true; strip.frustumCulled = false; root.add(strip)
      if (!i) { const end = new Mesh(new BoxGeometry(TAPE + 0.06, 0.4, 0.08), hard('#d3d9e0', 0.25, 0.9)); end.position.set(side * HALF, 0.1, 1.38); end.castShadow = true; root.add(end) }
    }
    return { root, free: () => { map.dispose(); material.dispose() } }
  }
  dispose() { for (const t of this.tapes.values()) t.free(); this.root.clear() }
}
const STRING = new CylinderGeometry(0.035, 0.035, 1, 6).rotateZ(Math.PI / 2), BEAD = ball(0.17, 16), STRIP = new PlaneGeometry(TAPE, 10)
