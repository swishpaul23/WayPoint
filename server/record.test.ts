import { describe, expect, it } from 'vitest'
import { SAMPLE_ATTEMPTS, SAMPLE_PROFILE } from '../src/data/sample'
import { parseRecord } from './record'

const good = { profile: SAMPLE_PROFILE, attempts: SAMPLE_ATTEMPTS, coop: { '2027-4': { course: null } }, overrides: {} }
const course = { code: 'CMPT 225', title: 'x', credits: 3, term: '2025-7', state: 'completed', grade: 'B' }

describe('checking what the browser sends', () => {
  it('accepts what the app produces', () => {
    const r = parseRecord(good)
    // Labels of SFU courses come from the catalog, so they aren't kept.
    expect(r.attempts).toEqual(SAMPLE_ATTEMPTS.map(({ designations: _, ...a }) => a))
    expect(r.profile.studentNumber).toBe('301456789')
  })
  it('drops fields it does not know, such as where a grade came from', () => {
    const r = parseRecord({ ...good, attempts: [{ ...course, source: 'transcript', student_id: 'x' }] })
    expect(r.attempts[0]).toEqual(course)
  })
  it('keeps labels for transfer courses, but not ones claimed for an SFU course', () => {
    const [moved, own] = parseRecord({ ...good, attempts: [{ ...course, code: 'BISC 1XX (2)', atSfu: false, designations: ['Q', 'B-Sci'] }, { ...course, atSfu: true, designations: ['W'] }] }).attempts
    expect(moved).toMatchObject({ code: 'BISC 1XX (2)', atSfu: false, designations: ['Q', 'B-Sci'] })
    expect(own).toEqual({ ...course, atSfu: true })
  })
  it('tells no programs apart from a tab that never sent any', () => {
    expect(parseRecord({ ...good, programs: [] }).programs).toEqual([])
    expect('programs' in parseRecord(good)).toBe(false)
  })
  it('keeps auto plan settings, and turns it off for a tab from before it existed', () => {
    const auto = { on: true, summers: true, coops: 3, load: 12, slots: [{ code: 'BUS 4XX (1)', area: 'A choice', from: 'bus-major/ud-400', credits: 3, term: '2028-1' }], added: ['BUS 312'], coopTerms: ['2027-4'], order: ['#BUS 4XX (1)', 'BUS 312'] }
    expect(parseRecord({ ...good, auto: { ...auto, extra: 1 } }).auto).toEqual(auto)
    expect(parseRecord(good).auto).toEqual({ on: false, summers: false, coops: 0, load: 15, slots: [], added: [], coopTerms: [], order: [] })
    expect(parseRecord({ ...good, auto: { on: true, summers: false, coops: 1 } }).auto).toMatchObject({ on: true, coops: 1, load: 15, slots: [] })
  })
  it.each([
    ['more co-op terms than anyone does', { ...good, auto: { on: true, summers: true, coops: 40 } }],
    ['a course load SFU doesn’t allow', { ...good, auto: { on: true, summers: true, coops: 1, load: 30 } }],
    ['an open choice without a term', { ...good, auto: { on: true, summers: true, coops: 1, slots: [{ code: 'x', area: 'x', from: '', credits: 3, term: 'soon' }] } }],
    ['half a co-op term', { ...good, auto: { on: true, summers: true, coops: 1.5 } }],
    ['auto plan settings that aren’t yes or no', { ...good, auto: { on: 'yes', summers: true, coops: 1 } }],
    ['test credit taken at SFU', { ...good, attempts: [{ ...course, grade: 'TR' }] }],
    ['a made-up label', { ...good, attempts: [{ ...course, atSfu: false, designations: ['X'] }] }],
    ['a program that isn’t a code', { ...good, programs: ['Robert; DROP'] }],
    ['the same program twice', { ...good, programs: ['a1', 'a1'] }],
    ['an admission term that isn’t one', { ...good, admittedTo: { beedie: 'soon' } }],
    ['no name', { ...good, profile: { ...SAMPLE_PROFILE, name: '  ' } }],
    ['a short student number', { ...good, profile: { ...SAMPLE_PROFILE, studentNumber: '301' } }],
    ['a made-up grade', { ...good, attempts: [{ ...course, grade: 'A++' }] }],
    ['a completed course without a term', { ...good, attempts: [{ ...course, term: null }] }],
    ['a term that does not exist', { ...good, attempts: [{ ...course, term: '2025-5' }] }],
    ['a term past the table', { ...good, attempts: [{ ...course, term: '2046-1' }] }],
    ['the same course twice in a term', { ...good, attempts: [course, course] }],
    ['a withdrawal', { ...good, attempts: [{ ...course, grade: 'W' }] }],
    ['transfer credits below zero', { ...good, profile: { ...SAMPLE_PROFILE, transferCredits: -3 } }],
    ['too many credits', { ...good, attempts: [{ ...course, credits: 99 }] }],
    ['text that Postgres can’t store', { ...good, attempts: [{ ...course, title: 'a\0b' }] }],
    ['nothing', null],
  ])('rejects %s', (_, bad) => { expect(() => parseRecord(bad)).toThrow() })
})
