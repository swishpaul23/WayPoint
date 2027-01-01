import { beforeAll, describe, expect, it } from 'vitest'
import { creditsOf, programList, programsFor, setCatalog } from '../data/catalog'
import { SAMPLE_ADMITTED, SAMPLE_ATTEMPTS, SAMPLE_PROFILE } from '../data/sample'
import { DEMO_CATALOG } from '../demo/catalog'
import { initial, planInput, rulesOf } from '../state/store'
import { auditAll } from './audit'
import { stillNeeded } from './autoplan'
import { otherCredits, programCredits } from './programCredits'
import type { Attempt, Grade } from './types'

beforeAll(() => setCatalog(DEMO_CATALOG))

const count = (attempts: Attempt[], codes = ['sfu-major', 'bus-major', 'bus-finance', 'cmpt-minor']) => {
  const rules = rulesOf({ attempts, programs: codes, admittedTo: SAMPLE_ADMITTED, profile: SAMPLE_PROFILE })
  const programs = programsFor(codes, SAMPLE_PROFILE.admitted, SAMPLE_ADMITTED)
  const results = auditAll(programs, rules)
  return Object.fromEntries(programs.map((p, i) => [p.id, programCredits(p, results[i]!, rules, creditsOf)]))
}
const took = (code: string, grade: Grade): Attempt => ({ code, title: code, credits: 3, term: '2025-1', state: 'completed', grade, atSfu: true })

describe('credits a program needs in its own subject', () => {
  it('adds lower division courses to the units SFU states', () => {
    expect(count([])).toMatchObject({ 'bus-major': { need: 67, done: 0 }, 'cmpt-minor': { need: 18, done: 0 } })
  })
  it('leaves out courses in progress, planned, or below the grade needed', () => {
    // Maya's BUS 254 is a D, and BUS 275 and 343 are under way.
    expect(count(SAMPLE_ATTEMPTS)).toMatchObject({ 'bus-major': { done: 25 }, 'cmpt-minor': { done: 3 } })
  })
  it('counts a course that stands in for a business one', () => {
    expect(count([took('ECON 233', 'B')])['bus-major']).toMatchObject({ need: 67, done: 3 })
    expect(count([took('ECON 233', 'D')])['bus-major']!.done).toBe(0)
  })
  it('never counts past what is needed', () => {
    const many = ['303', '312', '313', '315', '343', '360W', '374', '393', '410', '411', '412', '414', '417', '418', '419', '478'].map((n) => took(`BUS ${n}`, 'A'))
    expect(count(many)['bus-major']!.done).toBe(36)
  })
  it('counts a course once when two requirements share it', () => {
    // CMNS 110, 120W and 130, seven 200 division courses that include 201W and 202, and 32 upper division units.
    const p = programsFor(['cmns-ba'], '2026-7', { 'cmns-ba': '2026-7' })[0]!
    const rules = rulesOf({ attempts: [], programs: ['cmns-ba'], admittedTo: {}, profile: SAMPLE_PROFILE })
    expect(programCredits(p, auditAll([p], rules)[0]!, rules, creditsOf).need).toBe(9 + 21 + 32)
  })
  it('says nothing for programs whose own units SFU does not state', () => {
    // Biology and the health programs mix many subjects, so there's no honest total to show.
    const totals = Object.fromEntries(programList().filter((p) => p.kind === 'major' || p.kind === 'minor').map((p) => [p.code, count([], [p.code])[p.code]!.need]))
    for (const code of ['bisc-bsc', 'bphy-bsc', 'hsci-ba', 'hsci-bsc', 'kin-bsc']) expect(totals[code]).toBe(0)
    for (const code of ['crim-ba', 'psyc-ba', 'econ-ba', 'econ-bsc', 'cmns-ba', 'cmpt-ba', 'cmpt-bsc']) expect(totals[code]).toBeGreaterThan(40)
  })
  it('counts what the degree needs outside the major and minor, past 120 when they ask for more', () => {
    const codes = ['sfu-major', 'bus-major', 'bus-finance', 'cmpt-minor']
    const read = (attempts: Attempt[]) => {
      const s = { ...initial, attempts, programs: codes, admittedTo: SAMPLE_ADMITTED, profile: SAMPLE_PROFILE }
      const all = count(attempts, codes)
      return { all: [all['bus-major']!, all['cmpt-minor']!], others: otherCredits([all['bus-major']!, all['cmpt-minor']!], rulesOf(s), stillNeeded(planInput(s))) }
    }
    const { all, others } = read(SAMPLE_ATTEMPTS)
    // 61 credits earned, but BUS 254 was a D and has to be taken again.
    expect(others).toMatchObject({ counted: 58, retake: 3, done: 30 })
    expect(all.reduce((n, p) => n + p.need, others.need)).toBe(others.total)
    expect(others.total).toBeGreaterThanOrEqual(120)
    const fresh = read([])
    expect(fresh.others.done).toBe(0)
    expect(fresh.others.total).toBeGreaterThanOrEqual(120)
    expect(fresh.others.total).toBeLessThan(140)
    // Drafting courses doesn't change what's needed.
    expect(read(SAMPLE_ATTEMPTS.filter((a) => a.state !== 'draft')).others).toEqual(others)
  })
})
