import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { modules } from './harness.mjs'

const kept = new Map()
globalThis.localStorage = { getItem: k => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)) }
const { server, result: [S] } = await modules(['Storage'])
after(() => server.close())

test('it remembers', () => {
  assert.deepEqual([S.readBest(), S.readButtons(), S.readHead(), S.readMuted()], [0, 0, 0, false])
  S.saveBest(123.4); S.saveButtons(61); S.saveHead('mitten'); S.saveMuted(true)
  assert.deepEqual([S.readBest(), S.readButtons(), S.readHead(), S.readMuted()], [123.4, 61, 5, true])
})
test('bad saved data starts fresh', () => {
  for (const bad of ['{', 'null', '-5', 'NaN', 'Infinity', '']) {
    kept.set('bobble-up:best', bad); kept.set('bobble-up:buttons', bad); kept.set('bobble-up:head', bad)
    assert.deepEqual([S.readBest(), S.readButtons(), S.readHead()], [0, 0, 0], bad)
  }
})
