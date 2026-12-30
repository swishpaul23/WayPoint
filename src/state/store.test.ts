import { beforeAll, describe, expect, it } from 'vitest'
import { setCatalog } from '../data/catalog'
import { SAMPLE_ADMITTED, SAMPLE_ATTEMPTS, SAMPLE_PROFILE, SAMPLE_PROGRAMS } from '../data/sample'
import { DEMO_CATALOG } from '../demo/catalog'
import { initial, planOf, reducer, rulesOf, type State } from './store'

beforeAll(() => setCatalog(DEMO_CATALOG))

// The app starts blank when accounts are set up, as they are in the production build. So name the student here.
const sample: State = { ...initial, profile: SAMPLE_PROFILE, attempts: SAMPLE_ATTEMPTS, programs: SAMPLE_PROGRAMS, admittedTo: SAMPLE_ADMITTED }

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
    const later = reducer(on(sample), { type: 'profile', profile: { graduation: '2030-1' } })
    expect(planOf(later).upcoming.at(-1)).toBe('2030-1')
    expect(planOf(later).attempts).not.toEqual(planOf(on(sample)).attempts)
  })
  it('keeps a course where the student drags it', () => {
    const moved = reducer(on(sample), { type: 'moveDraft', code: 'BUS 312', term: '2028-1' })
    expect(termOf(moved, 'BUS 312')).toBe('2028-1')
    expect(moved.attempts.some((a) => a.code === 'BUS 312')).toBe(true)
  })
  it('swaps a co-op term it placed for the one the student marks', () => {
    const s = reducer(on(sample), { type: 'auto', auto: { coops: 1 } })
    expect(Object.keys(planOf(s).coop)).toEqual([expect.stringMatching(/-4$/)])
    const marked = reducer(s, { type: 'startCoop', term: '2027-7' })
    expect(Object.keys(planOf(marked).coop)).toEqual(['2027-7'])
  })
  it('waits for a graduation term', () => {
    expect(planOf(reducer(on(sample), { type: 'profile', profile: { graduation: '' } })).plan).toBeNull()
  })
})

describe('programs', () => {
  it('forgets moves that belonged to a program the student left', () => {
    const s = { ...sample, overrides: { 'bus-major:wqb:BISC 100': 'b-more', 'cmpt-minor:CMPT 310': 'upper' } }
    expect(reducer(s, { type: 'programs', programs: ['sfu-major', 'bus-major'], admittedTo: {} }).overrides).toEqual({ 'bus-major:wqb:BISC 100': 'b-more' })
  })
  it('puts business students in Beedie, from the term they got in', () => {
    const rules = rulesOf({ ...sample, admittedTo: { beedie: '2025-7' } })
    expect(rules.programs).toContain('beedie')
    expect(rules.admitted).toEqual({ sfu: '2024-7', beedie: '2025-7', 'bus-major': '2025-7' })
    expect(rulesOf({ ...sample, programs: ['sfu-major', 'cmpt-minor'], admittedTo: {} }).programs).not.toContain('beedie')
  })
  it('loads a record saved before programs existed', () => {
    const { programs: _p, admittedTo: _a, ...old } = { profile: SAMPLE_PROFILE, attempts: [], coop: {}, overrides: {}, auto: { on: false, summers: false, coops: 0 }, programs: [], admittedTo: {} }
    expect(reducer(sample, { type: 'hydrate', name: 'x', record: old })).toMatchObject({ programs: [], admittedTo: {} })
  })
})
