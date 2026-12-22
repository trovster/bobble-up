import { BoxGeometry, CapsuleGeometry, Color, CylinderGeometry, DynamicDrawUsage, Group, IcosahedronGeometry, InstancedMesh, Matrix4, Quaternion, Vector3 } from 'three'
import type { BufferGeometry, Material } from 'three'
import { fabric } from './Fabric.ts'
import { hard, stuff } from './Props.ts'

const m = new Matrix4(), q = new Quaternion(), p = new Vector3(), s = new Vector3(), axis = new Vector3(), tint = new Color()
interface Bit { x: number; y: number; z: number; vx: number; vy: number; vz: number; turn: number; spin: number; life: number; age: number; size: number; grow: number; fall: number; ax: number }

/** A pool of small things that fly about and shrink away. */
class Bits {
  readonly mesh: InstancedMesh
  private bits: (Bit | undefined)[]
  private next = 0
  constructor(shape: BufferGeometry, material: Material, count: number) {
    this.mesh = new InstancedMesh(shape, material, count)
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    this.mesh.castShadow = true; this.mesh.frustumCulled = false
    this.bits = Array.from({ length: count })
    m.makeScale(0, 0, 0)
    for (let i = 0; i < count; i++) { this.mesh.setMatrixAt(i, m); this.mesh.setColorAt(i, tint.set('#fff')) }
  }
  add(color: string, bit: Partial<Bit>) {
    const i = this.next; this.next = (this.next + 1) % this.bits.length
    this.bits[i] = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, turn: Math.random() * 6, spin: (Math.random() - 0.5) * 9, life: 0.8, age: 0, size: 1, grow: 0, fall: 0, ax: Math.random() * 6, ...bit }
    this.mesh.setColorAt(i, tint.set(color)); this.mesh.instanceColor!.needsUpdate = true
  }
  update(dt: number) {
    this.bits.forEach((b, i) => {
      if (!b) return
      b.age += dt
      const drag = Math.exp(-dt * 1.4)
      b.vx *= drag; b.vy = b.vy * drag - b.fall * dt; b.vz *= drag
      b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; b.turn += b.spin * dt
      const t = b.age / b.life, k = t >= 1 ? 0 : b.size * (1 + b.grow * t) * Math.min(1, (1 - t) * 3)
      this.mesh.setMatrixAt(i, m.compose(p.set(b.x, b.y, b.z), q.setFromAxisAngle(axis.set(Math.sin(b.ax), Math.cos(b.ax), 0.6).normalize(), b.turn), s.setScalar(k)))
      if (t >= 1) this.bits[i] = undefined
    })
    this.mesh.instanceMatrix.needsUpdate = true
  }
  clear() { m.makeScale(0, 0, 0); this.bits.fill(undefined); for (let i = 0; i < this.bits.length; i++) this.mesh.setMatrixAt(i, m); this.mesh.instanceMatrix.needsUpdate = true }
}

const any = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)]!
const around = (v: number) => (Math.random() - 0.5) * 2 * v

export class Effects {
  readonly root = new Group()
  private scraps = new Bits(new BoxGeometry(0.3, 0.3, 0.07), fabric('felt', '#ffffff'), 90)
  private fluff = new Bits(stuff(new IcosahedronGeometry(0.3, 3), 0.05, 8), fabric('felt', '#ffffff'), 110)
  private buttons = new Bits(new CylinderGeometry(0.18, 0.18, 0.06, 16), hard('#fffffe', 0.25), 24)
  private yarn = new Bits(new CapsuleGeometry(0.04, 0.5, 3, 6), fabric('felt', '#ffffff'), 60)

  constructor() { this.root.add(this.scraps.mesh, this.fluff.mesh, this.buttons.mesh, this.yarn.mesh) }
  private get all() { return [this.scraps, this.fluff, this.buttons, this.yarn] }
  clear() { for (const b of this.all) b.clear() }
  update(dt: number) { for (const b of this.all) b.update(dt) }

  /** Lint, knocked out of whatever was landed on. */
  puff(x: number, y: number, strength: number) {
    for (let i = 0; i < 3 + strength * 7; i++) { const side = i % 2 ? 1 : -1; this.fluff.add('#fff6e4', { x: x + side * 0.35, y: y + 0.1, z: 0.4, vx: side * (1 + Math.random() * 3.5 * strength + 0.5), vy: 0.4 + Math.random(), vz: Math.random(), life: 0.35 + Math.random() * 0.3, size: 0.25 + strength * 0.3, grow: 0.9 }) }
  }
  confetti(x: number, y: number, colors: readonly string[], count = 22) {
    for (let i = 0; i < count; i++) { const a = Math.random() * Math.PI, v = 4 + Math.random() * 6; this.scraps.add(any(colors), { x, y, z: 1, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: Math.random() * 2, life: 0.9 + Math.random() * 0.6, size: 0.45 + Math.random() * 0.4, fall: 12 }) }
  }
  /** Left behind on the way up. */
  trail(x: number, y: number, colors: readonly string[]) {
    this.scraps.add(any(colors), { x: x + around(0.4), y, z: around(0.4), vx: around(1.5), vy: -3 - Math.random() * 4, life: 0.5 + Math.random() * 0.4, size: 0.6 + Math.random() * 0.5, fall: 4 })
    if (Math.random() < 0.6) this.fluff.add('#fff6e4', { x: x + around(0.3), y: y - 0.3, vx: around(1), vy: -2, life: 0.7, size: 0.5, grow: 1.2 })
  }
  /** Loose knitting coming undone. */
  unravel(x: number, y: number, half: number, color: string) {
    for (let i = 0; i < 16; i++) this.yarn.add(color, { x: x + around(half), y: y - Math.random() * 0.3, z: around(0.6), vx: around(2.5), vy: around(1.5), life: 0.8 + Math.random() * 0.6, size: 0.7 + Math.random() * 0.8, fall: 14, spin: around(14) })
  }
  /** Something came off: a bitten bobble, or a squashed moth's dust. */
  tuft(x: number, y: number, color: string, count = 14) {
    for (let i = 0; i < count; i++) { const a = Math.random() * Math.PI * 2, v = 2 + Math.random() * 4; this.fluff.add(color, { x, y, z: 0.6, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: Math.random() * 2, life: 0.6 + Math.random() * 0.5, size: 0.4 + Math.random() * 0.5, fall: 5 }) }
  }
  /** It comes apart at the seams: stuffing, buttons and scraps of its own felt. */
  burst(x: number, y: number, colors: readonly string[]) {
    for (let i = 0; i < 40; i++) { const a = Math.random() * Math.PI, v = 2 + Math.random() * 9; this.fluff.add(any(['#fffaf0', '#fff2dc', '#ffffff']), { x, y, z: 0.4, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: around(3), life: 1 + Math.random(), size: 0.5 + Math.random() * 0.8, grow: 0.3, fall: 9 }) }
    for (let i = 0; i < 20; i++) { const a = Math.random() * Math.PI, v = 4 + Math.random() * 9; this.scraps.add(any(colors), { x, y, z: 0.6, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: Math.random() * 4, life: 1.1 + Math.random(), size: 0.6 + Math.random() * 0.7, fall: 15 }) }
    for (let i = 0; i < 7; i++) { const a = 0.4 + Math.random() * 2.3, v = 7 + Math.random() * 7; this.buttons.add(any(['#d8303f', '#ffc531', '#37a39a', '#ffffff']), { x, y, z: 1, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: 1 + Math.random() * 2, life: 1.6, size: 0.8 + Math.random() * 0.8, fall: 16 }) }
  }
}
