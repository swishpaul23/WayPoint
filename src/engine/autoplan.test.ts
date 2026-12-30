import { describe, expect, it } from 'vitest'
import { findCourse, SAME_AS } from '../data/catalog'
import { DEGREE_CREDITS, PROGRAMS, SAMPLE_ATTEMPTS } from '../data/sample'
import { autoPlan, graduationChoices, type Plan, type PlanInput } from './autoplan'
import { checkPlacement } from './rules'
import type { Attempt } from './types'

const START = '2027-1'
const input = (over: Partial<PlanInput> = {}): PlanInput => ({
  programs: PROGRAMS, find: findCourse, ctx: { attempts: SAMPLE_ATTEMPTS, sameAs: SAME_AS }, overrides: {},
  pinnedCoop: [], start: START, end: '2028-1', summers: false, coops: 0, degreeCredits: DEGREE_CREDITS, ...over,
})
const without = (...codes: string[]) => SAMPLE_ATTEMPTS.filter((a) => !(a.state === 'draft' && codes.includes(a.code)))
const draft = (code: string, term: string | null): Attempt => ({ code, title: code, credits: 3, term, state: 'draft' })
const withCtx = (attempts: Attempt[], transferCredits = 0) => ({ attempts, sameAs: SAME_AS, transferCredits })
const termOf = (p: Plan, code: string) => p.attempts.find((a) => a.state === 'draft' && a.code === code)?.term
const load = (p: Plan, term: string) =>
  [...p.attempts.filter((a) => a.state === 'draft' && a.term === term), ...(p.slots[term] ?? [])].reduce((n, x) => n + x.credits, 0)
const isSummer = (t: string) => t.endsWith('-4')

describe('auto plan', () => {
  it('fits every missing requirement and the open credits before graduation', () => {
    const p = autoPlan(input())
    expect(p.ok).toBe(true)
    for (const code of ['CS 499', 'BUS 251', 'BUS 272', 'BUS 312', 'BUS 360W']) expect(termOf(p, code)).toBeTruthy()
    // 72 earned + 12 in progress leaves 36, plus 3 to retake MATH 232
    expect(['2027-1', '2027-7', '2028-1'].reduce((n, t) => n + load(p, t), 0)).toBeGreaterThanOrEqual(39)
  })
  it('retakes a course whose grade was too low', () => {
    expect(termOf(autoPlan(input()), 'MATH 232')).toBeTruthy()
  })
  it('adds prerequisites that no requirement names', () => {
    const p = autoPlan(input())
    expect(termOf(p, 'ECON 103')! < termOf(p, 'BUS 312')!).toBe(true)
  })
  it('never places a course the rules engine would flag red', () => {
    for (const over of [{}, { summers: true, coops: 2, end: '2029-1' }, { coops: 3, end: '2030-1' }]) {
      const p = autoPlan(input(over))
      expect(p.ok).toBe(true)
      for (const a of p.attempts.filter((x) => x.state === 'draft'))
        expect([a.code, checkPlacement(findCourse(a.code)!, a.term!, withCtx(p.attempts)).light]).not.toEqual([a.code, 'red'])
    }
  })
  it('keeps summers free of classes unless asked', () => {
    const terms = (summers: boolean) => {
      const p = autoPlan(input({ summers, end: '2029-1' }))
      return ['2027-4', '2028-4'].map((t) => load(p, t))
    }
    expect(terms(false)).toEqual([0, 0])
    expect(Math.min(...terms(true))).toBeGreaterThan(0)
  })
  it('changes with the graduation date and spreads the load', () => {
    const near = autoPlan(input())
    const far = autoPlan(input({ end: '2029-1' }))
    expect(load(near, START)).toBeGreaterThan(load(far, START))
    const loads = ['2027-1', '2027-7', '2028-1', '2028-7', '2029-1'].map((t) => load(far, t))
    expect(Math.max(...loads) - Math.min(...loads)).toBeLessThanOrEqual(6)
  })
  it('stays at 15 credits when it can and never passes 18', () => {
    for (const { term } of graduationChoices(input(), ['2027-7', '2028-1', '2028-7', '2029-1'])) {
      const p = autoPlan(input({ end: term }))
      const most = Math.max(...['2027-1', '2027-7', '2028-1', '2028-7', '2029-1'].map((t) => load(p, t)))
      expect(most).toBeLessThanOrEqual(p.heavy ? 18 : 15)
    }
  })
})

describe('co-op terms', () => {
  it('uses a free summer first, and never the next or last term', () => {
    expect(autoPlan(input({ coops: 1 })).autoCoop).toEqual(['2027-4'])
    const p = autoPlan(input({ coops: 3, end: '2030-1' }))
    expect(p.autoCoop).toHaveLength(3)
    expect(p.autoCoop.every(isSummer)).toBe(true)
  })
  it('alternates work and study when summers are in use', () => {
    const p = autoPlan(input({ coops: 3, summers: true, end: '2029-7' }))
    expect(p.ok).toBe(true)
    expect(p.autoCoop).not.toContain(START)
    expect(p.autoCoop).not.toContain('2029-7')
    const order = ['2027-1', '2027-4', '2027-7', '2028-1', '2028-4', '2028-7', '2029-1', '2029-4', '2029-7']
    const at = p.autoCoop.map((t) => order.indexOf(t))
    expect(at.every((x, i) => i === 0 || x - at[i - 1]! > 1)).toBe(true)
  })
  it('counts a term the student marked, so it only adds the rest', () => {
    const p = autoPlan(input({ coops: 2, end: '2029-1', pinnedCoop: ['2027-7'] }))
    expect(p.autoCoop).toHaveLength(1)
    expect(p.autoCoop).not.toContain('2027-7')
    expect(load(p, '2027-7')).toBeLessThanOrEqual(3)
  })
  it('says so when the co-op terms do not fit', () => {
    expect(autoPlan(input({ coops: 5 })).ok).toBe(false)
  })
})

describe('the student’s own choices', () => {
  it('leaves a placed course where it is and works around it', () => {
    const p = autoPlan(input({ end: '2029-1', ctx: withCtx([...without('CS 310'), draft('CS 310', '2028-1')]) }))
    expect(termOf(p, 'CS 310')).toBe('2028-1')
    expect(termOf(p, 'CS 499')! > '2028-1').toBe(true)
  })
  it('finds a term for an unassigned course', () => {
    const p = autoPlan(input({ ctx: withCtx([...SAMPLE_ATTEMPTS, draft('CRIM 101', null)]) }))
    expect(termOf(p, 'CRIM 101')).toBeTruthy()
  })
  it('brings a course back when it was placed after graduation', () => {
    const p = autoPlan(input({ ctx: withCtx([...without('CS 310'), draft('CS 310', '2029-1')]) }))
    expect(termOf(p, 'CS 310')! <= '2028-1').toBe(true)
  })
  it('plans fewer open spots for transfer credits', () => {
    const open = (p: Plan) => Object.values(p.slots).flat().reduce((n, s) => n + s.credits, 0)
    expect(open(autoPlan(input()))).toBeGreaterThan(open(autoPlan(input({ ctx: withCtx(SAMPLE_ATTEMPTS, 9) }))))
  })
})

describe('graduation choices', () => {
  it('marks dates that are too soon and leaves later ones open', () => {
    const terms = ['2027-1', '2027-4', '2027-7', '2028-1', '2028-7']
    const choices = graduationChoices(input(), terms)
    // No summer classes, so nobody finishes in summer.
    expect(choices.map((c) => c.term)).toEqual(['2027-1', '2027-7', '2028-1', '2028-7'])
    expect(choices[0]!.fit).toBe('too_soon')
    expect(choices.at(-1)!.fit).toBe('ok')
  })
  it('says what is left out when the date is too soon', () => {
    const p = autoPlan(input({ end: '2027-1' }))
    expect(p.ok).toBe(false)
    expect(p.attempts.some((a) => a.code === 'CS 499' && a.term === null)).toBe(true)
    expect(load(p, START)).toBeGreaterThan(15)
  })
  it('handles a student with no courses yet', () => {
    const p = autoPlan(input({ ctx: withCtx([]), end: '2030-7' }))
    expect(p.ok).toBe(true)
    expect(autoPlan(input({ ctx: withCtx([]), end: '2028-7' })).ok).toBe(false)
  })
})
