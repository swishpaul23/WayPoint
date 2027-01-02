import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { auditAll, leavesOf, type AuditArea, type AuditProgram } from './audit'
import type { Context } from './rules'
import { toPrograms, type StoredProgram } from './requirements'
import type { Attempt, Grade, Mark } from './types'

const folder = 'ingestion/programs/drafts/2027-spring'
const stored = Object.fromEntries(readdirSync(folder).map((f) => {
  const d = JSON.parse(readFileSync(`${folder}/${f}`, 'utf8'))
  return [d.code, { ...d, calendar_term: '2027-1' } as StoredProgram]
}))
const took = (code: string, labels = '', credits = 3, grade: Grade | Mark = 'B'): Attempt =>
  ({ code, title: code, credits, term: '2026-7', state: 'completed', grade, atSfu: true, designations: labels ? labels.split(' ') : [] })

/** A made-up Finance student who has finished everything. */
const finance: Attempt[] = [
  took('BUS 201'), took('BUS 203', '', 1, 'P'), took('BUS 217W', 'W'), took('BUS 237'), took('BUS 240'), took('BUS 251', 'Q'), took('BUS 254', 'Q'), took('BUS 272'), took('BUS 275'),
  took('BUS 232', 'Q'), took('BUS 207'), took('ECON 103', 'B-Soc', 4), took('ECON 105', 'B-Soc', 4), took('MATH 157', 'Q'), took('PHIL 100W', 'W B-Hum'),
  took('BUS 300', '', 1, 'P'), took('BUS 303'), took('BUS 312'), took('BUS 343'), took('BUS 360W', 'W', 4), took('BUS 373'), took('BUS 393'), took('BUS 478'), took('BUS 496', '', 1, 'P'), took('BUS 374'),
  took('BUS 410'), took('BUS 313'), took('BUS 315'), took('BUS 412'), took('BUS 417'),
  took('IS 101', 'B-Soc'), took('CMNS 110', 'B-Soc'), took('INDG 101', 'B-Hum'), took('BISC 100', 'B-Sci'), took('PHYS 100', 'B-Sci'), took('HIST 135', 'B-Hum'), took('GEOG 104'), took('PSYC 100'),
  took('PSYC 300'), took('PSYC 301'), took('HIST 300'), took('POL 100'), took('POL 200'),
]
const without = (...codes: string[]) => finance.filter((a) => !codes.includes(a.code))
const run = (attempts: Attempt[], codes = ['sfu-major', 'bus-major', 'bus-finance'], extra: Partial<Context> = {}): Record<string, AuditProgram> =>
  Object.fromEntries(auditAll(codes.flatMap((c) => toPrograms(stored[c]!)), { attempts, programs: codes, ...extra }).map((p) => [p.id, p]))
const find = (p: AuditProgram, id: string): AuditArea => {
  const all = (a: AuditArea): AuditArea[] => [a, ...a.children.flatMap(all)]
  return p.areas.flatMap(all).find((a) => a.id === id)!
}
const open = (r: Record<string, AuditProgram>) => Object.values(r).flatMap((p) => p.areas.flatMap(function leaves(a): string[] {
  return a.children.length ? a.children.flatMap(leaves) : a.status === 'met' ? [] : [`${p.id}/${a.id} ${a.status}`]
}))

describe('Business major with Finance', () => {
  it('is done for a finished student', () => {
    expect(finance.reduce((n, a) => n + a.credits, 0)).toBeGreaterThanOrEqual(120)
    expect(open(run(finance))).toEqual([])
  })
  it('names exactly what one missing course leaves open', () => {
    expect(open(run([...without('BUS 393'), took('HIST 101')]))).toEqual(['bus-major/core-all missing'])
    expect(open(run([...without('INDG 101'), took('HUM 110', 'B-Hum')]))).toEqual(['bus-major/nb-b missing'])
  })
  it('counts BUS 410 for the core and the concentration, but its units once', () => {
    const r = run(finance)
    expect(find(r['bus-major']!, 'core-global').status).toBe('met')
    expect(find(r['bus-finance']!, 'choice').status).toBe('met')
    const units = find(r['bus-major']!, 'ud-bus').courses
    expect(units.filter((c) => c.code === 'BUS 410')).toHaveLength(1)
  })
  it('wants a C- in the core, and a D elsewhere is fine', () => {
    const graded = (code: string, grade: Grade) => finance.map((a) => (a.code === code ? { ...a, grade } : a))
    expect(open(run(graded('BUS 373', 'D')))).toEqual(['bus-major/core-all low_grade'])
    expect(open(run(graded('BUS 412', 'D')))).toEqual([])
  })
  it('does not count BUS 478 or a practicum as 400 division choices', () => {
    const r = run([...without('BUS 412', 'BUS 417'), took('BUS 479'), took('BUS 425')])
    expect(find(r['bus-major']!, 'ud-400').status).toBe('missing')
  })
  it('asks about a selected topics course, and never assumes its topic', () => {
    expect(open(run([...without('BUS 412'), took('BUS 492')]))).toEqual(['bus-finance/choice needs_advisor'])
  })
  it('does not let co-op terms finish a degree early', () => {
    const coop = ['BUS 325', 'BUS 326', 'BUS 327'].map((c) => took(c, '', 3, 'P'))
    const short = [...without('PSYC 300', 'PSYC 301', 'HIST 300'), ...coop]
    expect(open(run(short, undefined, { noDegreeUnits: ['BUS 325', 'BUS 326', 'BUS 327'] }))).toContain('bus-major/units missing')
  })
  it('needs a declared concentration', () => {
    expect(open(run(finance, ['bus-major']))).toEqual(['bus-major/concentration missing'])
  })
  it('marks the concentration as something to declare, not a course', () => {
    expect(find(run(finance)['bus-major']!, 'concentration')).toMatchObject({ status: 'met', declares: expect.arrayContaining(['bus-finance']) })
  })
  it('ties only one of BUS 232, ECON 233 or STAT 270 to statistics', () => {
    const plan = (code: string): Attempt => ({ code, title: code, credits: 3, term: '2027-7', state: 'draft', atSfu: true })
    const now = (code: string): Attempt => ({ ...plan(code), term: '2027-1', state: 'enrolled' })
    const codes = (as: Attempt[]) => find(run(as)['bus-major']!, 'ld-stats').courses.map((c) => c.code)
    expect(codes([...finance, plan('ECON 233'), plan('STAT 270')])).toEqual(['BUS 232'])
    expect(codes([...without('BUS 232'), now('ECON 233'), plan('STAT 270')])).toEqual(['ECON 233'])
    expect(codes([...without('BUS 232'), plan('ECON 233'), plan('STAT 270')])).toHaveLength(1)
    expect(codes([...finance, took('ECON 233', '', 3, 'D')])).toEqual(['BUS 232'])
    // A grade that's too low still shows when nothing else counts.
    expect(codes([...without('BUS 232'), took('BUS 232', '', 3, 'D')])).toEqual(['BUS 232'])
  })
  it('checks the business GPA apart from the others', () => {
    const r = run(finance.map((a) => (a.code.startsWith('BUS') && a.grade === 'B' ? { ...a, grade: 'C' as Grade } : a)))
    expect(open(r)).toEqual(['bus-major/bus-gpa low_grade'])
  })
})

describe('writing, quantitative and breadth', () => {
  it('uses one course for one kind of breadth, and picks the kind that helps', () => {
    const swap = [...without('HIST 135', 'IS 101', 'CMNS 110', 'ECON 105', 'INDG 101'), took('ECON 105', '', 4), took('ARCH 131', 'B-Soc B-Hum'), took('HIST 101'), took('HUM 101W', 'W')]
    const wqb = run(swap)['bus-major:wqb']!
    // ARCH 131 can only be one of them, so one kind stays open.
    expect(['b-soc', 'b-hum'].filter((k) => find(wqb, k).status === 'met')).toHaveLength(1)
  })
  it('counts one course as both writing and breadth', () => {
    const wqb = run(finance)['bus-major:wqb']!
    expect(find(wqb, 'w').courses.length + find(wqb, 'b-hum').courses.length).toBeGreaterThan(2)
    expect(find(wqb, 'b-hum').courses.map((c) => c.code)).toContain('PHIL 100W')
  })
  it('never counts business courses as breadth', () => {
    const wqb = run([...without('BISC 100'), took('BUS 1', 'B-Sci')])['bus-major:wqb']!
    expect(find(wqb, 'b-sci').status).not.toBe('met')
  })
})

describe('Computing Science minor', () => {
  const minor = [took('CMPT 225'), took('CMPT 310'), took('CMPT 354'), took('CMPT 371'), took('CMPT 307'), took('CMPT 320')]
  it('fits beside the major without taking anything from it', () => {
    expect(open(run([...finance, ...minor], ['sfu-major', 'bus-major', 'bus-finance', 'cmpt-minor']))).toEqual([])
  })
  it('needs 12 of the 15 units from the list', () => {
    const off = [...minor.filter((a) => a.code !== 'CMPT 307'), took('CMPT 376W', 'W')]
    expect(open(run(off, ['cmpt-minor']))).toEqual(['cmpt-minor/upper-list missing'])
  })
  it('lets MATH 308 fill the list, but not the 15 computing units', () => {
    expect(open(run([...minor.filter((a) => a.code !== 'CMPT 307'), took('MATH 308')], ['cmpt-minor']))).toEqual(['cmpt-minor/upper missing'])
  })
})

describe('every program', () => {
  it.each(Object.keys(stored))('%s: a new student has finished nothing', (code) => {
    for (const p of Object.values(run([], [code]))) for (const a of leavesOf(toPrograms(stored[code]!).find((x) => x.id === p.id)!.areas)) {
      // A declared concentration is the one thing that isn't a course.
      expect(find(p, a.id).status, a.id).not.toBe('met')
    }
  })
})
