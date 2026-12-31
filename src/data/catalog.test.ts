import { beforeAll, describe, expect, it } from 'vitest'
import { DEMO_CATALOG } from '../demo/catalog'
import { creditsOf, findCourse, guessPrograms, programsFor, programTitle, setCatalog } from './catalog'
import { SAMPLE_ATTEMPTS } from './sample'

beforeAll(() => setCatalog(DEMO_CATALOG))

describe('the catalog', () => {
  it('has every course the sample student took, with the same name and credits', () => {
    for (const a of SAMPLE_ATTEMPTS) expect([a.code, findCourse(a.code)?.title, creditsOf(a.code)]).toEqual([a.code, a.title, a.credits])
  })
  it.each([['2020-7', '2023-7'], ['2024-4', '2023-7'], ['2025-4', '2024-7'], ['2025-7', '2025-7'], ['2026-1', '2026-1'], ['2027-1', '2027-1'], ['2028-1', '2027-1']])('gives a student admitted in %s the %s rules', (admitted, calendar) => {
    expect(programsFor(['bus-major'], admitted)[0]!.calendarTerm).toBe(calendar)
  })
  it('skips a program it doesn’t have', () => { expect(programsFor(['nope'], '2024-7')).toEqual([]) })
  it('names a student’s programs', () => {
    expect(programTitle(['sfu-major', 'bus-finance', 'cmpt-minor', 'bus-major'])).toBe('Business major, Finance · Computing Science minor')
    expect(programTitle(['sfu-major'])).toBe('')
  })
  it('reads programs from a transcript, and never guesses one that isn’t there', () => {
    const bba = 'Major in Business Administration, Bachelor of Business Administration- Co-operative Education Business Administration- Concentration in Finance'
    expect(guessPrograms(bba)).toEqual(['sfu-major', 'bus-major', 'bus-finance'])
    expect(guessPrograms(`${bba} Minor in Computing Science`)).toContain('cmpt-minor')
    expect(guessPrograms('Bachelor of Arts Major in Psychology')).toEqual(['sfu-major', 'psyc-ba'])
    expect(guessPrograms('Bachelor of Science Major in Economics')).toEqual(['sfu-major', 'econ-bsc'])
    expect(guessPrograms('Bachelor of Arts Major in Economics Concentration in Economic Data Analysis')).toEqual(['sfu-major', 'econ-ba', 'econ-ba-data'])
    expect(guessPrograms('Bachelor of Arts Joint Major in Criminology and Psychology')).toEqual([])
    expect(guessPrograms('Bachelor of Arts Major in History')).toEqual([])
    expect(guessPrograms('Major in Psychology Minor in Computing Science')).toEqual(['cmpt-minor'])
  })
})
