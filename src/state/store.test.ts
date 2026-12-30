import { describe, expect, it } from 'vitest'
import { initial, planOf, reducer, type State } from './store'

const on = (s: State): State => reducer(s, { type: 'auto', auto: { on: true } })
const termOf = (s: State, code: string) => planOf(s).attempts.find((a) => a.state === 'draft' && a.code === code)?.term

describe('auto plan in the app', () => {
  it('changes nothing until it is on, and nothing is left behind when it is off', () => {
    expect(planOf(initial).plan).toBeNull()
    expect(planOf(initial).attempts).toBe(initial.attempts)
    const off = reducer(on(initial), { type: 'auto', auto: { on: false } })
    expect(off.attempts).toEqual(initial.attempts)
  })
  it('makes a new plan when the graduation term changes', () => {
    const later = reducer(on(initial), { type: 'profile', profile: { graduation: '2029-7' } })
    expect(planOf(later).upcoming.at(-1)).toBe('2029-7')
    expect(planOf(later).attempts).not.toEqual(planOf(on(initial)).attempts)
  })
  it('keeps a course where the student drags it', () => {
    const moved = reducer(on(initial), { type: 'moveDraft', code: 'BUS 272', term: '2028-1' })
    expect(termOf(moved, 'BUS 272')).toBe('2028-1')
    expect(moved.attempts.some((a) => a.code === 'BUS 272')).toBe(true)
  })
  it('swaps a co-op term it placed for the one the student marks', () => {
    const s = reducer(on(initial), { type: 'auto', auto: { coops: 1 } })
    expect(Object.keys(planOf(s).coop)).toEqual(['2027-4'])
    const marked = reducer(s, { type: 'startCoop', term: '2027-7' })
    expect(Object.keys(planOf(marked).coop)).toEqual(['2027-7'])
  })
  it('waits for a graduation term', () => {
    expect(planOf(reducer(on(initial), { type: 'profile', profile: { graduation: '' } })).plan).toBeNull()
  })
})
