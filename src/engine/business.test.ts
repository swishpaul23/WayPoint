import { beforeAll, describe, expect, it } from 'vitest'
import { standing } from '../account/programs'
import { findCourse, programsFor, setCatalog } from '../data/catalog'
import { DEMO_CATALOG } from '../demo/catalog'
import { auditAll, leavesOf, type AuditArea } from './audit'
import { autoPlan } from './autoplan'
import type { Attempt, Grade, Mark, TermId } from './types'

beforeAll(() => setCatalog(DEMO_CATALOG))

const took = (code: string, labels = '', credits = 3, grade: Grade | Mark = 'B'): Attempt =>
  ({ code, title: code, credits, term: '2026-1', state: 'completed', grade, atSfu: true, designations: labels ? labels.split(' ') : [] })
const many = (...codes: string[]) => codes.map((c) => took(c))

/** Everything but the concentration and the career course, which depend on the calendar. */
const shared: Attempt[] = [
  took('BUS 201'), took('BUS 217W', 'W'), took('BUS 237'), took('BUS 240'), took('BUS 251', 'Q'), took('BUS 254', 'Q'), took('BUS 272'), took('BUS 275'),
  took('BUS 232', 'Q'), took('BUS 207'), took('ECON 103', 'B-Soc', 4), took('ECON 105', 'B-Soc', 4), took('MATH 157', 'Q'), took('PHIL 100W', 'W B-Hum'),
  took('BUS 300', '', 1, 'P'), took('BUS 303'), took('BUS 312'), took('BUS 343'), took('BUS 360W', 'W', 4), took('BUS 373'), took('BUS 393'), took('BUS 478'), took('BUS 496', '', 1, 'P'), took('BUS 374'),
  took('IS 101', 'B-Soc'), took('GEOG 100', 'B-Soc'), took('INDG 101', 'B-Hum'), took('BISC 100', 'B-Sci'), took('PHYS 100', 'B-Sci'), took('HIST 135', 'B-Hum'), ...many('GEOG 104', 'PSYC 100',
    'PSYC 300', 'PSYC 301', 'HIST 300', 'HIST 301', 'POL 100', 'POL 200', 'POL 210', 'HIST 101', 'ENGL 101'),
]
const NEW = took('BUS 203', '', 1, 'P')
const OLD = took('BUS 100', '', 1, 'P')
const oldFinance = [...shared, ...many('BUS 315', 'BUS 316', 'BUS 413', 'BUS 410', 'BUS 417', 'BUS 418')]
const newFinance = [...shared, ...many('BUS 313', 'BUS 315', 'BUS 410', 'BUS 412', 'BUS 417', 'BUS 418')]

function run(attempts: Attempt[], { area = 'finance', admitted = '2023-7', beedie, declared }: { area?: string; admitted?: TermId; beedie?: TermId; declared?: TermId }) {
  const programs = ['sfu-major', 'bus-major', `bus-${area}`]
  const admittedTo = { ...(beedie && { beedie }), ...(declared && { [`bus-${area}`]: declared }) }
  return auditAll(programsFor(programs, admitted, admittedTo), { attempts, ...standing({ programs, admittedTo }, admitted) })
}
const open = (r: ReturnType<typeof run>) => r.flatMap((p) => p.areas.flatMap(function leaves(a: AuditArea): string[] {
  return a.children.length ? a.children.flatMap(leaves) : a.status === 'met' ? [] : [`${p.id}/${a.id} ${a.status}`]
}))
const without = (as: Attempt[], ...codes: string[]) => as.filter((a) => !codes.includes(a.code))

describe('Finance, before and after Fall 2025', () => {
  it('is done under the rules it was declared in', () => {
    expect(open(run([...oldFinance, NEW], { beedie: '2024-7', declared: '2025-4' }))).toEqual([])
    expect(open(run([...newFinance, NEW], { beedie: '2024-7', declared: '2025-7' }))).toEqual([])
  })
  it('is no longer done early for a student who declared before', () => {
    // This student used to be told their concentration was finished.
    expect(open(run([...newFinance, NEW], { beedie: '2024-7', declared: '2025-4' }))).toEqual(['bus-finance/all needs_advisor'])
    expect(open(run([...without(oldFinance, 'BUS 315'), took('HIST 302'), NEW], { beedie: '2024-7', declared: '2025-4' }))).toEqual(['bus-finance/all missing'])
  })
  it('asks when the date is unknown and the answer depends on it', () => {
    const r = run([...newFinance, NEW], { beedie: '2024-7' })
    expect(open(r)).toEqual(['bus-finance/all needs_advisor'])
    const o = run([...oldFinance, NEW], { beedie: '2024-7' })
    expect(open(o)).toContain('bus-finance/all needs_advisor')
    expect(JSON.stringify(o)).toContain('depends on when you declared')
  })
  it('needs no date when only one version could be theirs', () => {
    expect(open(run([...newFinance, NEW], { admitted: '2026-7', beedie: '2026-7' }))).toEqual([])
  })
})

describe('Marketing and Innovation, before and after Fall 2026', () => {
  const four = [...shared, NEW, ...many('BUS 345', 'BUS 441', 'BUS 443', 'BUS 444', 'BUS 410')]
  const five = [...shared, NEW, ...many('BUS 345', 'BUS 347', 'BUS 441', 'BUS 443', 'BUS 444', 'BUS 410')]
  it('needs BUS 347 and five courses under the older rules', () => {
    expect(open(run(four, { area: 'marketing', beedie: '2024-7', declared: '2026-7' }))).toEqual([])
    expect(open(run(four, { area: 'marketing', beedie: '2024-7', declared: '2026-4' }))).toContain('bus-marketing/all missing')
    expect(open(run(five, { area: 'marketing', beedie: '2024-7', declared: '2026-4' }))).toEqual([])
    expect(open(run(five, { area: 'marketing', beedie: '2024-7', declared: '2024-7' }))).toEqual([])
  })
  it('does not count BUS 361 twice for Innovation', () => {
    const has = [...shared, NEW, ...many('BUS 314', 'BUS 338', 'BUS 361', 'BUS 477', 'BUS 410', 'BUS 411')]
    expect(open(run(has, { area: 'innovation', beedie: '2024-7', declared: '2026-7' }))).toEqual([])
    expect(open(run(has, { area: 'innovation', beedie: '2024-7', declared: '2026-4' }))).toEqual(['bus-innovation/choice missing'])
    expect(open(run([...has, took('BUS 443')], { area: 'innovation', beedie: '2024-7', declared: '2026-4' }))).toEqual([])
  })
})

describe('the Business major by calendar', () => {
  it('counts only the electives on that calendar’s list', () => {
    const swap = [...without(newFinance, 'GEOG 100', 'GEOG 104', 'HIST 135'), NEW, took('HIST 106', 'B-Hum'), took('ECON 342', 'B-Soc'), took('ECON 381')]
    expect(open(run(swap, { beedie: '2026-7', declared: '2026-7' }))).toEqual([])
    expect(open(run(swap, { beedie: '2025-7', declared: '2025-7' }))).toEqual(['bus-major/nb-a missing'])
  })
  it('wants BUS 100 and the Career Passport before Fall 2024, and never calls the passport done', () => {
    expect(open(run([...oldFinance, OLD], { beedie: '2023-7', declared: '2024-7' }))).toEqual(['bus-major/career needs_advisor'])
    expect(open(run([...oldFinance, NEW], { beedie: '2023-7', declared: '2024-7' }))).toEqual(['bus-major/ld-all needs_advisor', 'bus-major/career needs_advisor'])
  })
  it('never says done to someone from before Fall 2023, whichever concentration', () => {
    for (const area of ['finance', 'accounting', 'hr', 'international', 'mis', 'operations', 'marketing', 'strategy', 'innovation']) {
      const r = run([...oldFinance, OLD, NEW], { area, admitted: '2022-7' })
      for (const p of r.filter((x) => x.id.startsWith('bus-') && !x.id.endsWith(':wqb'))) expect(JSON.stringify(p), `${area} ${p.id}`).not.toMatch(/"status":"met","(courses|children)|"need":\d+,"done":\d+,"courses":\[[^\]]*\],"children":\[\],"status":"met"/)
      expect(open(r).filter((x) => x.startsWith(`bus-${area}/`))).toHaveLength(leavesOf(programsFor([`bus-${area}`], '2022-7')[0]!.areas).length)
    }
  })
  it('leaves an unchanged concentration alone when the date is unknown', () => {
    const accounting = programsFor(['bus-accounting'], '2024-7')[0]!
    expect([accounting.calendarTerm, accounting.tooOld, accounting.maybe]).toEqual(['2023-7', undefined, undefined])
  })
})

describe('older calendars stay complete', () => {
  it('no later version has an area an earlier one lacks, so comparing them misses nothing', () => {
    const versions = Map.groupBy(DEMO_CATALOG.programs, (p) => p.code)
    for (const [code, all] of versions) {
      const sorted = [...all].sort((a, b) => (a.calendar_term < b.calendar_term ? -1 : 1))
      sorted.forEach((v, i) => sorted.slice(i + 1).forEach((later) => {
        const extra = later.requirements.map((r) => r.key).filter((k) => !v.requirements.some((r) => r.key === k))
        // The Fall 2024 computing rules add up to more than these 30 units already.
        expect(extra, `${code} ${v.calendar_term} and ${later.calendar_term}`).toEqual(code === 'cmpt-bsc' && v.calendar_term === '2024-7' ? ['ud-cmpt'] : [])
      }))
    }
  })
})

describe('auto plan for older Business students', () => {
  it.each([['2023-7', 'finance'], ['2024-7', 'finance'], ['2024-7', 'marketing'], ['2025-7', 'innovation']])('plans a degree declared %s in %s', (declared, area) => {
    const programs = ['sfu-major', 'bus-major', `bus-${area}`]
    const admittedTo = { beedie: declared, [`bus-${area}`]: declared }
    const p = autoPlan({ programs: programsFor(programs, declared, admittedTo), find: findCourse, overrides: {}, pinnedCoop: [], start: '2027-1', end: '2031-1', summers: false, coops: 0,
      ctx: { attempts: [], noDegreeUnits: DEMO_CATALOG.noDegreeUnits, ...standing({ programs, admittedTo }, declared) } })
    expect([p.ok, p.gaps]).toEqual([true, []])
    // SFU no longer offers these.
    for (const code of ['BUS 100', 'BUS 316', 'BUS 413']) expect(p.attempts.some((a) => a.code === code), code).toBe(false)
  })
})
