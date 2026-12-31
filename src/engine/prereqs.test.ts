import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { evaluate, type Context } from './rules'
import type { Attempt, Grade, Mark, Rule } from './types'

const folder = 'ingestion/rules/drafts/2027-spring'
const rules: Record<string, Rule> = Object.fromEntries(readdirSync(folder).flatMap((f) =>
  Object.entries(JSON.parse(readFileSync(`${folder}/${f}`, 'utf8')) as Record<string, { rule: Rule }>).map(([code, d]) => [code, d.rule])))

const took = (code: string, grade: Grade | Mark = 'B', extra: Partial<Attempt> = {}): Attempt => ({ code, title: code, credits: 3, term: '2026-7', state: 'completed', grade, ...extra })
const can = (code: string, attempts: Attempt[], more: Partial<Context> = {}) =>
  evaluate(rules[code]!, { attempts, term: '2027-1', transferCredits: 0, programs: [], admitted: { sfu: '2024-7' }, ...more }).status
const units = { transferCredits: 90 }

describe('real prerequisites', () => {
  it('CMPT 225: either route, never half of each', () => {
    expect(can('CMPT 225', [took('MACM 101'), took('CMPT 135')])).toBe('met')
    expect(can('CMPT 225', [took('ENSC 251'), took('ENSC 252')])).toBe('met')
    expect(can('CMPT 225', [took('MACM 101'), took('ENSC 252')])).toBe('missing')
    expect(can('CMPT 225', [took('MACM 101', 'D'), took('CMPT 125')])).toBe('low_grade')
  })
  it('CMPT 307: MATH 154 needs a B+, MATH 151 a C-', () => {
    const rest = [took('CMPT 225'), took('MACM 201'), took('MATH 232')]
    expect(can('CMPT 307', [...rest, took('MATH 151', 'C-')])).toBe('met')
    expect(can('CMPT 307', [...rest, took('MATH 154', 'B')])).toBe('low_grade')
    expect(can('CMPT 307', [...rest, took('MATH 154', 'B+')])).toBe('met')
  })
  it('BUS 315: the actuarial route is for actuarial students', () => {
    const actuarial = [took('STAT 285'), took('ACMA 201')]
    expect(can('BUS 315', [took('BUS 312'), took('BUS 207')], units)).toBe('met')
    expect(can('BUS 315', [took('BUS 312'), took('BUS 207')])).toBe('missing')
    expect(can('BUS 315', actuarial, units)).toBe('missing')
    expect(can('BUS 315', actuarial, { ...units, programs: ['actuarial-science-major'] })).toBe('met')
  })
  it('BUS 360W: a student admitted since Fall 2022 can’t skip BUS 300', () => {
    const record = [took('BUS 201'), took('BUS 217W')]
    const major = { ...units, programs: ['bus-major'] }
    expect(can('BUS 360W', record, { ...major, admitted: { 'bus-major': '2021-7' } })).toBe('met')
    expect(can('BUS 360W', record, { ...major, admitted: { 'bus-major': '2024-7' } })).toBe('missing')
    expect(can('BUS 360W', [...record, took('BUS 300', 'P')], { ...major, admitted: { 'bus-major': '2024-7' } })).toBe('met')
    expect(can('BUS 360W', record, major)).toBe('needs_advisor')
  })
  it('BUS 473: BUS 336 is only enough for students admitted to Beedie before Fall 2023', () => {
    const record = [took('BUS 336'), took('BUS 360W')]
    const beedie = { ...units, programs: ['beedie'] }
    expect(can('BUS 473', record, { ...beedie, admitted: { beedie: '2023-4' } })).toBe('met')
    // At SFU since 2022, but in Beedie only since Fall 2023.
    expect(can('BUS 473', record, { ...beedie, admitted: { sfu: '2022-7', beedie: '2023-7' } })).toBe('missing')
    expect(can('BUS 473', record, { ...beedie, admitted: { sfu: '2022-7' } })).toBe('needs_advisor')
    expect(can('BUS 473', [took('BUS 373'), took('BUS 360W')], units)).toBe('met')
  })
  it('BUS 232: the math course can be taken in the same term, and BUS 254’s can’t', () => {
    const same = { term: '2027-1', state: 'draft' as const, grade: undefined }
    expect(can('BUS 232', [took('MATH 157', 'B', same)], units)).toBe('planned')
    expect(can('BUS 254', [took('BUS 251', 'B', same)], units)).toBe('missing')
  })
  it('CMPT 415: permission is never assumed', () => expect(can('CMPT 415', [], units)).toBe('needs_advisor'))
  it('CMPT 276: names the missing writing course', () => {
    const result = evaluate(rules['CMPT 276']!, { attempts: [], term: '2027-1' })
    expect(result.reasons.map((r) => r.text)).toContain('Needs a Writing (W) course at C- or better')
  })
})

describe('arts prerequisites', () => {
  const same = { term: '2027-1', state: 'draft' as const, grade: undefined }
  it('take PSYC 201 or PSYC 201W', () => {
    for (const methods of ['PSYC 201', 'PSYC 201W']) expect(can('PSYC 362', [took(methods), took('PSYC 260')])).toBe('met')
    expect(can('PSYC 362', [took('PSYC 201W')])).toBe('missing')
  })
  it('PSYC 210: asks about high school math instead of guessing, but still wants PSYC 201W', () => {
    expect(can('PSYC 210', [took('PSYC 201W', 'B', same)])).toBe('needs_advisor')
    expect(can('PSYC 210', [took('PSYC 201W', 'B', same), took('STAT 201', 'C-')])).toBe('planned')
    expect(can('PSYC 210', [took('STAT 201')])).toBe('missing')
  })
  it('CRIM 470: only criminology students', () => {
    const record = [took('CRIM 320'), took('CRIM 321'), took('CRIM 330')]
    expect(can('CRIM 470', record)).toBe('missing')
    expect(can('CRIM 470', record, { programs: ['criminology-major'] })).toBe('needs_advisor') // The written application.
  })
  it('ECON 201: ECON 113 needs a B-, ECON 103 a C-', () => {
    const rest = [took('ECON 105', 'C-'), took('MATH 157', 'C-')]
    expect(can('ECON 201', [...rest, took('ECON 103', 'C-')])).toBe('met')
    expect(can('ECON 201', [...rest, took('ECON 113', 'C+')])).toBe('low_grade')
    expect(can('ECON 201', [...rest, took('ECON 113', 'B-')])).toBe('met')
  })
  it('ECON 220W: from 30 to 80 units', () => {
    const at = (n: number) => can('ECON 220W', [took('ECON 201')], { transferCredits: n - 3 })
    expect([at(29), at(30), at(80), at(81)]).toEqual(['missing', 'met', 'met', 'missing'])
  })
  it('ECON 305: with ECON 201 in the same term, asks even with two A- grades', () => {
    const together = (g: Grade) => can('ECON 305', [took('ECON 103', g), took('ECON 105', g), took('ECON 201', 'B', same)], units)
    expect([together('A-'), together('B+')]).toEqual(['needs_advisor', 'low_grade'])
  })
  it('ECON 333: 45 units, or an A- in statistics after 30 with permission', () => {
    const record = (g: Grade) => [took('ECON 103'), took('MATH 157'), took('BUEC 232', g)]
    expect(can('ECON 333', record('C-'), { transferCredits: 36 })).toBe('met')
    expect(can('ECON 333', record('A-'), { transferCredits: 21 })).toBe('needs_advisor')
    expect(can('ECON 333', record('B+'), { transferCredits: 21 })).toMatch(/missing|low_grade/)
  })
  it('CMNS upper division: 17 CMNS units at C-, or 45 units with a 2.00', () => {
    const cmns = (n: number, g: Grade = 'C-') => Array.from({ length: n }, (_, i) => took(`CMNS 1${10 + i}`, g))
    expect(can('CMNS 311', cmns(6))).toBe('met')
    expect(can('CMNS 311', cmns(5))).toMatch(/missing|low_grade/)
    expect(can('CMNS 311', [took('HIST 101', 'C')], units)).toBe('met')
    expect(can('CMNS 311', [took('HIST 101', 'C-')], units)).toMatch(/missing|low_grade/)
  })
})

describe('every draft', () => {
  const named = (rule: Rule): string[] => ('of' in rule ? rule.of.flatMap(named) : rule.type === 'course' ? [rule.course] : [])
  const every = [...new Set(Object.values(rules).flatMap(named))]
  const programs = Object.keys(JSON.parse(readFileSync('ingestion/rules/programs.json', 'utf8')))

  it.each(Object.keys(rules))('%s: nobody gets in on an empty record, and a full one is enough', (code) => {
    const open = ['CMPT 120', 'CRIM 103', 'CRIM 104', 'CRIM 220', 'CRIM 438', 'PSYC 102', 'BPK 105', 'BPK 143', 'STAT 201', 'STAT 203', 'STAT 205'].includes(code) // Only a recommendation.
    expect(can(code, []) === 'met').toBe(open)
    // Once for each side of the admission dates.
    const full = ['2015-7', '2025-7'].map((t) => can(code, every.map((c) => took(c, 'A', { term: '2026-4', designations: c.endsWith('W') ? ['W'] : ['Q'] })),
      { ...units, programs, admitted: Object.fromEntries([...programs, 'sfu'].map((p) => [p, t])) }))
    // ECON 220W closes at 80 units, and this record has far more.
    expect(full.some((s) => s === 'met' || s === 'needs_advisor')).toBe(code !== 'ECON 220W')
  })
})

it('explains the route a student can take, not one closed to them', () => {
  const rule: Rule = { type: 'any', of: [
    { type: 'all', of: [{ type: 'program', programs: ['bus-major'], name: 'majors admitted before Fall 2022', admitted_to: '2022-4' }, { type: 'units', min: 45 }] },
    { type: 'all', of: [{ type: 'program', programs: ['bus-major'], name: 'majors', admitted_from: '2022-7' }, { type: 'course', course: 'BUS 254' }] },
  ] }
  const r = evaluate(rule, { attempts: [], programs: ['bus-major'], admitted: { 'bus-major': '2024-7' } })
  expect(r.reasons.map((x) => x.text)).toEqual(['Needs BUS 254 first'])
})
