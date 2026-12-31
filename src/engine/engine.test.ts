import { describe, expect, it } from 'vitest'
import { CATALOG, SAME_AS, findCourse, PROGRAMS, SAMPLE_ATTEMPTS } from './fixtures'
import { audit } from './audit'
import { earnedCredits, gpa, gradeNeeded } from './grades'
import { blockedBy, checkPlacement, coopRoom, evaluate, termChoices } from './rules'
import { nextTerm, termRange } from './terms'
import type { Attempt, Course, Grade, Mark, Rule } from './types'

const took = (code: string, grade: Grade | Mark, term = '2025-7', credits = 3): Attempt => ({ code, title: code, credits, term, state: 'completed', grade })
const now = (code: string, term = '2026-7'): Attempt => ({ code, title: code, credits: 3, term, state: 'enrolled' })
const plan = (code: string, term: string | null): Attempt => ({ code, title: code, credits: 3, term, state: 'draft' })
const need = (course: string, extra = {}): Rule => ({ type: 'course', course, min_grade: 'C-', ...extra })

describe('course rules', () => {
  it('says what grade was needed and what was earned', () => {
    const r = evaluate(need('MATH 232'), { attempts: [took('MATH 232', 'D')] })
    expect(r.status).toBe('low_grade')
    expect(r.reasons[0]?.text).toBe('MATH 232 needs C-, you got D')
  })
  it('accepts exactly C-', () => {
    expect(evaluate(need('X 100'), { attempts: [took('X 100', 'C-')] }).status).toBe('met')
  })
  it('does not count in-progress as done', () => {
    expect(evaluate(need('X 100'), { attempts: [now('X 100')] }).status).toBe('in_progress')
  })
  it('uses the better attempt when a course is repeated', () => {
    expect(evaluate(need('X 100'), { attempts: [took('X 100', 'D'), took('X 100', 'B', '2026-1')] }).status).toBe('met')
    expect(evaluate(need('X 100'), { attempts: [took('X 100', 'D'), now('X 100')] }).status).toBe('in_progress')
  })
  it('allows a co-requisite in the same term, but not a prerequisite', () => {
    const ctx = { attempts: [plan('X 100', '2027-1')], term: '2027-1' }
    expect(evaluate(need('X 100'), ctx).status).toBe('missing')
    expect(evaluate(need('X 100', { concurrent: true }), ctx).status).toBe('planned')
  })
  it('takes the weakest of "all" and the strongest of "any"', () => {
    const attempts = [took('X 100', 'A'), now('X 200')]
    expect(evaluate({ type: 'all', of: [need('X 100'), need('X 200')] }, { attempts }).status).toBe('in_progress')
    expect(evaluate({ type: 'any', of: [need('X 100'), need('X 200')] }, { attempts }).status).toBe('met')
    expect(evaluate({ type: 'n_of', n: 2, of: [need('X 100'), need('X 200'), need('X 300')] }, { attempts }).status).toBe('in_progress')
  })
  it('never passes a rule type it does not know', () => {
    expect(evaluate({ type: 'something_new' } as unknown as Rule, { attempts: [] }).status).toBe('needs_advisor')
  })
  it('does not let failed or unfinished courses fill a unit rule', () => {
    const rule: Rule = { type: 'units', min: 6 }
    expect(evaluate(rule, { attempts: [took('X 100', 'A'), took('X 101', 'F')] }).status).toBe('missing')
    expect(evaluate(rule, { attempts: [took('X 100', 'A'), now('X 101')] }).status).toBe('in_progress')
  })
})

describe('planner', () => {
  const ctx = { attempts: SAMPLE_ATTEMPTS, sameAs: SAME_AS }
  it('is red for a low grade, green when ready, and red in the wrong order', () => {
    expect(checkPlacement(findCourse('MACM 316')!, '2027-1', ctx).light).toBe('red')
    expect(checkPlacement(findCourse('CMPT 354')!, '2027-1', ctx).light).toBe('green')
    const together = { ...ctx, attempts: [...SAMPLE_ATTEMPTS, plan('CMPT 354', '2027-7')] }
    expect(checkPlacement(findCourse('CMPT 454')!, '2027-7', together).light).toBe('red')
    expect(checkPlacement(findCourse('CMPT 454')!, '2028-1', together).light).toBe('green')
  })
  it('is yellow while a prerequisite is in progress', () => {
    const course = { code: 'Y 1', title: '', credits: 3, prereq: need('CS 300') }
    expect(checkPlacement(course, '2027-1', ctx).light).toBe('yellow')
  })
  it('lists what a low grade blocks', () => {
    expect(blockedBy('MATH 232', CATALOG, ctx)).toEqual(['MACM 316'])
  })
  it('follows the chain of blocked courses', () => {
    const low = { ...ctx, attempts: [...SAMPLE_ATTEMPTS, took('ECON 103', 'D')] }
    expect(blockedBy('ECON 103', CATALOG, low)).toEqual(['BUS 312', 'BUS 315'])
  })
  it('does not blame a good grade for courses that are waiting on something else', () => {
    const good = { ...ctx, attempts: [...SAMPLE_ATTEMPTS, took('ECON 103', 'B')] }
    expect(blockedBy('ECON 103', CATALOG, good)).toEqual([])
  })
  it('caps a co-op term at one course and four credits', () => {
    expect(coopRoom([], findCourse('CMPT 354')).ok).toBe(true)
    expect(coopRoom([plan('CS 310', '2027-1')], findCourse('CMPT 354')).ok).toBe(false)
    expect(coopRoom([], findCourse('BUS 312')).ok).toBe(false)
  })
  it('walks terms across the year end', () => {
    expect(nextTerm('2026-7')).toBe('2027-1')
    expect(termRange('2027-1', '2028-1')).toEqual(['2027-1', '2027-4', '2027-7', '2028-1'])
  })
})

describe('grades', () => {
  it('weights GPA by credits and skips ungraded courses', () => {
    expect(gpa([took('X 1', 'A', '2025-7', 4), took('X 2', 'C', '2025-7', 2), now('X 3')])).toBeCloseTo(20 / 6)
    expect(gpa([now('X 3')])).toBeNull()
  })
  it('finds the lowest grade that reaches a target', () => {
    const one = [took('X 1', 'C')]
    expect(gradeNeeded(one, 3, 2)).toBe('C')
    expect(gradeNeeded(one, 3, 2.5)).toBe('B')
    expect(gradeNeeded(one, 3, 4)).toBeNull()
  })
})

describe('degree audit on the sample student', () => {
  const ctx = { attempts: SAMPLE_ATTEMPTS, sameAs: SAME_AS }
  const major = audit(PROGRAMS[0]!, ctx)
  const area = (id: string, from = major) => [...from.areas, ...from.areas.flatMap((a) => a.children)].find((a) => a.id === id)!

  it('adds up to the degree and matches the transcript', () => {
    expect(major.need).toBe(120)
    expect(earnedCredits(SAMPLE_ATTEMPTS)).toBe(72)
    expect(area('core-lower').done).toBe(18)
    expect(area('math').done).toBe(12)
    expect(area('gened').done).toBe(24)
    // 72 earned, less the 3 credits whose D does not meet the C- minimum
    expect(major.done).toBe(69)
  })
  it('lets one course count in both the major and the minor', () => {
    const minor = audit(PROGRAMS[1]!, ctx)
    expect(area('bus-lower', minor).done).toBe(3)
    expect(area('electives').courses.map((c) => c.code)).toContain('ECON 105')
  })
  it('moves a course when the student overrides it', () => {
    const moved = audit(PROGRAMS[0]!, ctx, { 'cs-major:STAT 100': 'electives' })
    expect(area('gened', moved).done).toBe(21)
    expect(area('electives', moved).courses.map((c) => c.code)).toContain('STAT 100')
  })
})

describe('marks other than letters', () => {
  it('leaves a pass out of the GPA but keeps its credits', () => {
    const attempts = [took('BUS 203', 'P', '2025-7', 1), took('X 100', 'B')]
    expect(gpa(attempts)).toBe(3)
    expect(earnedCredits(attempts)).toBe(4)
    expect(gpa([took('BUS 203', 'P')])).toBeNull()
  })
  it('asks an advisor when a pass has to reach C-', () => {
    const ctx = { attempts: [took('X 100', 'P')] }
    expect(evaluate(need('X 100'), ctx).status).toBe('needs_advisor')
    expect(evaluate({ type: 'course', course: 'X 100' }, ctx).status).toBe('met')
  })
  it('counts FD and N like an F', () => {
    const attempts = [took('X 100', 'FD'), took('X 200', 'N'), took('X 300', 'A')]
    expect(gpa(attempts)).toBeCloseTo(4 / 3)
    expect(earnedCredits(attempts)).toBe(3)
    expect(evaluate(need('X 100'), { attempts }).status).toBe('low_grade')
  })
  it('counts transfer credits toward a plain credit minimum only', () => {
    const ctx = { attempts: [took('X 100', 'B')], transferCredits: 42 }
    expect(evaluate({ type: 'units', min: 45 }, ctx).status).toBe('met')
    expect(evaluate({ type: 'units', min: 45, filter: { subjects: ['X'] } }, ctx).status).toBe('missing')
  })
})

describe('terms offered when adding a missing prerequisite', () => {
  const terms = ['2027-1', '2027-4', '2027-7']
  const X: Course = { code: 'X 100', title: '', credits: 3 }
  const Y: Course = { code: 'Y 200', title: '', credits: 3, prereq: need('X 100') }
  const notes = (course: Course, target: Course, attempts: Attempt[], coop: string[] = []) =>
    termChoices(course, target, terms, { attempts }, coop).map((c) => c.note)

  it('has nothing to warn about when the course it leads to isn’t planned', () => {
    expect(notes(X, Y, [])).toEqual([undefined, undefined, undefined])
  })
  it('warns when the term is too late for the course it leads to', () => {
    expect(notes(X, Y, [plan('Y 200', '2027-4')])).toEqual([undefined, 'Too late for Y 200', 'Too late for Y 200'])
  })
  it('allows the same term for a co-requisite', () => {
    const co = { ...Y, prereq: need('X 100', { concurrent: true }) }
    expect(notes(X, co, [plan('Y 200', '2027-4')])).toEqual([undefined, undefined, 'Too late for Y 200'])
  })
  it('judges each term afresh when the course is already planned', () => {
    expect(notes(X, Y, [plan('X 100', '2027-1'), plan('Y 200', '2027-4')])[2]).toBe('Too late for Y 200')
  })
  it('does not call it late when another route is already open', () => {
    const either: Course = { ...Y, prereq: { type: 'any', of: [need('X 100'), need('X 101')] } }
    expect(notes(X, either, [took('X 101', 'B'), plan('Y 200', '2027-1')])).toEqual([undefined, undefined, undefined])
  })
  it('warns about a retake that comes too late', () => {
    expect(notes(X, Y, [took('X 100', 'D'), plan('Y 200', '2027-4')])).toEqual([undefined, 'Too late for Y 200', 'Too late for Y 200'])
  })
  it('says what the prerequisite itself still needs', () => {
    expect(notes(Y, { ...X, code: 'Z 300', prereq: need('Y 200') }, [plan('X 100', '2027-1')])).toEqual(['Needs X 100 first', undefined, undefined])
  })
  it('closes a co-op term that is full', () => {
    const [first, second] = termChoices(X, Y, terms, { attempts: [plan('W 100', '2027-1')] }, ['2027-1', '2027-4'])
    expect(first).toEqual({ term: '2027-1', full: true, note: 'Co-op term, full' })
    expect(second).toEqual({ term: '2027-4', full: false, note: 'Co-op term' })
  })
})
