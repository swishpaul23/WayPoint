import { beforeAll, describe, expect, it } from 'vitest'
import type { StudentRecord } from '../../server/record'
import { findCourse, programsFor, setCatalog } from '../data/catalog'
import { SAMPLE_ADMITTED, SAMPLE_ATTEMPTS, SAMPLE_PROFILE, SAMPLE_PROGRAMS } from '../data/sample'
import { DEMO_CATALOG } from '../demo/catalog'
import { suggest } from '../data/suggest'
import { AUTO_OFF } from '../engine/autoplan'
import { checkPlacement } from '../engine/rules'
import { checkPlan, createPlan } from './createPlan'
import { initial, reducer, rulesOf, seasonal, standInsOf, type State } from './store'

beforeAll(() => setCatalog(DEMO_CATALOG))

// The app starts blank when accounts are set up, as they are in the production build. So name the student here.
const sample: State = { ...initial, profile: SAMPLE_PROFILE, attempts: SAMPLE_ATTEMPTS, programs: SAMPLE_PROGRAMS, admittedTo: SAMPLE_ADMITTED }

const want = { graduation: '2028-7', summers: false, coops: 0, load: 15 }
const planned = (s: State, over = {}): State => {
  const { plan: _, ...next } = createPlan(s, { ...want, ...over })
  return reducer(s, { type: 'plan', ...next, graduation: want.graduation })
}
const termOf = (s: State, code: string) => s.attempts.find((a) => a.state === 'draft' && a.code === code)?.term
const problems = (s: State) => s.attempts.filter((a) => a.state === 'draft' && a.term && findCourse(a.code)
  && checkPlacement(findCourse(a.code)!, a.term, { ...rulesOf(s), attempts: [...rulesOf(s).attempts, ...standInsOf(s.auto.slots)] }).light === 'red').map((a) => a.code)

describe('creating a plan', () => {
  it('saves courses as ordinary drafts, and keeps what the student already put in', () => {
    const s = planned(sample)
    expect(termOf(s, 'BUS 312')).toBeTruthy()
    expect(termOf(s, 'BUS 254')).toBe('2027-1')
    expect(s.auto.added).toContain('BUS 312')
    expect(s.auto.added).not.toContain('BUS 254')
    expect(s.auto.slots.length).toBeGreaterThan(0)
    expect(s.attempts.filter((a) => a.state !== 'draft')).toEqual(sample.attempts.filter((a) => a.state !== 'draft'))
  })
  it('moves a course that was placed before its prerequisites', () => {
    expect(problems(sample)).toContain('BUS 360W')
    expect(problems(planned(sample))).toEqual([])
  })
  it('replaces the last plan instead of piling up, but keeps a course the student moved', () => {
    const first = planned(sample)
    const again = planned(first)
    expect(again.attempts.length).toBe(first.attempts.length)
    expect(again.auto.slots).toEqual(first.auto.slots)
    const moved = reducer(first, { type: 'moveItem', id: 'BUS 478', term: '2028-7', order: ['BUS 478'] })
    expect(moved.auto.added).not.toContain('BUS 478')
    expect(termOf(planned(moved), 'BUS 478')).toBe('2028-7')
  })
  it('moves nothing else when the student moves one course', () => {
    const s = planned(sample)
    const moved = reducer(s, { type: 'moveItem', id: 'BUS 312', term: '2028-1', order: ['BUS 312'] })
    expect(moved.attempts.filter((a) => a.code !== 'BUS 312')).toEqual(s.attempts.filter((a) => a.code !== 'BUS 312'))
  })
  it('follows the course load asked for', () => {
    const s = createPlan(sample, { ...want, graduation: '2030-7', load: 12 })
    const loads = s.plan.study.map((t) => [...s.attempts, ...s.auto.slots].filter((x) => x.term === t).reduce((n, x) => n + x.credits, 0))
    expect(s.plan).toMatchObject({ ok: true })
    expect(Math.max(...loads)).toBeLessThanOrEqual(12)
  })
  it('never goes over the course load, even when the student already put too much in a term', () => {
    const full: State = { ...sample, attempts: [...sample.attempts.filter((a) => a.state !== 'draft'), ...['BUS 254', 'BUS 303', 'BUS 312', 'BUS 393', 'BUS 373'].map((code) => ({ code, title: code, credits: 3, term: '2027-1', state: 'draft' as const }))] }
    for (const graduation of ['2028-1', '2028-7', '2030-7']) {
      const s = createPlan(full, { ...want, graduation, load: 12 })
      for (const t of new Set(s.attempts.map((a) => a.term)))
        if (t && t > '2026-7') expect([...s.attempts, ...s.auto.slots].filter((x) => x.term === t).reduce((n, x) => n + x.credits, 0), `${graduation} ${t}`).toBeLessThanOrEqual(12)
      for (const code of ['BUS 303', 'BUS 393']) expect(s.attempts.some((a) => a.code === code && a.state === 'draft')).toBe(true)
    }
  })
  it('moves a date that doesn’t fit to the soonest that does, and says what would keep it', () => {
    const c = checkPlan(sample, { ...want, graduation: '2028-7', load: 9 })
    expect(c.moved).toBe(true)
    expect(c.graduation > '2028-7').toBe(true)
    expect(c.next.plan.ok).toBe(true)
    expect(c.keepWith).toBe(15)
    expect(checkPlan(sample, want)).toMatchObject({ moved: false, graduation: '2028-7' })
  })
  it('adds co-op terms, and the next plan can drop them', () => {
    const s = planned(sample, { coops: 1 })
    expect(Object.keys(s.coop)).toEqual([expect.stringMatching(/-4$/)])
    expect(planned(s).coop).toEqual({})
    const kept = reducer(s, { type: 'pickCoopCourse', term: Object.keys(s.coop)[0]!, course: 'CO-OP 1 · Practicum I' })
    expect(Object.keys(planned(kept, { coops: 1 }).coop)).toEqual(Object.keys(s.coop))
  })
  it('doesn’t reach into engineering for a prerequisite the student’s own programs cover', () => {
    expect(planned(sample).attempts.map((a) => a.code)).not.toContain('ENSC 280')
  })
  it('loads settings saved before plans were kept', () => {
    const old = { profile: SAMPLE_PROFILE, attempts: [], coop: {}, overrides: {}, auto: { on: true, summers: true, coops: 1 } } as unknown as StudentRecord
    expect(reducer(sample, { type: 'hydrate', name: 'x', record: old }).auto).toMatchObject({ summers: true, load: 15, slots: [] })
  })
})

describe('courses the student enrolled in', () => {
  const enrol = (s: State, ...codes: string[]) => codes.reduce((x, code) => reducer(x, { type: 'enrol', code, on: true }), s)
  const load = (s: { attempts: State['attempts']; auto: State['auto'] }, term: string) => [...s.attempts, ...s.auto.slots].filter((x) => x.term === term).reduce((n, x) => n + x.credits, 0)
  const stateOf = (s: { attempts: State['attempts'] }, code: string) => s.attempts.filter((a) => a.code === code && a.state !== 'completed').map((a) => [a.state, a.term])

  it('marks and unmarks a course in the next term, and no other', () => {
    const s = enrol(sample, 'BUS 254')
    expect(stateOf(s, 'BUS 254')).toEqual([['enrolled', '2027-1']])
    expect(stateOf(reducer(s, { type: 'enrol', code: 'BUS 254', on: false }), 'BUS 254')).toEqual([['draft', '2027-1']])
    const later = reducer(sample, { type: 'moveDraft', code: 'BUS 254', term: '2027-7' })
    expect(enrol(later, 'BUS 254')).toEqual(later)
  })
  it('never moves them in a new plan, and counts their credits', () => {
    // BUS 360W needs BUS 300 first, which is for SFU to worry about once they've let the student in.
    const s = enrol(sample, 'BUS 360W', 'CMPT 353', 'BUS 254')
    for (const load_ of [9, 12, 15]) {
      const made = createPlan(s, { ...want, graduation: '2031-7', load: load_ })
      expect(stateOf(made, 'BUS 360W')).toEqual([['enrolled', '2027-1']])
      expect(load(made, '2027-1')).toBeLessThanOrEqual(Math.max(load_, 10))
      expect(made.plan.ok).toBe(true)
    }
  })
  it('keeps them when the last plan put them there', () => {
    const first = planned(sample)
    const code = first.auto.added.find((c) => termOf(first, c) === '2027-1')!
    const again = planned(enrol(first, code))
    expect(stateOf(again, code)).toEqual([['enrolled', '2027-1']])
  })
  it('doesn’t add the same course twice, or move it with the rest', () => {
    const s = enrol(sample, 'BUS 254')
    expect(reducer(s, { type: 'addDraft', code: 'BUS 254', term: '2027-7' })).toEqual(s)
    expect(stateOf(reducer(s, { type: 'moveDraft', code: 'BUS 254', term: null }), 'BUS 254')).toEqual([['enrolled', '2027-1']])
  })
})

describe('open choices', () => {
  const ideasFor = (s: State) => suggest(s.auto.slots, programsFor(s.programs, s.profile.admitted, s.admittedTo), { ...rulesOf(s), attempts: [...rulesOf(s).attempts, ...standInsOf(s.auto.slots)] }, seasonal())
  it('suggests courses that count, run that term, and aren’t planned already', () => {
    const s = planned(sample)
    const ideas = ideasFor(s)
    const mine = new Set(s.attempts.filter((a) => a.grade !== 'D').map((a) => a.code))
    for (const slot of s.auto.slots) {
      const codes = ideas.get(slot.code)!.map((x) => x.course.code)
      expect(codes.length, slot.area).toBeGreaterThan(0)
      for (const code of codes) { expect(mine.has(code), code).toBe(false); expect(seasonal()(code, slot.term!), `${code} ${slot.term}`).toBe(true) }
    }
    const people = s.auto.slots.find((x) => x.area === 'Managing people')!
    expect(ideas.get(people.code)!.map((x) => x.course.code).every((c) => ['BUS 374', 'BUS 381'].includes(c))).toBe(true)
  })
  it('only ever sits in a term, never under Unassigned', () => {
    const tight = createPlan(sample, { graduation: '2027-7', summers: false, coops: 0, load: 9 })
    expect(tight.plan.unplaced.length).toBeGreaterThan(0)
    expect(tight.auto.slots.every((x) => x.term)).toBe(true)
    const s = planned(sample)
    const id = `#${s.auto.slots[0]!.code}`
    expect(reducer(s, { type: 'moveItem', id, term: null, order: [] }).auto.slots).toEqual(s.auto.slots)
    const old = { ...s, auto: { ...s.auto, slots: [...s.auto.slots, { ...s.auto.slots[0]!, code: 'OLD 1XX', term: null }] } } as unknown as StudentRecord
    expect(reducer(sample, { type: 'hydrate', name: 'x', record: old }).auto.slots).toEqual(s.auto.slots)
  })
  it('moves to a later term with room when its term becomes co-op', () => {
    const s = { ...planned(sample), profile: { ...SAMPLE_PROFILE, graduation: '2029-7' } }
    const slot = s.auto.slots.find((x) => x.term === '2027-1')!
    const after = reducer(s, { type: 'startCoop', term: '2027-1' })
    const moved = after.auto.slots.find((x) => x.code === slot.code)!
    expect(moved.term > '2027-1').toBe(true)
    expect([...after.attempts, ...after.auto.slots].filter((x) => x.term === moved.term).reduce((n, x) => n + x.credits, 0)).toBeLessThanOrEqual(15)
  })
  it('turns a choice into the course picked for it', () => {
    const s = planned(sample)
    const slot = s.auto.slots.find((x) => x.area === 'Managing people')!
    const next = reducer(s, { type: 'addDraft', code: 'BUS 381', term: slot.term, slot: slot.code })
    expect(next.auto.slots).toHaveLength(s.auto.slots.length - 1)
    expect(termOf(next, 'BUS 381')).toBe(slot.term)
    // Adding it from the explorer answers the same choice.
    expect(reducer(s, { type: 'addDraft', code: 'BUS 381', term: '2028-7' }).auto.slots.some((x) => x.area === 'Managing people')).toBe(false)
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
    const { programs: _p, admittedTo: _a, ...old } = { profile: SAMPLE_PROFILE, attempts: [], coop: {}, overrides: {}, auto: AUTO_OFF, programs: [], admittedTo: {} }
    expect(reducer(sample, { type: 'hydrate', name: 'x', record: old })).toMatchObject({ programs: [], admittedTo: {} })
  })
})
