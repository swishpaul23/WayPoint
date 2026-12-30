import { describe, expect, it } from 'vitest'
import { SAMPLE_ATTEMPTS, SAMPLE_PROFILE } from '../data/sample'
import { initial, planOf, reducer, type State } from './store'

// The app starts blank when accounts are set up, as they are in the production build. So name the student here.
const sample: State = { ...initial, profile: SAMPLE_PROFILE, attempts: SAMPLE_ATTEMPTS }

const on = (s: State): State => reducer(s, { type: 'auto', auto: { on: true } })
const termOf = (s: State, code: string) => planOf(s).attempts.find((a) => a.state === 'draft' && a.code === code)?.term

describe('auto plan in the app', () => {
  it('changes nothing until it is on, and nothing is left behind when it is off', () => {
    expect(planOf(sample).plan).toBeNull()
    expect(planOf(sample).attempts).toBe(sample.attempts)
    const off = reducer(on(sample), { type: 'auto', auto: { on: false } })
    expect(off.attempts).toEqual(sample.attempts)
  })
  it('makes a new plan when the graduation term changes', () => {
    const later = reducer(on(sample), { type: 'profile', profile: { graduation: '2029-7' } })
    expect(planOf(later).upcoming.at(-1)).toBe('2029-7')
    expect(planOf(later).attempts).not.toEqual(planOf(on(sample)).attempts)
  })
  it('keeps a course where the student drags it', () => {
    const moved = reducer(on(sample), { type: 'moveDraft', code: 'BUS 272', term: '2028-1' })
    expect(termOf(moved, 'BUS 272')).toBe('2028-1')
    expect(moved.attempts.some((a) => a.code === 'BUS 272')).toBe(true)
  })
  it('swaps a co-op term it placed for the one the student marks', () => {
    const s = reducer(on(sample), { type: 'auto', auto: { coops: 1 } })
    expect(Object.keys(planOf(s).coop)).toEqual(['2027-4'])
    const marked = reducer(s, { type: 'startCoop', term: '2027-7' })
    expect(Object.keys(planOf(marked).coop)).toEqual(['2027-7'])
  })
  it('waits for a graduation term', () => {
    expect(planOf(reducer(on(sample), { type: 'profile', profile: { graduation: '' } })).plan).toBeNull()
  })
})
