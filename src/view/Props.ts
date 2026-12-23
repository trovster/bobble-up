import { BufferAttribute, BufferGeometry, CapsuleGeometry, CatmullRomCurve3, Color, ConeGeometry, CylinderGeometry, ExtrudeGeometry, Group, IcosahedronGeometry, LatheGeometry, Mesh, Shape, SphereGeometry, TorusGeometry, TubeGeometry, Vector2, Vector3 } from 'three'
import type { Material, MeshStandardMaterial } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { fabric, plain } from './Fabric.ts'
import type { Kind } from './Fabric.ts'

const TAU = Math.PI * 2
/** Repeatable wobble for a position: a few sines, so the same thing is always the same shape. */
const wobble = (x: number, y: number, z: number, f: number) => Math.sin(x * f + 1.3 * Math.sin(y * f * 0.7)) * Math.sin(y * f * 1.1 + 2) * Math.sin(z * f * 0.9 + 1.7 * Math.sin(x * f * 0.6))

/** A curved outline, written like an SVG path: M, L, C and Z only. */
function path(d: string) {
  const shape = new Shape(), n = d.match(/[MLCZ]|-?[\d.]+/g)!
  const next = () => Number(n.shift())
  for (let c = n.shift(); c; c = n.shift()) {
    if (c === 'M') shape.moveTo(next(), next())
    else if (c === 'L') shape.lineTo(next(), next())
    else if (c === 'C') shape.bezierCurveTo(next(), next(), next(), next(), next(), next())
    else shape.closePath()
  }
  return shape
}
/** Lays a texture flat over a shape, a metre at a time, instead of stretching it to fit each side. */
export function drape(g: BufferGeometry, scale = 1) {
  const p = g.getAttribute('position'), n = g.getAttribute('normal'), uv = g.getAttribute('uv')
  for (let i = 0; i < p.count; i++) {
    const nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i)), nz = Math.abs(n.getZ(i))
    if (ny > nx && ny > nz) uv.setXY(i, p.getX(i) / scale, -p.getZ(i) / scale)
    else uv.setXY(i, (nx > nz ? p.getZ(i) : p.getX(i)) / scale, p.getY(i) / scale)
  }
  return g
}

/** Pushes a shape in and out, so it looks stuffed instead of machined. */
export function stuff(g: BufferGeometry, amount: number, f: number, shag = 0) {
  const p = g.getAttribute('position'), n = g.getAttribute('normal')
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), d = amount * wobble(x, y, z, f) + shag * wobble(x + 9, y, z, f * 7.3)
    p.setXYZ(i, x + n.getX(i) * d, y + n.getY(i) * d, z + n.getZ(i) * d)
  }
  g.computeVertexNormals()
  return g
}
export const ball = (r: number, detail = 28) => new SphereGeometry(r, detail, Math.round(detail * 0.7))
/** A shape cut from thick felt. Its texture is in metres. */
export function cut(points: [number, number][] | Shape, thick: number, soft = 0.07) {
  const shape = points instanceof Shape ? points : new Shape(points.map(p => new Vector2(...p)))
  return new ExtrudeGeometry(shape, { depth: Math.max(0.01, thick - soft * 2), bevelThickness: soft, bevelSize: soft * 0.8, bevelSegments: 3, curveSegments: 14 }).translate(0, 0, soft - thick / 2)
}
export const lathe = (points: [number, number][], around = 28) => new LatheGeometry(points.map(p => new Vector2(...p)), around)
export function cord(points: [number, number, number][], r: number, closed = false, steps = points.length * 8) {
  return new TubeGeometry(new CatmullRomCurve3(points.map(p => new Vector3(...p)), closed), steps, r, 7, closed)
}
/** A ring of stitches round a circle that lies flat, each standing up like blanket stitch or lying along it. */
export function hem(r: number, y: number, count: number, length: number, thick: number, lie = false, tilt = 0) {
  return mergeGeometries(Array.from({ length: count }, (_, i) => {
    const g = new CapsuleGeometry(thick, length, 2, 5)
    if (lie) g.rotateZ(Math.PI / 2); else g.rotateX(tilt)
    return g.translate(0, y, r).rotateY((i / count) * TAU)
  }))!
}

const cache = new Map<string, MeshStandardMaterial>()
export function cloth(kind: Kind, color: string, tile = 1, glow = 0) {
  const key = `${kind}${color}${tile}${glow}`
  if (!cache.has(key)) cache.set(key, fabric(kind, color, { tile, ...(glow ? { emissive: new Color(color), emissiveIntensity: glow } : {}) }))
  return cache.get(key)!
}
export function hard(color: string, roughness = 0.35, metalness = 0, glow = 0) {
  const key = `${color}${roughness}${metalness}${glow}`
  if (!cache.has(key)) cache.set(key, plain(color, { roughness, metalness, ...(glow ? { emissive: new Color(color), emissiveIntensity: glow } : {}) }))
  return cache.get(key)!
}

/** Collects shapes by material, so a whole prop takes only a few draw calls. */
export class Maker {
  private parts = new Map<Material, BufferGeometry[]>()
  add(material: Material, ...shapes: BufferGeometry[]) {
    const list = this.parts.get(material) ?? []
    for (const s of shapes) {
      const g = s.index ? s.toNonIndexed() : s
      for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name)
      if (!g.getAttribute('uv')) g.setAttribute('uv', new BufferAttribute(new Float32Array(g.getAttribute('position').count * 2), 2))
      list.push(g)
    }
    this.parts.set(material, list)
    return this
  }
  build(shadow = true) {
    const group = new Group()
    for (const [material, shapes] of this.parts) {
      const mesh = new Mesh(mergeGeometries(shapes)!, material)
      mesh.castShadow = mesh.receiveShadow = shadow
      mesh.frustumCulled = false
      group.add(mesh)
    }
    return group
  }
}

export const pompom = (r: number, x: number, y: number, z = 0, detail = 14) => stuff(new IcosahedronGeometry(r, detail), r * 0.05, 3 / r, r * 0.075).translate(x, y, z)
const trunk = (r: number, h: number) => new CylinderGeometry(r * 0.85, r, h, 12).translate(0, h / 2, 0)
/** Felt with its hem cut in zigzags. */
function skirt(r: number, h: number, y: number) {
  const g = new ConeGeometry(r, h, 36, 5), p = g.getAttribute('position')
  for (let i = 0; i < p.count; i++) if (p.getY(i) < -h / 2 + 0.01) p.setY(i, p.getY(i) + (Math.round((Math.atan2(p.getX(i), p.getZ(i)) / TAU) * 36) % 2 ? 0.34 : 0))
  g.computeVertexNormals()
  return g.translate(0, y + h / 2, 0)
}
/** Stitches along a wavy line, seen from the front. */
export function seam(points: [number, number, number][], every: number, thick: number) {
  const curve = new CatmullRomCurve3(points.map(p => new Vector3(...p))), count = Math.max(2, Math.floor(curve.getLength() / every))
  return mergeGeometries(Array.from({ length: count }, (_, i) => {
    const at = curve.getPointAt((i + 0.5) / count), way = curve.getTangentAt((i + 0.5) / count)
    return new CapsuleGeometry(thick, every * 0.5, 2, 5).rotateZ(Math.atan2(way.y, way.x) - Math.PI / 2).translate(at.x, at.y, at.z)
  }))!
}

const MAKE = {
  tree_pom: () => new Maker().add(cloth('wood', '#b98650', 1), trunk(0.24, 2.4))
    .add(cloth('felt', '#5f9a35', 3), pompom(1.55, 0, 3.4)).build(),
  tree_fir: () => new Maker().add(cloth('wood', '#a87645', 1), trunk(0.26, 1.3))
    .add(cloth('felt', '#2f6b45', 3), skirt(1.75, 2.5, 0.9), skirt(1.4, 2.3, 2.2), skirt(1, 2.1, 3.5)).build(),
  bush: () => new Maker().add(cloth('felt', '#c9a227', 2), pompom(0.72, -0.5, 0.55)).add(cloth('felt', '#a5c43a', 2), pompom(0.58, 0.55, 0.45, 0.25)).build(),
  toadstool: () => {
    const cap = stuff(new SphereGeometry(1, 30, 14, 0, TAU, 0, Math.PI * 0.55).scale(1, 0.85, 1), 0.03, 3).translate(0, 1.1, 0)
    const spots = [[0, 0.62, 0.33], [-0.55, 0.42, 0.3], [0.6, 0.35, 0.28], [0.2, 0.16, 0.2], [-0.2, 0.92, 0.18]].map(([x, y, r]) => {
      const z = Math.sqrt(Math.max(0, 1 - x! * x! - y! * y!))
      return ball(r!, 14).scale(1, 1, 0.3).lookAt(new Vector3(x, y, z)).translate(x! * 0.98, 1.1 + y! * 0.85, z * 0.98)
    })
    return new Maker().add(cloth('felt', '#d8402f', 2), cap).add(cloth('felt', '#fbf1da', 2), ...spots, lathe([[0.42, 0], [0.32, 0.5], [0.36, 1.2]], 18)).build()
  },
  balloon: () => {
    // Patchwork: gores of two colours, with a seam between each.
    const maker = new Maker(), gores = 12, side: [number, number][] = [[0.42, -2.3], [0.7, -1.9], [1.5, -0.9], [1.95, 0.2], [1.85, 1.1], [1.3, 1.9], [0.6, 2.3], [0.01, 2.4]]
    for (let i = 0; i < gores; i++) maker.add(cloth('felt', ['#e8563f', '#f6c244', '#3f9aa6'][i % 3]!, 2), new LatheGeometry(side.map(p => new Vector2(...p)), 5, (i / gores) * TAU, TAU / gores))
    for (let i = 0; i < gores; i++) maker.add(cloth('felt', '#fff3dc', 2), seam(side.slice(0, 7).map(([r, y]) => [r + 0.03, y, 0]), 0.36, 0.04).rotateY((i / gores) * TAU))
    maker.add(cloth('hessian', '#b98246', 1), new CylinderGeometry(0.46, 0.36, 0.62, 18).translate(0, -3.5, 0)).add(cloth('cord', '#8a5a2c', 2), new TorusGeometry(0.46, 0.07, 8, 22).rotateX(Math.PI / 2).translate(0, -3.2, 0))
    for (const x of [-0.36, 0.36]) for (const z of [-0.2, 0.2]) maker.add(hard('#5a4030', 0.9), new CylinderGeometry(0.02, 0.02, 1, 5).translate(x, -2.75, z))
    return maker.build()
  },
  kite: () => new Maker().add(cloth('felt', '#e8563f', 0.7), cut([[0, 1.5], [0, -1.7], [-1.1, 0.4]], 0.1, 0.03)).add(cloth('felt', '#f6c244', 0.7), cut([[0, 1.5], [1.1, 0.4], [0, -1.7]], 0.1, 0.03))
    .add(cloth('felt', '#fff3dc', 2), seam([[-0.95, 0.42, 0.07], [0.95, 0.42, 0.07]], 0.26, 0.03), seam([[0, 1.25, 0.07], [0, -1.4, 0.07]], 0.26, 0.03))
    .add(hard('#fff3dc', 0.9), cord([[0, -1.7, 0], [0.3, -2.4, 0], [-0.2, -3.1, 0], [0.2, -3.9, 0]], 0.03))
    .add(cloth('felt', '#3f9aa6', 1), ...[[0.28, -2.4], [-0.18, -3.1], [0.2, -3.8]].map(([x, y]) => cut([[-0.32, 0.18], [0, 0], [0.32, 0.18], [0.32, -0.18], [0, 0], [-0.32, -0.18]], 0.07, 0.02).translate(x!, y!, 0))).build(),
  sock: () => new Maker().add(cloth('knit', '#e8563f', 0.5), cut(path('M-.4 0 L.4 0 L.42 -1.5 C.5 -1.75 1.2 -1.8 1.2 -2.2 C1.2 -2.55 .9 -2.6 .5 -2.6 C-.1 -2.6 -.42 -2.4 -.42 -1.9 Z'), 0.26, 0.1)).add(cloth('cord', '#fff3dc', 1), cut([[-0.46, 0.02], [0.46, 0.02], [0.46, -0.42], [-0.46, -0.42]], 0.34, 0.08))
    .add(cloth('felt', '#fff3dc', 2), seam([[-0.3, -1.9, 0.14], [-0.05, -1.7, 0.14], [0.25, -1.85, 0.14]], 0.17, 0.03), seam([[0.75, -1.95, 0.14], [0.7, -2.2, 0.14], [0.8, -2.45, 0.14]], 0.17, 0.03)).build(),
  shirt: () => new Maker().add(cloth('felt', '#4aa3b5', 0.4), cut([[-0.45, 0], [-0.2, -0.16], [0.2, -0.16], [0.45, 0], [1.5, -0.7], [1.15, -1.3], [0.8, -1.05], [0.82, -2.6], [-0.82, -2.6], [-0.8, -1.05], [-1.15, -1.3], [-1.5, -0.7]], 0.16, 0.05))
    .add(cloth('felt', '#fff3dc', 2), seam([[-0.7, -2.4, 0.09], [0.7, -2.4, 0.09]], 0.24, 0.03), seam([[-1.32, -0.75, 0.09], [-1.05, -1.17, 0.09]], 0.2, 0.03), seam([[1.05, -1.17, 0.09], [1.32, -0.75, 0.09]], 0.2, 0.03)).add(hard('#f6c244', 0.3), ...[-0.6, -1.1, -1.6].map(y => ball(0.09, 10).scale(1, 1, 0.5).translate(0, y, 0.09))).build(),
  hanky: () => new Maker().add(cloth('felt', '#f6c244', 0.5), cut([[-0.85, 0], [0.85, 0], [0.9, -1.6], [-0.9, -1.6]], 0.08, 0.03)).add(cloth('felt', '#e8563f', 2), seam([[-0.72, -0.15, 0.05], [0.72, -0.15, 0.05]], 0.22, 0.03), seam([[-0.75, -1.45, 0.05], [0.75, -1.45, 0.05]], 0.22, 0.03), seam([[-0.74, -0.3, 0.05], [-0.76, -1.3, 0.05]], 0.22, 0.03), seam([[0.74, -0.3, 0.05], [0.76, -1.3, 0.05]], 0.22, 0.03)).build(),
  peg: () => new Maker().add(cloth('wood', '#e2b678', 1), new CylinderGeometry(0.07, 0.09, 0.62, 8), ball(0.12, 10).translate(0, 0.32, 0)).build(),
  moon: () => new Maker().add(cloth('felt', '#fbe3a0', 0.5), cut(path('M.6 2 C-1 2 -2 1 -2 0 C-2 -1 -1 -2 .6 -2 C-.3 -1.4 -.7 -.7 -.7 0 C-.7 .7 -.3 1.4 .6 2 Z'), 0.5, 0.18)).add(cloth('felt', '#fff8e4', 2), seam([[-0.1, 1.65, 0.27], [-1.3, 1.1, 0.27], [-1.72, 0, 0.27], [-1.3, -1.1, 0.27], [-0.1, -1.65, 0.27]], 0.32, 0.045)).build(),
  star: () => new Maker().add(hard('#d5dce6', 0.3, 0.7), star(0.8)).build(),
  patch: () => new Maker().add(cloth('felt', '#ffd97a', 0.8), cut(Array.from({ length: 10 }, (_, i) => { const a = (i / 10) * TAU + Math.PI / 2, r = i % 2 ? 0.42 : 0.95; return [Math.cos(a) * r, Math.sin(a) * r] as [number, number] }), 0.2, 0.07)).add(cloth('felt', '#fff8e4', 2), seam([[0, 0.55, 0.12], [0, -0.3, 0.12]], 0.2, 0.03), seam([[-0.42, 0.12, 0.12], [0.42, 0.12, 0.12]], 0.2, 0.03)).build(),
  cloud: () => {
    const puffs: [number, number, number, number][] = [[1.5, 0, 0.2, 0], [1.15, -1.6, -0.2, 0.2], [1.2, 1.55, -0.15, 0.1], [0.8, -2.7, -0.45, 0], [0.85, 2.7, -0.4, 0], [0.9, 0.7, -0.5, 0.7]]
    return new Maker().add(cloth('felt', '#fffaf0', 2), ...puffs.map(([r, x, y, z]) => stuff(new IcosahedronGeometry(r, 7), r * 0.12, 2.4 / r, r * 0.03).translate(x, y, z))).build()
  },
}
export type PropName = keyof typeof MAKE
const made = new Map<string, Group>()
/** A copy of a prop. Copies share their shapes. */
export function prop(name: PropName, tint?: string) {
  const key = name + (tint ?? '')
  if (!made.has(key)) {
    const group = MAKE[name]()
    if (tint) group.traverse(o => { if (o instanceof Mesh) o.material = cloth('felt', tint, 2) })
    made.set(key, group)
  }
  return made.get(key)!.clone()
}

/** A folded tin star. */
function star(r: number) {
  const points: number[] = [], tip = (i: number, k: number) => { const a = (i / 10) * TAU + Math.PI / 2; return [Math.cos(a) * k, Math.sin(a) * k, 0] }
  for (let i = 0; i < 10; i++) for (const z of [0.28, -0.28]) {
    const a = tip(i, i % 2 ? r * 0.42 : r), b = tip(i + 1, i % 2 ? r : r * 0.42), c = [0, 0, z * r]
    points.push(...(z > 0 ? [...c, ...a, ...b] : [...c, ...b, ...a]))
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(points), 3))
  g.computeVertexNormals()
  return g
}
