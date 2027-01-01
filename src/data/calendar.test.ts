import { describe, expect, it } from 'vitest'
import { dayAtSfu, examsBegun, termOn } from './calendar'

describe('the current and upcoming semester', () => {
  it('changes the current semester on the first day of classes', () => {
    expect([termOn('2026-12-31'), termOn('2027-01-04'), termOn('2027-01-05')]).toEqual(['2026-7', '2026-7', '2027-1'])
    expect([termOn('2027-05-09'), termOn('2027-05-10'), termOn('2027-09-07'), termOn('2027-09-08')]).toEqual(['2027-1', '2027-4', '2027-4', '2027-7'])
  })
  it('makes the next semester upcoming on the first day of exams', () => {
    expect([examsBegun('2026-12-08'), examsBegun('2026-12-09'), examsBegun('2027-01-04')]).toEqual([false, true, true])
    // Spring has started, so Summer waits for Spring's exams.
    expect([examsBegun('2027-01-05'), examsBegun('2027-04-13'), examsBegun('2027-04-14')]).toEqual([false, false, true])
  })
  it('goes by the date in Vancouver', () => {
    expect(dayAtSfu(new Date('2027-01-05T05:00:00Z'))).toBe('2027-01-04')
    expect(dayAtSfu(new Date('2027-01-05T09:00:00Z'))).toBe('2027-01-05')
  })
  it('keeps going past the dates SFU has published', () => {
    expect([termOn('2030-10-01'), termOn('2031-02-01'), termOn('2033-06-01')]).toEqual(['2030-7', '2031-1', '2033-4'])
  })
})
