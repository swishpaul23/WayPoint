import { describe, expect, it } from 'vitest'
import { SAMPLE_ATTEMPTS, SAMPLE_PROFILE } from '../src/data/sample'
import { parseRecord } from './record'

const good = { profile: SAMPLE_PROFILE, attempts: SAMPLE_ATTEMPTS, coop: { '2027-4': { course: null } }, overrides: {} }
const course = { code: 'CMPT 225', title: 'x', credits: 3, term: '2025-7', state: 'completed', grade: 'B' }

describe('checking what the browser sends', () => {
  it('accepts what the app produces', () => {
    const r = parseRecord(good)
    expect(r.attempts).toEqual(SAMPLE_ATTEMPTS)
    expect(r.profile.studentNumber).toBe('301456789')
  })
  it('drops fields it does not know, such as where a grade came from', () => {
    const r = parseRecord({ ...good, attempts: [{ ...course, source: 'transcript', student_id: 'x' }] })
    expect(r.attempts[0]).toEqual(course)
  })
  it('keeps auto plan settings, and turns it off for a tab from before it existed', () => {
    const auto = { on: true, summers: true, coops: 3 }
    expect(parseRecord({ ...good, auto: { ...auto, extra: 1 } }).auto).toEqual(auto)
    expect(parseRecord(good).auto).toEqual({ on: false, summers: false, coops: 0 })
  })
  it.each([
    ['more co-op terms than anyone does', { ...good, auto: { on: true, summers: true, coops: 40 } }],
    ['half a co-op term', { ...good, auto: { on: true, summers: true, coops: 1.5 } }],
    ['auto plan settings that aren’t yes or no', { ...good, auto: { on: 'yes', summers: true, coops: 1 } }],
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
