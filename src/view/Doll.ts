import { BoxGeometry, CapsuleGeometry, Color, ConeGeometry, CylinderGeometry, Group, IcosahedronGeometry, Mesh, MeshStandardMaterial, Plane, Quaternion, SphereGeometry, TorusGeometry, Vector3 } from 'three'
import type { BufferGeometry, Object3D } from 'three'
import type { HeadId } from '../heads.ts'
import { clamp } from '../sim/Noise.ts'
import { HALF } from '../sim/World.ts'
import { fabric, plain } from './Fabric.ts'
import type { Kind } from './Fabric.ts'
import { Maker, ball, cord, cut, hem, lathe, pompom, seam, stuff } from './Props.ts'

/** The head: its radius before it is made BIG, and how far its middle is above the collar it sits in. */
const TAU = Math.PI * 2, R = 0.88, BIG = 1.14, LIFT = 0.86
interface Dress { skin: string; hat: string; band: string; jumper: string; stripe: string; boots: string; nose: string; inner: string; legs?: string; like?: 'girl' | 'hedgehog' | 'chick' | 'rabbit' | 'cat' | 'bear' }
const DRESS: Record<HeadId, Dress> = {
  bob: { skin: '#f7c9a0', hat: '#f0397a', band: '#fff3dc', jumper: '#2f9d94', stripe: '#ffc531', boots: '#8a4b2e', nose: '#ef9f78', inner: '#ef9f78' },
  denim: { skin: '#b87850', hat: '#4678b8', band: '#fff3dc', jumper: '#ff7a5c', stripe: '#fff3dc', boots: '#ffb81c', nose: '#cf7350', inner: '#d9694f', legs: '#3f669f', like: 'girl' },
  needle: { skin: '#f3d2a4', hat: '#6aa53a', band: '#fff3dc', jumper: '#ffb81c', stripe: '#8a4b2e', boots: '#5a3a28', nose: '#2a1c20', inner: '#efa27c', like: 'hedgehog' },
  pom: { skin: '#ffd23f', hat: '#ff5d4d', band: '#fff3dc', jumper: '#3f9fd8', stripe: '#fff3dc', boots: '#ff8a2c', nose: '#ff8a2c', inner: '#ff9d5c', legs: '#ff8a2c', like: 'chick' },
  tuft: { skin: '#fbf1e2', hat: '#27a99c', band: '#fff3dc', jumper: '#ff8a3c', stripe: '#fff3dc', boots: '#c2577a', nose: '#f0668f', inner: '#f9b4c4', like: 'rabbit' },
  mitten: { skin: '#a9b0c4', hat: '#7a4fc0', band: '#ffc531', jumper: '#f0397a', stripe: '#fff3dc', boots: '#3b3f63', nose: '#f0397a', inner: '#f7b7c8', like: 'cat' },
  cross: { skin: '#b9783f', hat: '#ffb81c', band: '#e8563f', jumper: '#d8403a', stripe: '#fff3dc', boots: '#5a3a28', nose: '#3a2418', inner: '#e9b884', like: 'bear' },
}
export type Mood = 'open' | 'blink' | 'happy' | 'wide' | 'dizzy'
/** The bobble at each size, from none to about to go. */
const BOBBLE = [{ size: 0.72, color: '#fff3dc', glow: 0 }, { size: 1.12, color: '#ffd257', glow: 0.12 }, { size: 1.6, color: '#ff8a3c', glow: 0.3 }, { size: 2.1, color: '#ff5a8a', glow: 0.5 }]
/** It vanishes behind one tape measure as its twin comes out from the other. */
const CLIP = [new Plane(new Vector3(-1, 0, 0), HALF), new Plane(new Vector3(1, 0, 0), HALF)]

export interface Pose {
  x: number; y: number; vx: number; vy: number
  /** The head's lean to the right, and how fast that is changing. */
  sway: number; swinging: number
  bobble: number; dt: number; time: number; calm: boolean
}

/** A knitted doll with an enormous head, and no neck. It stands on y = 0. */
export class Doll {
  readonly root = new Group()
  readonly colors: string[]
  private twin: Object3D
  private body = new Group()
  /** The head and everything on it, turning about the collar. */
  private head = new Group()
  private arms: Group[] = []
  private legs: Group[] = []
  /** What swings from the head: ears that stand up, or plaits that hang down. */
  private ears: Group[] = []
  private droop = false
  private pom: Mesh
  private wool: MeshStandardMaterial
  private faces = new Map<Mood, Object3D>()
  private mood: Mood = 'open'
  private blink = 2
  /** Springs that only the picture has: the squash of the body, and of the head. */
  private squash = 0; private squashing = 0
  private bob = 0; private bobbing = 0
  private size = BOBBLE[0]!.size
  private turn = 0
  /** For tumbling. */
  spin = 0

  constructor(id: HeadId, locked = false) {
    const d = DRESS[id], cache = new Map<string, MeshStandardMaterial>()
    this.colors = [d.hat, d.jumper, d.skin, d.band]
    const keep = (key: string, make: () => MeshStandardMaterial) => { if (!cache.has(key)) cache.set(key, make()); return cache.get(key)! }
    // A locked doll is still plain hessian.
    const f = (kind: Kind, color: string, tile = 1, glow = 0) => locked ? keep('plain', () => fabric('hessian', '#d9b887', { tile: 1.6, clippingPlanes: CLIP, clipShadows: true }))
      : keep(kind + color + tile + glow, () => fabric(kind, color, { tile, clippingPlanes: CLIP, clipShadows: true, ...(glow ? { emissive: new Color(color), emissiveIntensity: glow } : {}) }))
    const h = (color: string, rough = 0.25, metal = 0) => keep(color + rough, () => plain(color, { roughness: rough, metalness: metal, clippingPlanes: CLIP, clipShadows: true }))
    const skin = f('felt', d.skin, 1.6, locked ? 0 : 0.1); skin.normalScale.multiplyScalar(0.55)
    const thread = f('felt', '#fff3dc', 2), hat = f('knit', d.hat, 1), jumper = f('knit', d.jumper, 1)

    // The body: a jumper with a stripe, a rolled collar and two buttons.
    const wear = lathe([[0.02, 0.3], [0.3, 0.3], [0.41, 0.4], [0.44, 0.58], [0.38, 0.82], [0.25, 0.99], [0.14, 1.03]], 36)
    const torso = new Maker().add(jumper, scale(wear, 1.5, 0.5)).add(f('knit', d.stripe, 1), scale(lathe([[0.435, 0.5], [0.455, 0.53], [0.45, 0.62], [0.425, 0.66]], 36), 1.5, 0.12))
      .add(f('cord', d.stripe, 2), new TorusGeometry(0.19, 0.075, 10, 26).rotateX(Math.PI / 2).translate(0, 0.99, 0), new TorusGeometry(0.33, 0.07, 10, 30).rotateX(Math.PI / 2).translate(0, 0.33, 0))
    const front = (g: BufferGeometry, y: number, x = 0) => g.translate(x, y, y > 0.6 ? 0.405 : 0.445)
    if (d.like === 'girl') {
      // Dungarees, with a bib, braces and orange stitching.
      const jean = f('hessian', d.legs!, 2.4)
      torso.add(jean, scale(lathe([[0.02, 0.28], [0.34, 0.29], [0.44, 0.4], [0.47, 0.56], [0.462, 0.66], [0.43, 0.67]], 36), 3, 1), cut([[-0.2, -0.14], [0.2, -0.14], [0.17, 0.14], [-0.17, 0.14]], 0.06, 0.02).rotateX(-0.24).translate(0, 0.75, 0.41),
        ...[-1, 1].map(s => cord([[s * 0.14, 0.86, 0.39], [s * 0.19, 0.95, 0.27], [s * 0.18, 1.02, 0.08]], 0.035)))
        .add(f('felt', '#ff9f3c', 2), hem(0.474, 0.61, 26, 0.05, 0.011, true), seam([[-0.13, 0.67, 0.455], [0.13, 0.67, 0.455]], 0.07, 0.011)).add(h('#ffc531', 0.3), ...[-1, 1].map(s => ball(0.04, 12).scale(1, 1, 0.5).translate(s * 0.14, 0.85, 0.42)))
    } else if (d.like === 'bear') torso.add(thread, ...[0.77, 0.45].flatMap(y => cross(0.13, 0.022).map(g => front(g, y))))
    else torso.add(h('#fff3dc'), ...(d.like === 'cat' ? [0.46] : [0.76, 0.46]).map(y => front(new CylinderGeometry(0.05, 0.05, 0.03, 14).rotateX(Math.PI / 2), y)))
    if (d.like === 'cat') torso.add(f('felt', d.band, 2), front(heart(0.1), 0.76))
    this.body.add(torso.build())
    // A cat in mittens, and a chick with wings.
    const hand = (side: number) => d.like === 'cat' ? [ball(0.145, 16).scale(0.95, 1.15, 0.85).translate(0, -0.45, 0), ball(0.065, 12).scale(0.9, 1.3, 0.9).rotateZ(-side * 0.5).translate(-side * 0.13, -0.41, 0.04)]
      : d.like === 'chick' ? [-0.4, 0, 0.4].map(a => ball(0.075, 12).scale(0.8, 2, 0.6).translate(0, -0.1, 0).rotateZ(a).translate(0, -0.36, 0)) : [ball(0.125, 16).translate(0, -0.43, 0)]
    const palm = d.like === 'cat' ? f('knit', d.band, 1.5) : skin, leggy = d.legs ? f(d.like === 'girl' ? 'hessian' : 'felt', d.legs, 2.4) : skin
    for (const side of [-1, 1]) {
      const arm = new Group(); arm.position.set(side * 0.33, 0.86, 0.02)
      arm.add(new Maker().add(jumper, new CapsuleGeometry(0.105, 0.24, 5, 14).translate(0, -0.18, 0)).add(f('cord', d.stripe, 2), new TorusGeometry(0.095, 0.04, 8, 18).rotateX(Math.PI / 2).translate(0, -0.33, 0)).add(palm, ...hand(side)).build())
      this.arms.push(arm); this.body.add(arm)
      const leg = new Group(); leg.position.set(side * 0.2, 0.36, 0)
      leg.add(new Maker().add(leggy, new CapsuleGeometry(0.1, 0.12, 4, 12).translate(0, -0.12, 0)).add(f('felt', d.boots, 2), stuff(new SphereGeometry(0.19, 20, 12, 0, TAU, 0, Math.PI / 2).scale(0.95, 0.95, 1.4), 0.008, 7).translate(0, -0.33, 0.05)).add(thread, new CylinderGeometry(0.19, 0.19, 0.05, 20).scale(0.97, 1, 1.42).translate(0, -0.335, 0.05)).build())
      this.legs.push(leg); this.body.add(leg)
    }

    // The head. Its middle is at the origin of `skull`.
    this.head.position.y = 1
    const skull = new Group(); skull.position.y = LIFT; skull.scale.setScalar(BIG); this.head.add(skull)
    const fluffy = d.like === 'chick'
    const m = new Maker().add(skin, scale(fluffy ? stuff(new IcosahedronGeometry(R, 26).scale(1.07, 0.96, 1), 0.012, 8, locked ? 0 : 0.055) : stuff(ball(R, 44).scale(1.07, 0.96, 1), 0.012, 4), 3, 2))
    for (const s of [-1, 1]) m.add(f('felt', d.like === 'bear' ? '#e8563f' : d.inner, 2), ...(d.like === 'bear' ? cross(0.24, 0.036).map(g => on(g, s * 0.59, -0.3, 0.01)) : [on(ball(0.15, 16).scale(1, 0.8, 0.22), s * 0.55, -0.33, fluffy ? 0.02 : 0)]))
    const nose = f('felt', d.nose, 2), tuft = (long: number) => [-1, 0, 1].map(i => on(ball(0.08, 14).scale(0.85, long, 0.7).translate(0, -0.05 * long, 0).rotateZ(i * 0.7), i * 0.04, 0.2, 0.05))
    if (d.like === 'bear') {
      m.add(f('felt', d.inner, 2), on(ball(0.27, 22).scale(1.15, 0.85, 0.5), 0, -0.36)).add(nose, on(ball(0.11, 16).scale(1.25, 0.85, 0.8), 0, -0.24, 0.13))
      for (const s of [-1, 1]) m.add(skin, stuff(ball(0.29, 22).scale(1, 1, 0.55), 0.01, 6).translate(s * 0.86, 0.68, -0.05)).add(f('felt', d.inner, 2), ball(0.17, 16).scale(1, 1, 0.4).translate(s * 0.87, 0.68, 0.1))
    } else if (d.like === 'cat') {
      m.add(nose, on(heart(0.105), 0, -0.24, 0.03))
      for (const s of [-1, 1]) {
        m.add(skin, cut([[-0.3, -0.1], [0.02, 0.58], [0.3, -0.1]], 0.2, 0.07).rotateZ(-s * 0.62).translate(s * 0.7, 0.74, -0.05)).add(f('felt', d.inner, 2), cut([[-0.16, 0], [0.02, 0.36], [0.16, 0]], 0.08, 0.03).rotateZ(-s * 0.62).translate(s * 0.7, 0.74, 0.08))
        for (const y of [-0.3, -0.42]) m.add(h('#fff3dc', 0.8), cord([[s * 0.5, y, 0.72], [s * 0.8, y + 0.03, 0.66], [s * 1.12, y - 0.02, 0.5]], 0.014))
      }
    } else if (d.like === 'rabbit') {
      // The tuft it is named after pokes out from under the hat.
      m.add(nose, on(ball(0.085, 16).scale(1.25, 0.85, 0.8), 0, -0.24, 0.03)).add(skin, ...tuft(2.1))
      for (const s of [-1, 1]) this.hang(skull, s, 0.42, 0.8, -0.1, new Maker().add(skin, stuff(ball(0.24, 22).scale(0.95, 2.5, 0.5), 0.012, 5).translate(0, 0.55, 0)).add(f('felt', d.inner, 2), ball(0.14, 16).scale(0.95, 2.9, 0.35).translate(0, 0.55, 0.09)))
    } else if (d.like === 'hedgehog') {
      // A long snout, small ears, and quills everywhere but the face.
      m.add(skin, on(ball(0.2, 20).scale(1, 0.85, 1.25), 0, -0.27, 0.02)).add(h(d.nose, 0.18), on(ball(0.085, 16).scale(1.1, 0.9, 0.9), 0, -0.24, 0.26))
      const quills = [f('felt', '#6f4a34', 2), f('felt', '#9a6b48', 2), f('felt', '#e6c394', 2)]
      for (let i = 0; i < 230; i++) {
        const y = 1 - (i + 0.5) / 115, a = i * 2.39996, r = Math.sqrt(1 - y * y), out = new Vector3(Math.cos(a) * r, y, Math.sin(a) * r)
        if (out.z > 0.4 || y > 0.32 || y < -0.84) continue
        const long = i % 3 === 2 ? 0.52 : 0.44, turn = new Quaternion().setFromUnitVectors(UP, out.clone().add(new Vector3(0, 0.12, -0.2)).normalize())
        m.add(quills[i % 3]!, new ConeGeometry(0.075, long, 7).translate(0, long / 2, 0).applyQuaternion(turn).translate(out.x * R, out.y * R * 0.9, out.z * R * 0.93))
      }
      for (const s of [-1, 1]) m.add(skin, ball(0.15, 18).scale(1, 1, 0.5).rotateY(s * 0.5).translate(s * 0.8, 0.1, 0.42)).add(f('felt', d.inner, 2), ball(0.09, 14).scale(1, 1, 0.4).rotateY(s * 0.5).translate(s * 0.82, 0.09, 0.49))
    } else if (d.like === 'chick') {
      m.add(skin, ...tuft(2.3), ...[-1, 1].flatMap(s => [pompom(0.2, s * 0.86, -0.08, 0.05, 8), pompom(0.25, s * 0.76, -0.36, 0.1, 8), pompom(0.2, s * 0.53, -0.62, 0.12, 8)]))
    } else m.add(nose, on(ball(0.085, 16).scale(1, 1, 0.8), 0, -0.24, 0.03))
    if (d.like === 'girl') {
      // Hair round the back and sides, a fringe, and two plaits.
      const hair = f('cord', '#5a2f22', 1.4)
      m.add(hair, scale(stuff(new SphereGeometry(R * 1.045, 44, 28, Math.PI - 0.5, Math.PI + 1, 0, Math.PI * 0.74).scale(1.07, 0.96, 1), 0.012, 5), 4, 1), ...[-1, 1].map(s => on(ball(0.2, 20).scale(1.7, 0.5, 0.35).rotateZ(-s * 0.32), s * 0.3, 0.2)))
      this.droop = true
      for (const s of [-1, 1]) this.hang(skull, s, 0.92, -0.1, 0.12, new Maker().add(hair, ...[0.165, 0.155, 0.14, 0.12].map((r, i) => ball(r, 18).scale(1, 0.85, 0.9).translate(0, -0.04 - i * 0.18, 0)), ball(0.1, 14).scale(1, 1.5, 0.9).translate(0, -0.83, 0)).add(f('cord', '#ffc531', 2), new TorusGeometry(0.075, 0.04, 8, 18).rotateX(Math.PI / 2).translate(0, -0.7, 0)))
    }

    // The hat, tipped back a little so the face shows.
    const crown: [number, number][] = Array.from({ length: 14 }, (_, i) => { const a = 0.24 + (i / 13) * (Math.PI / 2 - 0.24); return [Math.max(0.001, Math.cos(a) * 1 * 0.985), Math.sin(a) * 1.3 - 0.06] })
    const strip = crown.slice(3, 7).map(([r, y]) => [r + 0.014, y + 0.004] as [number, number])
    const lid = [scale(stuff(lathe(crown, 48), 0.012, 5), 3, 1), scale(lathe(strip, 48), 3, 0.28)], cuff = new TorusGeometry(0.93, 0.125, 14, 60).rotateX(Math.PI / 2).scale(1.02, 1.35, 1.02).translate(0, 0.27, 0)
    turned(cuff, 9)
    const back = (g: BufferGeometry) => g.rotateX(-0.14)
    m.add(hat, back(lid[0]!)).add(f('knit', d.band, 1), back(lid[1]!)).add(f('cord', d.hat, 1), back(cuff)).add(thread, back(hem(crown[8]![0] + 0.012, crown[8]![1], 22, 0.12, 0.022, true)))
    // The needle it is named after is stuck through the hat, still threaded.
    if (d.like === 'hedgehog') m.add(h('#dfe5ec', 0.15, 0.9), ...[new CylinderGeometry(0.026, 0.008, 1.3, 10), new TorusGeometry(0.05, 0.02, 8, 18).scale(0.7, 1.5, 1).translate(0, 0.69, 0)].map(g => back(g.rotateZ(-1.2).translate(-0.06, 0.74, 0.8))))
      .add(f('felt', '#e8563f', 2), back(cord([[0.57, 0.98, 0.8], [0.74, 1.05, 0.78], [0.86, 0.86, 0.75], [1.05, 0.8, 0.68], [1.12, 0.58, 0.64]], 0.022)))
    skull.add(m.build())

    // The bobble.
    this.wool = locked ? f('felt', '#fff') : fabric('felt', BOBBLE[0]!.color, { tile: 2, emissive: new Color(BOBBLE[0]!.color), emissiveIntensity: 0, clippingPlanes: CLIP, clipShadows: true })
    this.pom = new Mesh(pompom(0.3, 0, 0.16), this.wool)
    this.pom.position.set(0, 1.21, -0.17); this.pom.castShadow = true; this.pom.frustumCulled = false
    skull.add(this.pom)

    // Faces, embroidered. One shows at a time.
    const dark = h('#1c1730', 0.18), white = h('#ffffff', 0.3), line = f('felt', d.like === 'bear' ? '#3a2418' : d.like === 'girl' ? '#5a1f2a' : '#7a2f3f', 2)
    const mouthY = d.like === 'bear' ? -0.46 : d.like === 'hedgehog' ? -0.51 : -0.45, lift = d.like === 'bear' ? 0.12 : 0.012
    const curve = (points: [number, number][], thick = 0.024) => cord(points.map(([x, y]) => { const p = spot(x, y, lift); return [p.x, p.y, p.z] }), thick)
    /** A chick has a beak, which opens, where the others have a mouth. */
    const beak = (gape: number) => [on(new ConeGeometry(0.17, 0.32, 22).rotateX(Math.PI / 2 - gape * 0.4).scale(1.15, 0.62, 1), 0, -0.26, 0.13), on(new ConeGeometry(0.13, 0.22, 20).rotateX(Math.PI / 2 + gape).scale(1.1, 0.5, 1), 0, -0.36 - gape * 0.08, 0.08)]
    const smile = () => fluffy ? beak(0) : [curve([[-0.17, mouthY + 0.05], [-0.09, mouthY - 0.03], [0, mouthY - 0.055], [0.09, mouthY - 0.03], [0.17, mouthY + 0.05]])]
    const face = (mood: Mood, fill: (m: Maker, side: number) => void, mouth: () => BufferGeometry[]) => {
      const maker = new Maker(); for (const s of [-1, 1]) fill(maker, s)
      const set = maker.add(fluffy ? nose : line, ...mouth()).build(false)
      // Clear of the fluff.
      if (fluffy) set.scale.setScalar(1.05)
      set.visible = false; this.faces.set(mood, set); skull.add(set)
    }
    face('open', (m, s) => m.add(dark, on(ball(0.115, 20).scale(0.9, 1.25, 0.5), s * 0.31, -0.09)).add(white, on(ball(0.036, 10).scale(1, 1, 0.5), s * 0.31 + 0.035, -0.035, 0.05)), smile)
    face('blink', (m, s) => m.add(line, curve([[s * 0.31 - 0.11, -0.1], [s * 0.31, -0.13], [s * 0.31 + 0.11, -0.1]])), smile)
    face('happy', (m, s) => m.add(line, cord([-0.12, -0.07, 0, 0.07, 0.12].map((x, i) => { const p = spot(s * 0.31 + x, -0.13 + [0, 0.09, 0.12, 0.09, 0][i]!, 0.012); return [p.x, p.y, p.z] }), 0.03)), () => fluffy ? beak(0.6) : [on(ball(0.13, 16).scale(1.1, 0.95, 0.3), 0, mouthY, lift - 0.02)])
    face('wide', (m, s) => m.add(white, on(ball(0.17, 20).scale(0.95, 1.1, 0.4), s * 0.31, -0.07)).add(dark, on(ball(0.06, 12).scale(1, 1, 0.6), s * 0.31, -0.07, 0.055)), () => fluffy ? beak(0.35) : [on(ball(0.085, 14).scale(0.9, 1.2, 0.35), 0, mouthY - 0.02, lift - 0.02)])
    face('dizzy', (m, s) => m.add(dark, ...[-1, 1].map(t => on(new BoxGeometry(0.27, 0.05, 0.05).rotateZ(t * Math.PI / 4), s * 0.31, -0.08, 0.01))), () => fluffy ? beak(0.35) : [curve([[-0.2, mouthY], [-0.1, mouthY + 0.05], [0, mouthY - 0.02], [0.1, mouthY + 0.05], [0.2, mouthY]])])

    this.body.add(this.head)
    const inner = new Group(); inner.add(this.body); this.root.add(inner); this.whole = inner
    this.feel(locked ? 'blink' : 'open')
    this.twin = this.root.clone(); this.twin.visible = false
    this.pair = [this.root, this.twin].map(list) as [Object3D[], Object3D[]]
  }
  private whole: Group
  private pair: [Object3D[], Object3D[]]
  get both() { return [this.root, this.twin] }

  /** Hangs an ear or a plait on one side of the head, to swing about its root. */
  private hang(skull: Group, side: number, x: number, y: number, z: number, made: Maker) {
    const ear = new Group(); ear.position.set(side * x, y, z); ear.add(made.build()); this.ears.push(ear); skull.add(ear)
  }

  feel(mood: Mood) { this.mood = mood; this.show(mood) }
  private show(mood: Mood) { for (const [name, set] of this.faces) set.visible = name === mood }
  /** A landing: 1 is a plain jump. */
  bounce(strength: number) { this.squashing = -3.4 * strength; this.bobbing = -4.6 * strength }

  update(o: Pose) {
    const { dt, time } = o, air = clamp(o.vy / 14, -1, 1), idle = !o.vy && !o.vx
    this.squashing += (-this.squash * 300 - this.squashing * 15) * dt; this.squash = clamp(this.squash + this.squashing * dt, -0.32, 0.3)
    this.bobbing += (-this.bob * 190 - this.bobbing * 7) * dt; this.bob = clamp(this.bob + this.bobbing * dt, -0.2, 0.42)
    const stretch = o.calm ? 0 : this.squash + 0.05 * Math.abs(air), breath = idle ? 0.012 * Math.sin(time * 2.4) : 0
    this.root.position.set(o.x, o.y, 0)
    this.whole.rotation.z = this.spin; this.whole.position.set(Math.sin(this.spin) * 1.4, 1.4 - Math.cos(this.spin) * 1.4, 0)
    this.body.scale.set(1 - stretch * 0.5, 1 + stretch + breath, 1 - stretch * 0.5)
    this.turn += (clamp(o.vx / 9, -1, 1) * 0.55 - this.turn) * (1 - Math.exp(-dt * 10))
    this.body.rotation.set(0, this.turn, -o.vx * 0.012)

    // The big head: it leans about the collar, slides a little the same way, and squashes down onto it.
    const lean = clamp(o.sway * 1.15, -0.85, 0.85), tall = this.bob * 0.35 + breath
    this.head.rotation.set(-this.bobbing * 0.018 + (idle ? 0.03 * Math.sin(time * 1.7) : 0), 0, -lean + o.vx * 0.012)
    this.head.position.x = Math.sin(lean) * 0.1
    this.head.scale.set(1 - tall * 0.5, 1 + tall, 1 - tall * 0.5)

    const level = BOBBLE[Math.min(3, o.bobble)]!, k = 1 - Math.exp(-dt * 12)
    this.size += (level.size - this.size) * k
    this.pom.scale.set(this.size, this.size * (1 + this.bob * 0.5), this.size)
    this.pom.rotation.z = clamp(o.swinging * 0.07, -0.6, 0.6)
    this.wool.color.lerp(TINT.set(level.color), k); this.wool.emissive.lerp(TINT, k); this.wool.emissiveIntensity += (level.glow - this.wool.emissiveIntensity) * k

    this.arms.forEach((arm, i) => { const s = i ? 1 : -1; arm.rotation.z = s * (idle ? 0.35 + breath * 4 : 0.75 - air * 0.75 + (o.vy < -9 ? 0.5 * Math.sin(time * 34 + i) : 0)) })
    this.legs.forEach((leg, i) => { const s = i ? 1 : -1; leg.rotation.set(idle ? 0 : 0.35 * air * s + 0.25 * Math.max(0, -air), 0, idle ? 0 : s * 0.16 * Math.max(0, -air)) })
    this.ears.forEach((ear, i) => { const s = i ? 1 : -1; ear.rotation.z = -s * ((this.droop ? -0.16 : 0.32) + clamp(-this.bobbing * 0.05 + air * 0.35, this.droop ? -0.75 : -0.3, this.droop ? 0.1 : 0.75)) + clamp(o.swinging * (this.droop ? -0.06 : 0.06), -0.5, 0.5) })

    this.blink -= dt
    if (this.mood === 'open') { this.show(this.blink < 0.11 ? 'blink' : 'open'); if (this.blink < 0) this.blink = 1.6 + Math.random() * 3 }

    // The twin copies every joint, on the other side.
    this.twin.visible = this.root.visible && Math.abs(o.x) > HALF - 1.9
    if (!this.twin.visible) return
    const [mine, theirs] = this.pair
    for (let i = 1; i < mine.length; i++) { const a = mine[i]!, b = theirs[i]!; b.position.copy(a.position); b.quaternion.copy(a.quaternion); b.scale.copy(a.scale); b.visible = a.visible }
    this.twin.position.set(o.x - Math.sign(o.x) * HALF * 2, o.y, 0); this.twin.quaternion.copy(this.root.quaternion)
  }
}
const TINT = new Color(), OUT = new Vector3(), UP = new Vector3(0, 1, 0)
const list = (o: Object3D) => { const all: Object3D[] = []; o.traverse(c => all.push(c)); return all }
/** A point on the front of the head. */
function spot(x: number, y: number, out = 0) { const z = Math.sqrt(Math.max(0.05, 1 - (x / (R * 1.07)) ** 2 - (y / (R * 0.96)) ** 2)) * R; return OUT.set(x, y, z).multiplyScalar(1 + out / R).clone() }
/** Puts something that faces forwards onto the front of the head. */
function on(g: BufferGeometry, x: number, y: number, out = 0) { const p = spot(x, y, out); return g.lookAt(p.clone().normalize()).translate(p.x, p.y, p.z) }
/** The two threads of a cross-stitch. */
const cross = (size: number, thick: number) => [-1, 1].map(t => new CapsuleGeometry(thick, size, 3, 8).rotateZ(t * Math.PI / 4))
const heart = (size: number) => cut(Array.from({ length: 30 }, (_, i) => { const a = i / 30 * TAU; return [size * Math.sin(a) ** 3, size * (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) / 16] as [number, number] }), 0.06, 0.02)
/** Repeats a texture this many times each way. */
function scale(g: BufferGeometry, u: number, v: number) { const uv = g.getAttribute('uv'); for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * u, uv.getY(i) * v); return g }
/** Ribbing runs up and down a cuff, not round it. */
function turned(g: BufferGeometry, times: number) { const uv = g.getAttribute('uv'); for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i), uv.getX(i) * times / 3); return g }
