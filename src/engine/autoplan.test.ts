import { describe, expect, it } from 'vitest'
import { DEMO_CATALOG } from '../demo/catalog'
import { auditAll, type AuditArea } from './audit'
import { autoPlan, graduationChoices, type Plan, type PlanInput } from './autoplan'
import { toPrograms } from './requirements'
import { checkPlacement, type Context } from './rules'
import type { Attempt, Course, Grade } from './types'

// The real Spring 2027 rules: university, Business major, Finance and the Computing Science minor.
const CODES = ['sfu-major', 'bus-major', 'bus-finance']
const programsOf = (codes: string[]) => codes.flatMap((c) => toPrograms(DEMO_CATALOG.programs.find((p) => p.code === c && p.calendar_term === '2027-1')!))
const courses = new Map<string, Course>(DEMO_CATALOG.courses.map((c) => [c.code, c]))
const find = (code: string) => courses.get(code)
const START = '2027-1'
const ctxOf = (attempts: Attempt[], extra: Partial<Context> = {}): Context => ({ attempts, programs: [...CODES, 'beedie'], admitted: { sfu: '2024-7', beedie: '2025-7', 'bus-major': '2025-7' }, noDegreeUnits: DEMO_CATALOG.noDegreeUnits, ...extra })
const input = (attempts: Attempt[] = [], over: Partial<PlanInput> = {}): PlanInput => ({
  programs: programsOf(CODES), find, ctx: ctxOf(attempts), overrides: {},
  pinnedCoop: [], start: START, end: '2030-7', summers: false, coops: 0, ...over,
})
const took = (code: string, labels = '', grade: Grade = 'B', term = '2026-1'): Attempt =>
  ({ code, title: code, credits: find(code)?.credits ?? 3, term, state: 'completed', grade, atSfu: true, designations: labels ? labels.split(' ') : [] })
const draft = (code: string, term: string | null): Attempt => ({ code, title: code, credits: 3, term, state: 'draft', atSfu: true })

/** Two years in. */
const HALF = [
  took('BUS 201'), took('BUS 203'), took('BUS 217W', 'W'), took('BUS 237'), took('BUS 240'), took('BUS 251', 'Q'), took('BUS 254', 'Q'), took('BUS 272'), took('BUS 275'), took('BUS 232', 'Q'), took('BUS 207'),
  took('ECON 103', 'Q B-Soc'), took('ECON 105', 'Q B-Soc'), took('MATH 157', 'Q'), took('PHIL 100W', 'W B-Hum'), took('IS 101', 'B-Hum'), took('INDG 101', 'B-Soc'), took('BISC 100', 'B-Sci'), took('EASC 101', 'B-Sci'), took('CMNS 110', 'B-Soc'), took('PSYC 100', 'B-Soc'),
]
const termOf = (p: Plan, code: string) => p.attempts.find((a) => a.state === 'draft' && a.code === code)?.term
const load = (p: Plan, term: string) => [...p.attempts, ...p.standIns].filter((a) => a.state === 'draft' && a.term === term).reduce((n, x) => n + x.credits, 0)
const planned = (p: Plan) => [...p.attempts, ...p.standIns].filter((a) => a.state === 'draft').reduce((n, a) => n + a.credits, 0)
const areas = (p: Plan) => Object.values(p.slots).flat().map((s) => s.area)
/** Requirements still short once everything in the plan is done. */
const short = (i: PlanInput, p: Plan) => auditAll(i.programs, { ...i.ctx, attempts: [...p.attempts, ...p.standIns] }).flatMap((x) => x.areas.flatMap(function read(a: AuditArea): string[] {
  return a.children.length ? a.children.flatMap(read) : a.status === 'missing' || (a.status === 'low_grade' && !/gpa/.test(a.id)) ? [a.id] : []
})).filter((id) => !/gpa/.test(id))

describe('auto plan with the real rules', () => {
  it('plans a whole Business degree from nothing, with nothing left missing', () => {
    const i = input()
    const p = autoPlan(i)
    expect(p).toMatchObject({ ok: true, gaps: [], slotsLeft: 0 })
    expect(short(i, p)).toEqual([])
    for (const code of ['BUS 312', 'BUS 217W', 'BUS 478', 'BUS 313', 'BUS 315']) expect(termOf(p, code), code).toBeTruthy()
    expect(planned(p)).toBeGreaterThanOrEqual(120)
    expect(planned(p)).toBeLessThanOrEqual(126)
  })
  it('names the courses a student must take, and leaves real choices to them', () => {
    const p = autoPlan(input(HALF))
    expect(areas(p)).toEqual(expect.arrayContaining(['Managing people', 'Three more finance courses']))
    // BUS 374 or 381 is the student's pick.
    expect(termOf(p, 'BUS 374') ?? termOf(p, 'BUS 381')).toBeUndefined()
  })
  it('finishes the rest of a degree without planning it twice', () => {
    const i = input(HALF, { end: '2029-1' })
    const p = autoPlan(i)
    expect(p.ok).toBe(true)
    expect(short(i, p)).toEqual([])
    const done = HALF.reduce((n, a) => n + a.credits, 0)
    expect(done + planned(p)).toBeGreaterThanOrEqual(120)
    expect(done + planned(p)).toBeLessThanOrEqual(124)
  })
  it('adds a minor on top', () => {
    const programs = programsOf([...CODES, 'cmpt-minor'])
    const i = input(HALF, { programs, end: '2030-1' })
    const p = autoPlan(i)
    expect(p.ok).toBe(true)
    expect(short(i, p)).toEqual([])
    expect(termOf(p, 'CMPT 225')).toBeTruthy()
    expect(termOf(p, 'MACM 101')! < termOf(p, 'CMPT 225')!).toBe(true)
  })
  it('never places a course the rules engine would flag red', () => {
    for (const over of [{}, { summers: true, coops: 2, end: '2030-1' }, { coops: 3, end: '2031-1' }]) for (const attempts of [[], HALF]) {
      const i = input(attempts, over)
      const p = autoPlan(i)
      for (const a of p.attempts.filter((x) => x.state === 'draft' && x.term && find(x.code)))
        expect([a.code, checkPlacement(find(a.code)!, a.term!, { ...i.ctx, attempts: [...p.attempts, ...p.standIns] }).light]).not.toEqual([a.code, 'red'])
    }
  })
  it('retakes a course whose grade was too low', () => {
    expect(termOf(autoPlan(input(HALF.map((a) => (a.code === 'BUS 254' ? { ...a, grade: 'D' as const } : a)))), 'BUS 254')).toBeTruthy()
  })
  it('says what it can’t plan instead of calling the degree finished', () => {
    const p = autoPlan(input(HALF, { programs: programsOf(['sfu-major', 'bus-major']), ctx: ctxOf(HALF, { programs: ['sfu-major', 'bus-major'] }) }))
    expect(p.gaps).toEqual(['An area of concentration'])
  })
  it('counts transfer units toward the total', () => {
    expect(planned(autoPlan(input(HALF, { ctx: ctxOf(HALF, { transferCredits: 9 }) })))).toBeLessThan(planned(autoPlan(input(HALF))))
  })
  it('has nothing to plan for a student with no program', () => {
    expect(autoPlan(input([], { programs: [] }))).toMatchObject({ ok: true, gaps: [], slotsLeft: 0 })
  })
  it('is quick enough to redo on every change', () => {
    const t = performance.now()
    graduationChoices(input([]), ['2029-1', '2029-7', '2030-1', '2030-7', '2031-1', '2031-7', '2032-1', '2032-7'])
    expect(performance.now() - t).toBeLessThan(1500)
  })
})

describe('terms and load', () => {
  it('keeps summers free of classes unless asked', () => {
    expect(['2027-4', '2028-4'].map((t) => load(autoPlan(input(HALF)), t))).toEqual([0, 0])
    expect(load(autoPlan(input(HALF, { summers: true })), '2027-4')).toBeGreaterThan(0)
  })
  it('changes with the graduation date and spreads the load', () => {
    const terms = ['2027-1', '2027-7', '2028-1', '2028-7', '2029-1', '2029-7', '2030-1', '2030-7']
    const [near, far] = [autoPlan(input(HALF, { end: '2028-7' })), autoPlan(input(HALF, { end: '2030-7' }))]
    expect(load(near, START)).toBeGreaterThan(load(far, START))
    const loads = terms.map((t) => load(far, t))
    expect(Math.max(...loads) - Math.min(...loads)).toBeLessThanOrEqual(6)
  })
  it('stays at 15 credits when it can and never passes 18', () => {
    for (const { term } of graduationChoices(input(HALF), ['2027-7', '2028-1', '2028-7', '2029-1'])) {
      const p = autoPlan(input(HALF, { end: term }))
      expect(Math.max(...['2027-1', '2027-7', '2028-1', '2028-7', '2029-1'].map((t) => load(p, t)))).toBeLessThanOrEqual(p.heavy ? 18 : 15)
    }
  })
  it('marks dates that are too soon and leaves later ones open', () => {
    const choices = graduationChoices(input(HALF), ['2027-1', '2027-4', '2027-7', '2028-7', '2029-7'])
    expect(choices.map((c) => c.term)).toEqual(['2027-1', '2027-7', '2028-7', '2029-7'])
    expect([choices[0]!.fit, choices.at(-1)!.fit]).toEqual(['too_soon', 'ok'])
    const p = autoPlan(input(HALF, { end: '2027-1' }))
    expect(p.ok).toBe(false)
    expect(p.attempts.some((a) => a.code === 'BUS 478' && a.term === null)).toBe(true)
  })
})

describe('co-op terms', () => {
  it('uses a free summer first, and never the next or last term', () => {
    const p = autoPlan(input(HALF, { coops: 2 }))
    expect(p.autoCoop).toHaveLength(2)
    expect(p.autoCoop.every((t) => t.endsWith('-4'))).toBe(true)
  })
  it('alternates work and study when summers are in use', () => {
    const p = autoPlan(input(HALF, { coops: 3, summers: true, end: '2030-1' }))
    expect(p.ok).toBe(true)
    const order = ['2027-1', '2027-4', '2027-7', '2028-1', '2028-4', '2028-7', '2029-1', '2029-4', '2029-7', '2030-1']
    const at = p.autoCoop.map((t) => order.indexOf(t))
    expect(at.every((x, i) => x > 0 && x < 9 && (i === 0 || x - at[i - 1]! > 1))).toBe(true)
  })
  it('counts a term the student marked, so it only adds the rest', () => {
    const p = autoPlan(input(HALF, { coops: 2, pinnedCoop: ['2027-7'] }))
    expect(p.autoCoop).toHaveLength(1)
    expect(p.autoCoop).not.toContain('2027-7')
    expect(load(p, '2027-7')).toBeLessThanOrEqual(3)
  })
  it('says so when the co-op terms do not fit', () => {
    expect(autoPlan(input(HALF, { coops: 5, end: '2028-1' })).ok).toBe(false)
  })
})

describe('the student’s own choices', () => {
  it('leaves a placed course where it is and works around it', () => {
    const p = autoPlan(input([...HALF, draft('BUS 312', '2028-1')]))
    expect(termOf(p, 'BUS 312')).toBe('2028-1')
    expect(termOf(p, 'BUS 315')! > '2028-1').toBe(true)
  })
  it('finds a term for an unassigned course, and brings one back from after graduation', () => {
    const p = autoPlan(input([...HALF, draft('CRIM 101', null), draft('BUS 312', '2032-1')]))
    expect(termOf(p, 'CRIM 101')).toBeTruthy()
    expect(termOf(p, 'BUS 312')! <= '2030-7').toBe(true)
  })
  it('stops asking for a choice once the student has made it', () => {
    const p = autoPlan(input([...HALF, draft('BUS 381', null)]))
    expect(areas(p)).not.toContain('Managing people')
  })
})
