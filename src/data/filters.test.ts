import { beforeAll, describe, expect, it } from 'vitest'
import { DEMO_CATALOG } from '../demo/catalog'
import { auditAll } from '../engine/audit'
import type { Attempt, Course } from '../engine/types'
import { rulesOf } from '../state/store'
import { CATALOG, programsFor, setCatalog } from './catalog'
import { componentNames, countFilters, filterCourses, NO_FILTERS, onRecord, openWqb, readFilters, termsOffered, timetable, writeFilters, type Filters } from './filters'
import { SAMPLE_ATTEMPTS, SAMPLE_PROFILE, SAMPLE_PROGRAMS } from './sample'

beforeAll(() => setCatalog(DEMO_CATALOG))
const course = (code: string, terms: string[], designations: string[] = []): Course => ({ code, title: code, credits: 3, terms, designations })

describe('when a course runs', () => {
  const list = [
    course('A 100', ['2027-1', '2026-7', '2026-4', '2025-7', '2024-7']), course('B 100', ['2026-1', '2025-1', '2024-1']),
    course('C 100', ['2026-7', '2023-7']), course('D 100', ['2025-7', '2024-7', '2025-4', '2024-4']),
  ]
  const { newest, runsIn } = timetable(list)
  const inSeason = (s: '1' | '4' | '7') => list.filter((c) => runsIn(c, s)).map((c) => c.code[0]).join('')
  it('goes by SFU’s own list for the newest term, whatever happened before', () => { expect([newest, inSeason('1')]).toEqual(['2027-1', 'A']) })
  it('needs two of the last three years for the rest', () => { expect([inSeason('7'), inSeason('4')]).toEqual(['AD', 'D']) })
  it('claims nothing without term data', () => {
    const none = timetable([{ code: 'A 100', title: 'A', credits: 3 }])
    expect([none.newest, none.runsIn(list[0]!, '1')]).toEqual([undefined, false])
  })
})

describe('the course card', () => {
  const list = [
    course('A 100', ['2027-1', '2026-7', '2025-7', '2024-7']), course('B 100', ['2025-7', '2023-7']),
    course('C 100', []), course('D 100', ['2026-4', '2025-4', '2024-4']),
  ]
  const line = (i: number) => termsOffered(list[i]!, timetable(list))
  it('lists terms in calendar order and says what they are based on', () => {
    expect(line(0)?.text).toBe('Spring, Fall')
    expect(line(0)?.note).toMatch(/^Spring is SFU’s Spring 2027 list\. The others ran in at least two/)
  })
  it('says when a course without a pattern last ran', () => { expect(line(1)?.text).toBe('No regular term. Last ran Fall 2025') })
  it('leaves the line out when we don’t know', () => { expect([line(2), termsOffered(list[0]!, timetable([]))]).toEqual([undefined, undefined]) })
  it('names components in a fixed order and never drops one it doesn’t know', () => {
    expect(componentNames(['LAB', 'LEC', 'NEW', 'TUT'])).toEqual(['Lecture', 'Tutorial', 'Lab', 'NEW'])
  })
  it('says lab once when SFU lists both kinds', () => { expect(componentNames(['LAB', 'LEC', 'RQL'])).toEqual(['Lecture', 'Lab']) })
})

describe('filters', () => {
  const pick = (f: Partial<Filters>, open: Parameters<typeof filterCourses>[3] = null, taken = new Set<string>()) => filterCourses(CATALOG, { ...NO_FILTERS, ...f }, timetable(CATALOG).runsIn, open, taken)
  it('match any choice within a group, and every group', () => {
    const found = pick({ levels: ['3', '4'], labels: ['W', 'Q'], seasons: ['1'] })
    expect(found.length).toBeGreaterThan(5)
    for (const c of found) {
      expect(c.code).toMatch(/ [34]\d\d/)
      expect(c.designations!.some((d) => d === 'W' || d === 'Q')).toBe(true)
      expect(c.terms).toContain('2027-1')
    }
  })
  it('do nothing when nothing is chosen', () => { expect(pick({})).toHaveLength(CATALOG.length) })
  it('survive the address, and ignore nonsense in it', () => {
    const f: Filters = { seasons: ['1', '7'], labels: ['W', 'B-Hum'], levels: ['3'], needed: true }
    const p = new URLSearchParams('q=bus'); writeFilters(p, f)
    expect([readFilters(p), p.get('q')]).toEqual([f, 'bus'])
    expect(readFilters(new URLSearchParams('runs=9&wqb=X&level=7&need=yes'))).toEqual(NO_FILTERS)
    expect(countFilters({ ...NO_FILTERS, levels: ['1', '3', '4'] })).toBe(2)
    writeFilters(p, NO_FILTERS); expect(p.toString()).toBe('q=bus')
  })
})

describe('what a student still needs', () => {
  const gaps = (attempts: Attempt[], programs = SAMPLE_PROGRAMS) => {
    const profile = { ...SAMPLE_PROFILE, admitted: '2024-7' }
    const rules = rulesOf({ attempts, programs, admittedTo: {}, profile })
    const sources = programsFor(programs, profile.admitted)
    return openWqb(sources, auditAll(sources, rules))
  }
  it('is unknown without a program', () => { expect(gaps([], [])).toBeNull() })
  it('starts with every label, and keeps a business student’s breadth outside business', () => {
    const open = gaps([])!
    expect([...new Set(open.flatMap((o) => o.designations))].sort()).toEqual(['B-Hum', 'B-Sci', 'B-Soc', 'Q', 'W'])
    const found = filterCourses(CATALOG, { ...NO_FILTERS, needed: true, labels: ['B-Soc'] }, () => true, open, new Set())
    expect(found.some((c) => c.code === 'PSYC 100')).toBe(true)
    // BUS 240 carries B-Soc, but breadth has to come from another subject.
    expect(found.filter((c) => c.code.startsWith('BUS ') && !c.designations!.some((d) => d === 'W' || d === 'Q'))).toEqual([])
  })
  it('drops an area once courses cover it, and never offers one already on the record', () => {
    const open = gaps(SAMPLE_ATTEMPTS)!
    expect(open.some((o) => o.designations?.includes('Q'))).toBe(false)
    const taken = onRecord(SAMPLE_ATTEMPTS)
    for (const c of filterCourses(CATALOG, { ...NO_FILTERS, needed: true }, () => true, open, taken)) expect(taken.has(c.code)).toBe(false)
  })
  it('lets a failed course be found again', () => { expect(onRecord([{ code: 'A 100', title: '', credits: 3, term: '2026-1', state: 'completed', grade: 'F' }]).size).toBe(0) })
})
