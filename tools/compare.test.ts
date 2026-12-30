import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { StoredProgram } from '../src/engine/requirements'
import { compare, page, SUMMARY, type Input } from './compare'

const folder = 'ingestion/programs/drafts/2027-spring'
const stored = Object.fromEntries(readdirSync(folder).map((f) => {
  const d = JSON.parse(readFileSync(`${folder}/${f}`, 'utf8'))
  return [d.code, { ...d, calendar_term: '2027-1' } as StoredProgram]
}))
const course = (code: string, grade: string | null, term = '2025-1', designations: string[] = [], units = 3) =>
  ({ code, title: code, term, state: grade ? 'completed' as const : 'enrolled' as const, units_attempted: units, grade, designations })
const input = (attempts: Input['transcript']['attempts'], extra: Partial<Input> = {}): Input => ({
  transcript: { issued: '2026-12-24', first_term: '2024-7', program: null, transfer_units: 0, test_units: 0, attempts, issues: [] },
  transferred: [], unlabelled: [], programs: ['sfu-major', 'bus-major', 'bus-finance'], no_credit: {}, no_degree_units: [], ...extra,
})
const status = (i: Input) => Object.fromEntries(compare(i, stored).programs.flatMap((p) => p.rows).map((r) => [r.id, r.status]))

describe('compare', () => {
  it('reads each course with its grade, term and label', () => {
    const s = status(input([course('BUS 237', 'B'), course('BUS 232', 'D'), course('MATH 157', 'C-'), course('ECON 103', null, '2026-7')]))
    expect(s['bus-major/ld-math']).toBe('met')
    expect(s['bus-major/ld-stats']).toBe('low_grade')
    expect(s['bus-major/ld-micro']).toBe('in_progress')
  })
  it('uses the label from the term the course was taken', () => {
    const [q, none] = [['Q'], []].map((l) => status(input([course('MACM 101', 'B', '2025-1', l), course('MATH 157', 'B', '2025-1', ['Q'])])))
    expect(q!['bus-major:wqb/q']).toBe('met')
    expect(none!['bus-major:wqb/q']).toBe('missing')
  })
  it('knows which units are from SFU', () => {
    const many = Array.from({ length: 20 }, (_, i) => course(`HIST ${100 + i}`, 'B'))
    expect(status(input(many))['bus-major/sfu-half']).toBe('met')
  })
  it('says that transfer credit has no course names', () => {
    const i = input([course('BUS 237', 'B')])
    i.transcript.transfer_units = 30
    expect(compare(i, stored).checks.join()).toContain('30 transfer or test units')
  })
})

describe('test and transfer credit', () => {
  const moved = (code: string, units: number, grade: string, designations: string[] = []) => ({ code, title: code, units, grade, designations, term: '2023-7' })
  const list = [moved('ECON 103', 3, 'TR', ['Q', 'B-Soc']), moved('ECON 105', 3, 'TR', ['Q', 'B-Soc']), moved('CHEM 121', 4, 'TR', ['Q', 'B-Sci']), moved('PHYS 101', 3, 'TR', ['Q', 'B-Sci']), moved('MATH 157', 3, 'TR', ['Q']), moved('BISC 1XX', 3, 'A'), moved('CMNS 1XX', 3, 'CR')]
  const i = input([course('BUS 237', 'B')], { transferred: list })
  i.transcript.transfer_units = 22
  it('counts exam credit for the courses and breadth it stands for', () => {
    const s = status(i)
    for (const id of ['bus-major/ld-micro', 'bus-major/ld-macro', 'bus-major/ld-math', 'bus-major:wqb/b-soc', 'bus-major:wqb/b-sci']) expect(s[id], id).toBe('met')
  })
  it('counts each unit once', () => {
    const row = compare(i, stored).programs[0]!.rows.find((r) => r.id === 'sfu-major/units')!
    expect(row.reasons.join()).toContain('you have 25')
    expect(compare(i, stored).checks).toEqual([])
  })
  it('says when the two files disagree', () => {
    const wrong = input([course('BUS 237', 'B')], { transferred: list })
    expect(compare(wrong, stored).checks.join()).toContain('lists 22')
  })
})

describe('the copied result', () => {
  const summary = new Function('picks', `${SUMMARY};return summary(picks)`) as (p: { id: string; ours: string; sfu?: string }[]) => string
  it('puts a wrong "done" first, and never treats a course in progress as one', () => {
    expect(summary([
      { id: 'a', ours: 'met', sfu: 'no' }, { id: 'b', ours: 'in_progress', sfu: 'no' }, { id: 'c', ours: 'in_progress', sfu: 'yes' },
      { id: 'd', ours: 'needs_advisor', sfu: 'yes' }, { id: 'e', ours: 'met', sfu: 'none' }, { id: 'f', ours: 'met' },
    ])).toBe('Same: 2\nWe say done, SFU says not: 1\n  a (ours: done)\nSFU says done, we do not: 1\n  d (ours: ask an advisor)\nNot on the report: 1\n  e (ours: done)\nNot picked: 1')
  })
  it('does not say that a grade was too low', () => {
    expect(summary([{ id: 'a', ours: 'low_grade', sfu: 'yes' }])).toContain('a (ours: not done)')
  })
  it('gives the page ids with no course or grade in them', () => {
    const html = page(compare(input([course('BUS 237', 'B')]), stored), '2024-7')
    for (const [, id] of html.matchAll(/data-id="([^"]+)"/g)) expect(id).not.toMatch(/[A-Z]{2,5} \d/)
    expect(html).toContain('Fall 2024')
  })
})
