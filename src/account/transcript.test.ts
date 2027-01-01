import { describe, expect, it } from 'vitest'
import { earnedCredits, gpa } from '../engine/grades'
import type { Attempt } from '../engine/types'
import { parseRecord } from '../../server/record'
import { SAMPLE_PROFILE } from '../data/sample'
import { fromReport, fromTranscript, mergePlan, type Transcript } from './transcript'

const row = (code: string, term: string, units: number, grade: string | null) =>
  ({ code, title: code, term, units_attempted: units, grade, state: grade ? 'completed' as const : 'enrolled' as const })
// Same courses as ingestion/tests/fake_transcript.py, whose printed GPA is 2.37.
const t: Transcript = {
  issued: '2026-12-24', first_term: '2024-7', program: 'Major in Business Administration', transfer_units: 9, test_units: 6, issues: [],
  attempts: [
    row('BUS 232', '2024-7', 0, 'D'), row('PSYC 100', '2024-7', 3, 'B'), row('BUS 203', '2024-7', 1, 'P'),
    row('BUS 232', '2025-1', 3, 'B-'), row('BUS 360W', '2025-1', 4, 'C-'), row('MACM 101', '2026-7', 3, null),
  ],
}

describe('reading a transcript into the plan', () => {
  it('matches the GPA and credits printed on it', () => {
    const r = fromTranscript(t, '2026-7')
    expect(gpa(r.attempts)?.toFixed(2)).toBe('2.37')
    expect(earnedCredits(r.attempts) + r.transferCredits).toBe(26)
    expect(r.checks).toEqual([])
  })
  it('can be saved as it is', () => {
    const { attempts, admitted, transferCredits } = fromTranscript(t, '2026-7')
    const record = { profile: { ...SAMPLE_PROFILE, admitted, transferCredits }, attempts, coop: {}, overrides: {} }
    expect(parseRecord(record).attempts).toEqual(attempts)
  })
  it('keeps the units of a failed course, so it lowers the GPA', () => {
    const { attempts } = fromTranscript({ ...t, attempts: [row('X 100', '2025-7', 3, 'F'), row('X 200', '2025-7', 3, 'B')] }, '2026-7')
    expect(gpa(attempts)).toBe(1.5)
    expect(earnedCredits(attempts)).toBe(3)
  })
  it('says what it left out', () => {
    const r = fromTranscript({ ...t, attempts: [row('X 100', '2025-7', 3, 'W')], issues: [{ code: 'check_grade', term: '2025-7', course: 'X 100' }] }, '2026-7')
    expect(r.attempts).toEqual([])
    expect(r.checks).toEqual(['X 100 from Fall 2025 is marked W, so we left it out.'])
  })
  it('puts a later registration in the plan and flags an old course with no grade', () => {
    const r = fromTranscript({ ...t, attempts: [row('X 100', '2027-1', 3, null), row('X 200', '2026-1', 3, null)] }, '2026-7')
    expect(r.attempts.map((a) => a.state)).toEqual(['draft', 'enrolled'])
    expect(r.checks).toHaveLength(1)
  })
  it('keeps planned courses when a newer transcript comes in, including a repeat', () => {
    const plan = (code: string, term: string | null): Attempt => ({ code, title: code, credits: 3, term, state: 'draft' })
    const old: Attempt[] = [plan('MACM 101', '2027-1'), plan('BUS 360W', '2027-1'), plan('CMPT 225', null), { ...plan('Y 100', '2025-7'), state: 'completed', grade: 'A' }]
    const merged = mergePlan(fromTranscript(t, '2026-7').attempts, old)
    expect(merged.filter((a) => a.state === 'draft').map((a) => a.code)).toEqual(['BUS 360W', 'CMPT 225'])
    expect(merged.some((a) => a.code === 'Y 100')).toBe(false)
  })
  it('keeps courses marked as enrolled for the coming term, listed or not', () => {
    const mark = (code: string): Attempt => ({ code, title: code, credits: 3, term: '2027-1', state: 'enrolled' })
    const listed: Attempt = { ...mark('BUS 254'), state: 'draft' }
    expect(mergePlan([listed], [mark('BUS 254'), mark('BUS 303')]).map((a) => [a.code, a.state])).toEqual([['BUS 254', 'enrolled'], ['BUS 303', 'enrolled']])
  })
  it('keeps transfer courses, which a transcript never lists', () => {
    const moved = fromReport([{ code: 'BISC 1XX', title: 'Biology', units: 3, designations: [], term: '2024-7', grade: 'A' }, { code: 'ECON 103', title: 'Micro', units: 3, designations: ['Q'], term: '2024-7', grade: 'ZZ' }])
    expect(moved.map((a) => a.grade)).toEqual(['A', 'CR'])
    expect(mergePlan(fromTranscript(t, '2026-7').attempts, moved).filter((a) => a.atSfu === false)).toEqual(moved)
  })
})
