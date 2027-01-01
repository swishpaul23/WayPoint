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
