import { BufferAttribute, BufferGeometry, Color, CylinderGeometry, Group, Mesh } from 'three'
import type { MeshStandardMaterial, Object3D } from 'three'
import { clamp, hash, lerp, smooth } from '../sim/Noise.ts'
import { PLACES } from '../sim/World.ts'
import { fabric, plain, sew } from './Fabric.ts'
import type { Kind, Stitch } from './Fabric.ts'
import { hard, prop } from './Props.ts'
import type { PropName } from './Props.ts'
import { FAR } from './Stage.ts'
import type { Stage } from './Stage.ts'

const TAU = Math.PI * 2
/** Each place: the sky at the bottom and the top of the picture, the lamp, and what fills the shadows. */
const LIGHT = [
  { low: '#cfd6ae', high: '#3f8790', key: '#ffe7c0', power: 3.3, above: '#a9d2dc', below: '#5a5a34', fill: 1.05 },
  { low: '#c4e6e6', high: '#3b87bd', key: '#fff0d2', power: 3.3, above: '#b9dcf2', below: '#6d7a86', fill: 1.15 },
  { low: '#ffcf9a', high: '#b0628a', key: '#ffd9ac', power: 3.2, above: '#f7b7b0', below: '#8a4a6a', fill: 1.1 },
  { low: '#4a4a8f', high: '#10163b', key: '#ffeccb', power: 3, above: '#8f9be0', below: '#33305c', fill: 1.15 },
]
/** What hangs in the air: out of focus behind, and sharp at the sides of a wide screen. */
const THINGS: { far: PropName[]; near: PropName[] }[] = [
  { far: ['cloud', 'cloud', 'cloud'], near: ['cloud', 'kite'] },
  { far: ['cloud', 'cloud'], near: ['kite', 'cloud'] },
  { far: ['cloud', 'cloud', 'balloon'], near: ['balloon', 'cloud', 'kite'] },
  { far: ['star', 'patch', 'star', 'patch', 'moon'], near: ['patch', 'star', 'star', 'moon'] },
]
const TINT: (string | undefined)[] = [undefined, undefined, '#ffe3d3', undefined]
const SIZE: Record<string, number> = { cloud: 1.15, balloon: 1.1, kite: 1, star: 0.9, patch: 0.85, moon: 1 }

interface Layer { z: number; y: number; waves: [number, number, number][]; fabric: Kind; color: string; scale: number; stitch?: string; far?: boolean; props?: { names: PropName[]; every: number; size?: number; back?: number } }
const LAND: Layer[] = [
  { z: 4, y: 0, waves: [], fabric: 'felt', color: '#7fae3c', scale: 7, stitch: '#f2ecc4', props: { names: ['bush', 'toadstool', 'tree_pom', 'bush', 'tree_fir'], every: 5.5, back: 7.5 } },
  { z: 4.9, y: -1.5, waves: [[0.35, 13, 1], [0.2, 6, 0]], fabric: 'felt', color: '#4c7f33', scale: 7, stitch: '#cfdc8e' },
  { z: -13, y: 1.6, waves: [[1.6, 40, 0.6], [0.6, 17, 2]], fabric: 'felt', color: '#d6a63a', scale: 10, stitch: '#fff3cd', props: { names: ['tree_fir', 'tree_pom', 'tree_pom'], every: 12, size: 1.1, back: 3 } },
  { z: -30, y: 5, waves: [[2.6, 61, 2], [1, 27, 0]], fabric: 'felt', color: '#5c9450', scale: 15, stitch: '#dcebb4', far: true, props: { names: ['tree_fir'], every: 17, size: 1.6, back: 3 } },
  { z: -55, y: 9, waves: [[3.5, 98, 4], [1.4, 45, 1]], fabric: 'cord', color: '#4b8ea6', scale: 24, far: true },
]
const rise = (l: Layer, x: number) => l.waves.reduce((y, [h, length, start]) => y + h * Math.sin((x / length) * TAU + start), l.y)
/** The rounded edge of a sheet of fabric, from the back over the top and down the front: how far back, how far down, and which way it faces. */
const EDGE = [[14, 0, 0], [0.8, 0, 0], [0.45, 0.05, 0.35], [0.15, 0.25, 0.8], [0, 0.6, 1.4], [0, 1.4, Math.PI / 2], [0, 24, Math.PI / 2]] as const
function sheet(l: Layer, reach: number) {
  const steps = Math.ceil(reach * 2 / 1.25), rows = EDGE.length, position: number[] = [], normal: number[] = [], uv: number[] = [], index: number[] = []
  for (let i = 0; i <= steps; i++) {
    const x = lerp(-reach, reach, i / steps), y = rise(l, x), slope = (rise(l, x + 0.1) - rise(l, x - 0.1)) / 0.2
    let along = 0
    EDGE.forEach(([back, down, face], r) => {
      if (r) along += Math.hypot(EDGE[r - 1]![0] - back, EDGE[r - 1]![1] - down)
      const ny = Math.cos(face), nz = Math.sin(face), n = Math.hypot(slope * ny, ny, nz)
      position.push(x, y - down, l.z - back); normal.push(-slope * ny / n, ny / n, nz / n); uv.push(x / l.scale, -along / l.scale)
    })
    if (i) for (let r = 1; r < rows; r++) { const a = (i - 1) * rows + r - 1, b = i * rows + r - 1; index.push(a, a + 1, b, b, a + 1, b + 1) }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3)); g.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2))
  g.setIndex(index)
  return g
}
const blurred = (o: Object3D) => o.traverse(c => c.layers.set(FAR))

interface Piece { root: Group; sways: { it: Object3D; phase: number; much: number; x: number; drift: number }[] }
/** The garden at the bottom, and whatever is in the sky at each height. */
export class Scenery {
  readonly root = new Group()
  private ground = new Group()
  private pieces = new Map<string, Piece>()
  private low = new Color(); private high = new Color(); private tint = new Color()

  constructor() {
    LAND.forEach((l, n) => {
      const reach = l.far ? 90 : 52, mesh = new Mesh(sheet(l, reach), fabric(l.fabric, l.color)), part = new Group()
      mesh.receiveShadow = !l.far; mesh.castShadow = n > 0 && !l.far; mesh.frustumCulled = false; part.add(mesh)
      if (l.stitch) {
        const every = l.far ? 2.6 : 1.5, stitches: Stitch[] = []
        for (let x = -reach, i = 0; x < reach; x += every, i++) { const dy = rise(l, x + 0.3) - rise(l, x - 0.3); stitches.push({ x, y: rise(l, x) - (l.far ? 1.3 : 0.75), z: l.z + 0.03, angle: Math.atan2(dy, 0.6) + 0.16 * (hash(i, n, 4) - 0.5), length: l.far ? 1.5 : 0.8 }) }
        part.add(sew(stitches, plain(l.stitch, { roughness: 0.9 }), l.far ? 1.7 : 1))
      }
      if (l.props) for (let c = Math.ceil(-reach / l.props.every); c * l.props.every < reach; c++) {
        const { names, every, size = 1, back = 2 } = l.props, rnd = (k: number) => hash(c * 7 + k, n * 31, 11), x = c * every + (rnd(1) - 0.5) * every * 0.6
        // Nothing right behind where the doll stands.
        if (n < 3 && Math.abs(x) < 3.6) continue
        const thing = prop(names[Math.floor(rnd(3) * names.length)]!), k = size * (0.6 + 0.35 * rnd(4))
        thing.scale.set(rnd(5) < 0.5 ? k : -k, k, k); thing.position.set(x, rise(l, x) - 0.12, l.z - back - rnd(6) * 2); part.add(thing)
      }
      if (l.far) blurred(part)
      this.ground.add(part)
    })
    this.root.add(this.ground)
  }

  /** `y` is the middle of the picture, `d` how far away the camera is, and `slope` how much it sees up and down for each metre of distance. */
  update(o: { y: number; d: number; slope: number; aspect: number; time: number; calm: boolean }) {
    const { y, d, slope, aspect, time } = o, wanted = new Set<string>()
    this.ground.visible = y - (d + 55) * slope < 16
    const lane = (name: string, z: number, every: number, make: (i: number, at: number, reach: number) => Piece | undefined) => {
      const tall = (d - z) * slope + 5, wide = Math.ceil(((d - z) * slope * aspect + 4) / 8) * 8
      for (let i = Math.max(1, Math.floor((y - tall) / every)); i * every < y + tall; i++) {
        const key = `${name}${i}:${wide}`
        wanted.add(key)
        if (this.pieces.has(key)) continue
        const piece = make(i, i * every, wide) ?? { root: new Group(), sways: [] }
        this.pieces.set(key, piece); this.root.add(piece.root)
      }
    }
    lane('far', -30, 6, (i, h, reach) => this.scatter(i, h, reach, true))
    lane('near', -5, 6.5, (i, h, reach) => this.scatter(i + 500, h, reach, false))
    lane('line', -22, 9.5, (i, h, reach) => h > PLACES[1].from + 2 && h < PLACES[2].from + 4 ? this.washing(i, h, reach) : undefined)
    for (const [key, piece] of this.pieces) {
      if (!wanted.has(key)) { this.root.remove(piece.root); this.pieces.delete(key) }
      else if (!o.calm) for (const s of piece.sways) { s.it.rotation.z = s.much * Math.sin(time * 1.1 + s.phase); s.it.position.x = s.x + s.drift * Math.sin(time * 0.13 + s.phase) }
    }
  }
  private scatter(i: number, h: number, reach: number, far: boolean): Piece {
    const root = new Group(), sways: Piece['sways'] = []
    const place = PLACES.findLastIndex(p => h >= p.from), names = THINGS[place]![far ? 'far' : 'near'], starry = place === 3
    if (h < (far ? 16 : 9)) return { root, sways }
    // One for each stretch of sky, so wide screens get more. The near ones keep clear of the tower.
    const gap = far ? (starry ? 8 : 15) : 11
    for (let c = Math.ceil(-reach / gap); c * gap <= reach; c++) {
      const r = (n: number) => hash(i * 31 + c * 7 + n, 311, 9), x = c * gap + (r(1) - 0.5) * gap * 0.8
      if (r(2) < (starry ? 0.2 : 0.35) || (!far && Math.abs(x) < 8.4)) continue
      const name = names[Math.floor(r(3) * names.length)]!
      if (name === 'moon' && (r(9) < 0.6)) continue
      const thing = prop(name, name === 'cloud' ? TINT[place] : undefined), k = SIZE[name]! * (0.75 + 0.6 * r(4)) * (far ? 1.55 : 0.85)
      thing.scale.setScalar(k); thing.position.set(x, h + (r(5) - 0.5) * 5, far ? -26 - r(6) * 14 : -3 - r(6) * 4); thing.rotation.y = (r(7) - 0.5) * 0.6
      root.add(thing); sways.push({ it: thing, phase: r(8) * TAU, much: name === 'cloud' || name === 'moon' ? 0.02 : 0.09, x, drift: starry ? 0 : 1.4 })
    }
    if (far) blurred(root)
    return { root, sways }
  }
  /** A line of washing, from one side of the picture to the other. */
  private washing(i: number, h: number, reach: number): Piece {
    const root = new Group(), sways: Piece['sways'] = [], span = 26, shift = hash(i, 5, 5) * span, names: PropName[] = ['sock', 'shirt', 'hanky', 'sock', 'shirt']
    const sag = (x: number) => h - 1.5 * Math.sin((((x + shift) % span + span) % span) / span * Math.PI)
    for (let x = -reach; x < reach; x += 2) { const dy = sag(x + 2) - sag(x), rope = new Mesh(ROPE, hard('#fff3dc', 0.9)); rope.position.set(x + 1, (sag(x) + sag(x + 2)) / 2, -22); rope.rotation.z = Math.atan2(dy, 2); rope.scale.x = Math.hypot(2, dy); root.add(rope) }
    for (let c = Math.ceil(-reach / 4.2); c * 4.2 < reach; c++) {
      const r = (n: number) => hash(i * 13 + c * 5 + n, 77, 3), x = c * 4.2 + (r(1) - 0.5) * 0.8
      if (r(2) < 0.12) continue
      const hang = new Group(), thing = prop(names[Math.floor(r(3) * names.length)]!, undefined), k = 1.35
      thing.scale.set(r(4) < 0.5 ? k : -k, k, k); hang.add(thing)
      for (const side of [-0.45, 0.45]) { const peg = prop('peg'); peg.position.set(side, 0.05, 0.2); peg.scale.setScalar(1.3); hang.add(peg) }
      hang.position.set(x, sag(x), -22); root.add(hang); sways.push({ it: hang, phase: r(6) * TAU, much: 0.09, x, drift: 0 })
    }
    blurred(root)
    return { root, sways }
  }

  /** The sky and the lamp for this height. Each place blends into the next. */
  light(stage: Stage, height: number) {
    let i = PLACES.findLastIndex(p => height >= p.from - 12); i = Math.max(0, i)
    const a = LIGHT[Math.max(0, i - 1)]!, b = LIGHT[i]!, t = i ? smooth(PLACES[i]!.from - 12, PLACES[i]!.from + 14, height) : 1
    const mix = (to: Color, from: string, end: string) => to.set(from).lerp(this.tint.set(end), t)
    mix(this.low, a.low, b.low); mix(this.high, a.high, b.high); stage.sky.low.copy(this.low); stage.sky.high.copy(this.high)
    mix(stage.key.color, a.key, b.key); stage.key.intensity = lerp(a.power, b.power, clamp(t, 0, 1))
    mix(stage.fill.color, a.above, b.above); mix(stage.fill.groundColor, a.below, b.below); stage.fill.intensity = lerp(a.fill, b.fill, t)
  }
  dispose() { this.ground.traverse(o => { if (o instanceof Mesh && o.geometry.type === 'BufferGeometry') { o.geometry.dispose(); (o.material as MeshStandardMaterial).dispose?.() } }) }
}
const ROPE = new CylinderGeometry(0.05, 0.05, 1, 5).rotateZ(Math.PI / 2)
