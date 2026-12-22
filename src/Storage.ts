import { HEADS } from './heads.ts'
import type { HeadId } from './heads.ts'

const NS = 'bobble-up:'
const read = (key: string) => { try { return localStorage.getItem(NS + key) } catch { return null } }
const write = (key: string, value: string) => { try { localStorage.setItem(NS + key, value) } catch { /* Storage may be full or switched off. */ } }
/** Anything that isn't a sensible number starts fresh. */
const number = (key: string) => { const v = Number(read(key)); return Number.isFinite(v) && v > 0 ? v : 0 }

export const readBest = () => number('best')
export const saveBest = (metres: number) => write('best', String(metres))
/** Every button ever collected. They unlock heads, and are never spent. */
export const readButtons = () => Math.floor(number('buttons'))
export const saveButtons = (count: number) => write('buttons', String(count))
export const readHead = () => Math.max(0, HEADS.findIndex(h => h.id === read('head')))
export const saveHead = (id: HeadId) => write('head', id)
export const readMuted = () => read('muted') === '1'
export const saveMuted = (muted: boolean) => write('muted', muted ? '1' : '0')
