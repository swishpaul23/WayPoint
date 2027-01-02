import { beforeAll, describe, expect, it } from 'vitest'
import { programList, setCatalog } from '../data/catalog'
import { SAMPLE_ADMITTED, SAMPLE_ATTEMPTS, SAMPLE_PROFILE, SAMPLE_PROGRAMS } from '../data/sample'
import { DEMO_CATALOG } from '../demo/catalog'
import { AUTO_OFF } from '../engine/autoplan'
import type { Attempt } from '../engine/types'
import { needsOf } from './needs'

beforeAll(() => setCatalog(DEMO_CATALOG))

const read = (attempts: Attempt[], programs = SAMPLE_PROGRAMS) => needsOf({ attempts, programs, coop: {}, overrides: {}, auto: AUTO_OFF, admittedTo: SAMPLE_ADMITTED, profile: SAMPLE_PROFILE })!
const took = (code: string, credits = 3): Attempt => ({ code, title: code, credits, term: '2025-1', state: 'completed', grade: 'B', atSfu: true, designations: [] })

describe('what the degree needs', () => {
  it('starts at nothing done, and at least SFU’s minimum', () => {
    const n = read([])
    expect(n).toMatchObject({ done: 0, extra: 0 })
    expect(n.need).toBeGreaterThanOrEqual(120)
    expect(n.need).toBeLessThan(140)
  })
  it('adds up', () => {
    for (const n of [read([]), read(SAMPLE_ATTEMPTS)]) {
      const parts = n.others.groups.flatMap((g) => g.parts)
      expect(parts.reduce((t, p) => t + p.need, 0)).toBe(n.others.need)
      expect(parts.reduce((t, p) => t + p.done, 0)).toBe(n.others.done)
      expect(n.programs.reduce((t, p) => t + p.need, n.others.need)).toBe(n.need)
    }
  })
  it('counts a requirement as business when a business course can meet it', () => {
    // BUS 232 and BUS 207 each have an ECON course that would do instead.
    const business = (n: ReturnType<typeof read>) => n.programs.find((p) => p.id === 'bus-major')!
    expect(business(read(SAMPLE_ATTEMPTS)).done).toBe(25)
    expect(business(read(SAMPLE_ATTEMPTS.filter((a) => a.code !== 'BUS 232'))).done).toBe(22)
    expect(read([]).others.groups.flatMap((g) => g.parts.map((p) => p.name))).not.toContain('Statistics')
  })
  it('never lets extra credits make the degree look bigger', () => {
    const spare = Array.from({ length: 15 }, (_, i) => took(`HIST ${130 + i}`))
    const [a, b] = [read(SAMPLE_ATTEMPTS), read([...SAMPLE_ATTEMPTS, ...spare])]
    expect(b.need).toBeLessThanOrEqual(a.need + 3)
    expect(b.extra).toBeGreaterThan(a.extra + 25)
  })
  it('leaves out courses under way, planned, or below the grade needed', () => {
    const n = read(SAMPLE_ATTEMPTS)
    expect(n).toEqual(read(SAMPLE_ATTEMPTS.filter((a) => a.state === 'completed')))
    // Maya's BUS 254 is a D, so it's one of her extra credits until she retakes it.
    expect(n.extra).toBeGreaterThanOrEqual(3)
    expect(n.done + n.extra).toBe(61)
  })
  it('names the prerequisites nobody listed as a requirement', () => {
    const before = read([]).others.groups.find((g) => g.name === 'Prerequisites')!
    expect(before.parts[0]!.codes).toEqual(expect.arrayContaining(['MACM 101']))
  })
  it('works for every major and minor', () => {
    for (const p of programList().filter((x) => x.kind === 'major' || x.kind === 'minor')) {
      const n = read([], ['sfu-major', p.code])
      expect(n.programs[0]!.need, p.code).toBeGreaterThan(14)
      expect(n.need, p.code).toBeGreaterThanOrEqual(120)
      expect(n.need, p.code).toBeLessThan(150)
    }
  })
  it('makes up the credits when a smaller course from the major can stand in', () => {
    // Managerial economics is ECON 201 (4 credits) or BUS 207 (3). Counted as BUS 207, the degree takes one more credit of electives.
    const costly = { ...DEMO_CATALOG, courses: DEMO_CATALOG.courses.map((c) => (c.code === 'ECON 201' ? { ...c, credits: 9 } : c.code === 'BUS 207' ? { ...c, prereq: { type: 'all' as const, of: ['MACM 101', 'MACM 201', 'CMPT 225', 'CMPT 120'].map((course) => ({ type: 'course' as const, course })) } } : c)) }
    setCatalog(costly)
    try { for (const a of [[], [took('HIST 101')], SAMPLE_ATTEMPTS]) { const n = read(a, ['sfu-major', 'bus-major']); expect(n.need).toBeGreaterThanOrEqual(120); expect(n.done).toBeLessThanOrEqual(n.need) } } finally { setCatalog(DEMO_CATALOG) }
  })
  it('has nothing to say without a program', () => {
    expect(needsOf({ attempts: [], programs: ['sfu-major'], coop: {}, overrides: {}, auto: AUTO_OFF, admittedTo: {}, profile: SAMPLE_PROFILE })).toBeNull()
  })
})
