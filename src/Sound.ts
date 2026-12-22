import { clamp, lerp, mulberry32 } from './sim/Noise.ts'

const LOUD = 0.9
/** A cheerful five-note scale. */
const SCALE = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.5]

/** Every sound is synthesised, so there are no recordings to download. */
export class Sound {
  readonly ctx: BaseAudioContext
  private master: GainNode
  private shots: GainNode
  private pink: AudioBuffer
  private air: GainNode
  private run = 0
  private lastButton = 0

  /** Create this inside the first press: iOS only lets sound start from a touch. */
  constructor(muted = false, ctx: BaseAudioContext = new AudioContext()) {
    this.ctx = ctx
    this.master = ctx.createGain(); this.master.gain.value = muted ? 0 : LOUD
    const limit = ctx.createDynamicsCompressor(); limit.threshold.value = -12; limit.ratio.value = 7
    this.master.connect(limit).connect(ctx.destination)
    this.shots = ctx.createGain(); this.shots.gain.value = 2.3; this.shots.connect(this.master)
    this.pink = this.noise()
    // Air rushing past, for when it falls or flies.
    const wind = ctx.createBufferSource(), filter = ctx.createBiquadFilter(); this.air = ctx.createGain()
    wind.buffer = this.pink; wind.loop = true; filter.type = 'bandpass'; filter.frequency.value = 700; filter.Q.value = 0.6; this.air.gain.value = 0
    wind.connect(filter).connect(this.air).connect(this.master); wind.start()
  }
  /** Paul Kellet's pink noise filter, with the end blended into the start so the loop has no click. */
  private noise() {
    const { ctx } = this, buffer = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate), data = buffer.getChannelData(0), random = mulberry32(5)
    let a = 0, b = 0, c = 0
    for (let i = 0; i < data.length; i++) { const w = random() * 2 - 1; a = 0.99765 * a + w * 0.099046; b = 0.963 * b + w * 0.2965164; c = 0.57 * c + w * 1.0526913; data[i] = (a + b + c + w * 0.1848) * 0.16 }
    const fade = Math.floor(ctx.sampleRate / 5)
    for (let i = 0; i < fade; i++) data[data.length - fade + i] = lerp(data[data.length - fade + i]!, data[i]!, i / fade)
    return buffer
  }
  setMuted(muted: boolean) { this.master.gain.setTargetAtTime(muted ? 0 : LOUD, this.ctx.currentTime, 0.04) }
  setActive(active: boolean) { if (this.ctx instanceof AudioContext) void (active ? this.ctx.resume() : this.ctx.suspend()).catch(() => {}) }

  /** How fast the air goes past. Call it every frame. */
  rush(speed: number) { this.air.gain.setTargetAtTime(clamp((speed - 13) / 16, 0, 1) * 0.5, this.ctx.currentTime, 0.08) }

  /** One note that slides. */
  private hit(from: number, length: number, loud: number, type: OscillatorType = 'sine', to = from, wait = 0) {
    const { ctx } = this, t = ctx.currentTime + wait, o = ctx.createOscillator(), g = ctx.createGain()
    o.type = type; o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + length)
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(loud, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + length)
    o.connect(g).connect(this.shots); o.start(t); o.stop(t + length + 0.02)
  }
  /** A burst of filtered noise that slides. */
  private swish(from: number, to: number, length: number, loud: number, q = 1, wait = 0, type: BiquadFilterType = 'bandpass') {
    const { ctx } = this, t = ctx.currentTime + wait, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain()
    s.buffer = this.pink; f.type = type; f.Q.value = q
    f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + length)
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(loud, t + Math.min(0.02, length / 4)); g.gain.exponentialRampToValueAtTime(0.0001, t + length)
    s.connect(f).connect(g).connect(this.shots); s.start(t, Math.random() * 3); s.stop(t + length + 0.02)
  }
  private tick(pitch: number, loud: number, wait = 0) { this.hit(pitch, 0.03, loud, 'triangle', pitch * 0.7, wait) }

  /** A spring let go: one note, wobbling less and less. */
  private boing(from: number, length: number, loud: number, wag = 13, wait = 0) {
    const { ctx } = this, t = ctx.currentTime + wait, o = ctx.createOscillator(), g = ctx.createGain(), l = ctx.createOscillator(), depth = ctx.createGain()
    o.type = 'triangle'; o.frequency.setValueAtTime(from * 0.75, t); o.frequency.exponentialRampToValueAtTime(from * 1.25, t + length * 0.3); o.frequency.exponentialRampToValueAtTime(from, t + length)
    l.frequency.value = wag; depth.gain.setValueAtTime(from * 0.16, t); depth.gain.exponentialRampToValueAtTime(1, t + length); l.connect(depth).connect(o.frequency)
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(loud, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + length)
    o.connect(g).connect(this.shots); for (const n of [o, l]) { n.start(t); n.stop(t + length + 0.02) }
  }

  /** A soft landing. It chimes when the bobble grows, higher each time. */
  bounce(grown: number) {
    this.hit(150, 0.13, 0.4, 'sine', 62); this.swish(900, 260, 0.1, 0.35, 0.7); this.boing(196, 0.26, 0.13, 17)
    if (grown) { const f = SCALE[grown * 2 - 2]!; this.hit(f, 0.4, 0.17, 'triangle', f, 0.03); this.hit(f * 2, 0.25, 0.06, 'sine', f * 2, 0.03) }
  }
  spring() { this.tick(1500, 0.12); this.boing(300, 0.6, 0.3, 15) }
  /** The big one. */
  up() {
    this.boing(233, 0.9, 0.3, 11); this.swish(300, 3800, 0.75, 0.75, 1)
    ;[0, 2, 3, 5, 7].forEach((n, i) => { const f = SCALE[n]!; this.hit(f, 0.42, 0.15, 'triangle', f, 0.04 + i * 0.07); this.hit(f * 2, 0.3, 0.05, 'sine', f * 2, 0.04 + i * 0.07) })
  }
  /** Buttons picked up one after another climb the scale. */
  button() {
    const now = this.ctx.currentTime
    this.run = now - this.lastButton < 1.1 ? Math.min(this.run + 1, SCALE.length - 1) : 0; this.lastButton = now
    const f = SCALE[this.run]! * 2; this.hit(f, 0.16, 0.1, 'triangle', f); this.tick(2600, 0.05)
  }
  /** Knitting coming undone. */
  unravel() { for (let i = 0; i < 9; i++) this.tick(1300 - i * 85, 0.06, 0.02 + i * 0.03); this.swish(2600, 700, 0.32, 0.35, 1.4) }
  bite() { for (let i = 0; i < 4; i++) { this.hit(190, 0.05, 0.32, 'square', 110, i * 0.075); this.swish(2400, 1200, 0.05, 0.5, 1.5, i * 0.075) } }
  squash() { this.hit(420, 0.16, 0.3, 'triangle', 130); this.swish(1500, 300, 0.12, 0.7, 0.8) }
  knock() { this.hit(520, 0.1, 0.3, 'square', 240); this.hit(700, 0.35, 0.14, 'triangle', 1500, 0.03) }
  /** A slide whistle, going down. */
  fall() { this.hit(980, 0.75, 0.2, 'sine', 190); this.hit(1960, 0.75, 0.035, 'sine', 380); this.hit(95, 0.22, 0.6, 'sine', 45, 0.76); this.swish(600, 160, 0.2, 0.7, 0.7, 0.76) }
  rip() { this.swish(1900, 320, 0.3, 1.2, 0.8); this.hit(230, 0.22, 0.5, 'square', 50); for (let i = 0; i < 9; i++) this.tick(500 + Math.random() * 1500, 0.08, 0.1 + Math.random() * 0.5) }
  poke() { this.boing(210 + Math.random() * 90, 0.5, 0.22, 12) }
  swing(way: number) { this.swish(way > 0 ? 400 : 900, way > 0 ? 900 : 400, 0.22, 0.45, 1.2); this.boing(330, 0.24, 0.1, 15, 0.1) }
  place() { [3, 5, 7].forEach((n, i) => this.hit(SCALE[n]! / 2, 0.7, 0.1, 'triangle', SCALE[n]! / 2, i * 0.11)) }
  record() { [0, 2, 3, 5, 7].forEach((n, i) => { const f = SCALE[n]!; this.hit(f, 0.45, 0.14, 'triangle', f, i * 0.085); this.hit(f * 2, 0.3, 0.05, 'sine', f * 2, i * 0.085) }) }
}
