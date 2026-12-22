import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { climber } from './climber.mjs'
import { modules } from './harness.mjs'

let server, W, World, Run, TUNE, mulberry32
before(async () => {
  const m = await modules(['sim/World', 'sim/Run', 'sim/Noise'])
  server = m.server; W = m.result[0]; World = W.World; ({ Run, TUNE } = m.result[1]); ({ mulberry32 } = m.result[2])
})
after(() => server.close())

/** A run standing on nothing, with only the given things in it. */
function scene({ steps = [], moths = [], ...state }) {
  const events = [], run = new Run(1, e => events.push(e))
  run.world.fill = () => {}
  run.world.steps = steps.map((s, i) => ({ id: i, kind: 'cushion', x: 0, y: 5, half: 1, swing: 0, pace: 0, phase: 0, spring: false, gone: false, ...s }))
  run.world.moths = moths.map((m, i) => ({ id: 100 + i, x: 0, y: 8, swing: 0, pace: 0, phase: 0, gone: false, ...m })); run.world.buttons = []
  Object.assign(run, { y: 5.05, vy: -5, ...state })
  return { run, events, step: (n = 1, side = 0) => { for (let i = 0; i < n; i++) run.step(side) } }
}

describe('the tower can be climbed', () => {
  test('every step is within a plain jump of the one below', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const world = new World(seed); world.fill(600)
      const main = world.steps.filter((s, i, all) => i === 0 || !all.slice(0, i).some(b => b.y >= s.y)) // each one higher than all before it
      for (let i = 1; i < main.length; i++) {
        const below = main[i - 1], next = main[i]
        assert.ok(next.y - below.y < 3, `seed ${seed}: a gap of ${next.y - below.y} at ${below.y}`)
        let there = false
        // Riders wait for a ruler to come round, so any moment will do.
        for (let wait = 0; wait < 8 && !there; wait += 0.4) {
          const run = new Run(seed, e => { there ||= e.type === 'bounce' && e.step.id === next.id }); run.world.fill = () => {}; run.world.steps = [{ ...below, gone: false }, { ...next, gone: false }]; run.world.moths = []; run.world.buttons = []
          Object.assign(run, { time: wait, x: W.at(below, wait), y: below.y, vy: TUNE.jump, peak: below.y, floor: below.y - 9 })
          const climb = climber(TUNE, W, { delay: 0.1, only: next.id })
          for (let t = 0; t < 70 && !there; t++) run.step(climb(run))
        }
        assert.ok(there, `seed ${seed}: can't get from ${below.y.toFixed(1)} to ${next.y.toFixed(1)}`)
      }
    }
  })
  test('a clumsy player gets past the first place, and a good one reaches the clouds', () => {
    const middle = options => Array.from({ length: 31 }, (_, i) => {
      const random = mulberry32(i + 1), run = new Run(i + 1), climb = climber(TUNE, W, { ...options, random })
      while (!run.end && run.time < 240) run.step(climb(run))
      return run.height
    }).sort((a, b) => a - b)[15]
    const clumsy = middle({ delay: 0.3, miss: 2.4 }), good = middle({ delay: 0.12, miss: 0.3 })
    assert.ok(clumsy > 60 && clumsy < 180, `clumsy: ${clumsy}`); assert.ok(good > 150, `good: ${good}`)
  })
  test('the same seed gives the same tower, however it is built', () => {
    const a = new World(7), b = new World(7); a.fill(300); for (let y = 0; y <= 300; y += 3) b.fill(y)
    b.fill(300)
    assert.deepEqual(a.steps, b.steps); assert.deepEqual(a.moths, b.moths); assert.deepEqual(a.buttons, b.buttons)
    const c = new World(8); c.fill(300); assert.notDeepEqual(a.steps, c.steps)
  })
  test('nothing sticks out past the tapes, and harder things wait their turn', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const w = new World(seed); w.fill(500)
      for (const s of w.steps.slice(1)) assert.ok(Math.abs(s.x) + s.half + s.swing <= W.HALF - 0.5, JSON.stringify(s))
      for (const m of w.moths) assert.ok(Math.abs(m.x) + m.swing < W.HALF && m.y > 80)
      assert.ok(w.steps.every(s => (s.kind !== 'ruler' || s.y > 60) && (s.kind !== 'loose' || s.y > 140)))
    }
  })
})

describe('landing', () => {
  test('it bounces from above and passes through from below', () => {
    const a = scene({ steps: [{}] }); a.step(); assert.equal(a.run.vy, TUNE.jump); assert.equal(a.run.y, 5)
    const b = scene({ steps: [{}], y: 4.9, vy: 10 }); b.step(3); assert.ok(b.run.y > 5 && b.run.vy < 10); assert.equal(b.events.length, 0)
  })
  test('a jump is 3.3 m, a spring 7.5 m and a bobble up 14 m', () => {
    const top = state => { const s = scene({ steps: [{ spring: !!state.spring }], bobble: state.bobble ?? 0 }); s.step(); let y = 0; while (s.run.vy > 0) { s.step(); y = s.run.y } return y - 5 }
    for (const [state, height] of [[{}, 3.3], [{ spring: true }, 7.5], [{ bobble: 2 }, 14]]) assert.ok(Math.abs(top(state) - height) < 0.3, `${top(state)} for ${height}`)
  })
  test('a steady head grows the bobble, a wobbly one doesn\'t, and the third grow launches', () => {
    const { run, events, step } = scene({ steps: [{}], bobble: 1 })
    step(); assert.equal(run.bobble, 2); assert.equal(events.at(-1).steady, true)
    const w = scene({ steps: [{}], bobble: 2, sway: 0.5 }); w.step(); assert.equal(w.run.bobble, 2); assert.equal(w.events.at(-1).steady, false)
    const u = scene({ steps: [{}], bobble: 2 }); u.step(); assert.equal(u.run.bobble, 0); assert.equal(u.run.ups, 1); assert.equal(u.events.at(-1).up, true)
  })
  test('a swinging head is wobbly even as it passes the middle', () => {
    const { events, step } = scene({ steps: [{}], sway: 0, swinging: 5 }); step(); assert.equal(events.at(-1).steady, false)
  })
  test('bouncing on the spot earns nothing', () => {
    const { run, step } = scene({ steps: [{}] }); step(300); assert.equal(run.bobble, 1); assert.equal(run.ups, 0)
  })
  test('steering hard shakes the head, and half a second later it is steady again', () => {
    const { run, step } = scene({ y: 90, vy: 0, floor: -999 })
    step(15, 1); assert.ok(run.wobble > TUNE.steady * 1.5, String(run.wobble)); assert.ok(run.sway < 0, 'it lags behind')
    step(32, 1); assert.ok(run.wobble < TUNE.steady, String(run.wobble))
  })
  test('a step that has left the picture can\'t be landed on', () => {
    const above = scene({ steps: [{}], floor: 4.99 }); above.step(); assert.equal(above.run.vy, TUNE.jump)
    const below = scene({ steps: [{}], floor: 5.01 }); below.step(120); assert.equal(below.run.end, 'fell'); assert.equal(below.events.length, 1)
  })
  test('loose knitting holds one bounce', () => {
    const { run, step } = scene({ steps: [{ kind: 'loose' }] }); step(); assert.equal(run.vy, TUNE.jump)
    step(200); assert.equal(run.end, 'fell')
  })
})

describe('the rest', () => {
  test('leaving at one side comes back in at the other, and it can land across the join', () => {
    const { run, step } = scene({ steps: [{ x: 4.3 }], x: 4.95, vx: 9, y: 20, vy: 0 }); step(2, 1); assert.ok(run.x < -4)
    const j = scene({ steps: [{ x: 4.3 }], x: -4.9 }); j.step(); assert.equal(j.run.vy, TUNE.jump)
  })
  test('a moth eats the bobble, or ends the run if there is none', () => {
    const hit = state => { const s = scene({ moths: [{ y: 8 }], y: 5.5, vy: 6, ...state }); s.step(8); return s }
    assert.equal(hit({}).run.end, 'moth')
    const saved = hit({ bobble: 2 }); assert.equal(saved.run.end, undefined); assert.equal(saved.run.bobble, 0); assert.equal(saved.events[0].how, 'ate')
    assert.equal(hit({ vy: 25 }).events[0].how, 'knocked')
  })
  test('landing on a moth is a bounce', () => {
    const { run, events, step } = scene({ moths: [{ y: 5 }], y: 6, vy: -8 }); step(8); assert.equal(events[0].how, 'stomped'); assert.ok(run.vy > 0); assert.equal(run.end, undefined)
  })
  test('falling out of the picture ends it, once, and nothing moves after that', () => {
    const { run, events, step } = scene({ y: 30, vy: 0 }); step(400)
    assert.equal(run.end, 'fell'); assert.equal(events.filter(e => e.type === 'end').length, 1)
    const { x, y } = run; step(10, 1); assert.deepEqual([run.x, run.y], [x, y])
  })
  test('each place is announced once, on the way up', () => {
    const places = [], run = new Run(1, e => e.type === 'place' && places.push(e.index)); run.world.fill = () => {}
    for (let y = 0; y < 300; y++) { Object.assign(run, { y, vy: 1 }); run.step(0) }
    assert.deepEqual(places, [1, 2, 3])
  })
})
