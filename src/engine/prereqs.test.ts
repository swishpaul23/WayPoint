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

describe('every draft', () => {
  const named = (rule: Rule): string[] => ('of' in rule ? rule.of.flatMap(named) : rule.type === 'course' ? [rule.course] : [])
  const every = [...new Set(Object.values(rules).flatMap(named))]
  const programs = Object.keys(JSON.parse(readFileSync('ingestion/rules/programs.json', 'utf8')))

  it.each(Object.keys(rules))('%s: nobody gets in on an empty record, and a full one is enough', (code) => {
    const open = code === 'CMPT 120' // Only a recommendation.
    expect(can(code, []) === 'met').toBe(open)
    // Once for each side of the admission dates.
    const full = ['2015-7', '2025-7'].map((t) => can(code, every.map((c) => took(c, 'A', { term: '2026-4', designations: c.endsWith('W') ? ['W'] : [] })),
      { ...units, programs, admitted: Object.fromEntries([...programs, 'sfu'].map((p) => [p, t])) }))
    expect(full.some((s) => s === 'met' || s === 'needs_advisor')).toBe(true)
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
