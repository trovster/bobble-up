/** A bot that climbs like a person: it sees where it is late, misjudges where to land, and changes its mind at most ten times a second. */
export function climber(TUNE, { at, apart }, { delay = 0.15, miss = 0, random = Math.random, only } = {}) {
  const seen = [], g = TUNE.gravity
  let tick = 0, side = 0
  /** Would going straight there meet a moth? */
  const bitten = (run, dx, wait) => !run.bobble && !run.soaring && run.world.moths.some(m => {
    for (let t = 0.05; t < wait; t += 0.05) {
      const y = run.y + run.vy * t - g * t * t / 2, x = Math.sign(dx) * Math.min(Math.abs(dx), TUNE.speed * 0.85 * t)
      if (Math.hypot(apart(at(m, run.time + t), run.x + x), m.y - y - 1.5) < 1.75) return true
    }
    return false
  })
  return run => {
    seen.push({ x: run.x, vx: run.vx })
    if (tick++ % 6) return side
    const me = seen[Math.max(0, seen.length - 1 - Math.round(delay * 60))]
    const x = run.x - (run.vx - me.vx) * delay * 0.5 // people do allow for how fast they are going
    let best, wait = 0
    for (const s of run.world.steps) {
      if (s.gone || s.y < run.floor || (only !== undefined && s.id !== only)) continue
      const under = run.vy * run.vy - 2 * g * (s.y - run.y)
      if (under < 0 || (best && s.y <= best.y)) continue
      const t = (run.vy + Math.sqrt(under)) / g
      if (t < 0.03) continue
      const to = s.kind === 'ground' ? 0 : apart(at(s, run.time + t), x)
      if (Math.abs(to) - s.half < TUNE.speed * 0.9 * t - 0.4 && (only !== undefined || !bitten(run, to, t))) { best = s; wait = t }
    }
    if (!best || best.kind === 'ground') return side = 0
    const to = apart(at(best, run.time + wait), x) + (random() - 0.5) * miss, stop = run.vx * Math.abs(run.vx) / (2 * TUNE.brake)
    side = Math.abs(to - stop) < Math.max(0.3, best.half * 0.6) ? 0 : Math.sign(to - stop)
    return side
  }
}
