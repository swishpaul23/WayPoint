import { describe, expect, it } from 'vitest'
import { audit } from './audit'
import { blockedCredit, type NoCredit } from './credit'
import { checkPlacement, evaluate } from './rules'
import type { Attempt } from './types'

const took = (code: string, term: string | null, extra: Partial<Attempt> = {}): Attempt => ({ code, title: code, credits: 3, term, state: 'completed', grade: 'B', ...extra })
const noCredit: Record<string, NoCredit[]> = {
  'CMPT 120': [{ blocked_by: { courses: ['CMPT 125', 'CMPT 130'] } }],
  'CMPT 125': [{ blocked_by: { courses: ['CMPT 135'] } }, { blocked_by: { subjects: ['CMPT'], level_min: 200 } }],
  'BUS 201': [{ blocked_by: { courses: ['BUS 202'] } }],
  'BUS 202': [{ blocked_by: { courses: ['BUS 201'] } }],
  'CMPT 410': [{ blocked_by: { courses: ['CMPT 419'] }, only_if: 'its topic was Machine Learning' }],
}
const lost = (...attempts: Attempt[]) => [...blockedCredit({ attempts, noCredit })].map(([a, b]) => `${a.code} by ${b.by}`)

describe('no further credit', () => {
  it('runs one way', () => {
    expect(lost(took('CMPT 120', '2025-1'), took('CMPT 125', '2025-4'))).toEqual([])
    expect(lost(took('CMPT 125', '2025-1'), took('CMPT 120', '2025-4'))).toEqual(['CMPT 120 by CMPT 125'])
    expect(lost(took('CMPT 225', '2025-1'), took('CMPT 125', '2025-4'))).toEqual(['CMPT 125 by CMPT 225'])
  })
  it('keeps the first of a two-way pair, whatever order the record lists them in', () => {
    expect(lost(took('BUS 202', '2025-7'), took('BUS 201', '2025-1'))).toEqual(['BUS 202 by BUS 201'])
    expect(lost(took('BUS 201', '2025-1'), took('BUS 202', '2025-1'))).toHaveLength(1)
  })
  it('ignores failed courses, retakes and courses that earned no credit themselves', () => {
    expect(lost(took('BUS 201', '2025-1', { grade: 'F' }), took('BUS 202', '2025-4'))).toEqual([])
    expect(lost(took('BUS 201', '2025-1', { grade: 'D' }), took('BUS 201', '2025-4'))).toEqual([])
    expect(lost(took('CMPT 135', '2025-1'), took('CMPT 125', '2025-4'), took('CMPT 120', '2025-7'))).toEqual(['CMPT 125 by CMPT 135'])
  })
  it('takes the units out of the count, so an area can’t look done', () => {
    const attempts = [took('BUS 201', '2025-1'), took('BUS 202', '2025-4')]
    const area = { id: 'p', name: 'p', short: 'p', calendarTerm: '2027-1', areas: [{ id: 'a', name: 'a', credits: 6, filter: { subjects: ['BUS'] } }] }
    expect(audit(area, { attempts }).status).toBe('met')
    expect(audit(area, { attempts, noCredit }).areas[0]).toMatchObject({ done: 3, status: 'missing' })
    expect(evaluate({ type: 'units', min: 6 }, { attempts, noCredit }).status).toBe('missing')
  })
  it('asks when it depends on the topic', () => {
    const attempts = [took('CMPT 419', '2025-1'), took('CMPT 410', '2025-7')]
    const area = { id: 'p', name: 'p', short: 'p', calendarTerm: '2027-1', areas: [{ id: 'a', name: 'a', credits: 6, filter: { subjects: ['CMPT'] } }] }
    expect(audit(area, { attempts, noCredit }).status).toBe('needs_advisor')
  })
  it('leaves co-op work terms out of the degree, but keeps them as prerequisites', () => {
    const ctx = { attempts: [took('CMPT 426', '2025-1', { grade: 'P' }), took('CMPT 225', '2025-1')], noDegreeUnits: ['CMPT 426'] }
    expect(evaluate({ type: 'units', min: 6 }, ctx).status).toBe('missing')
    expect(evaluate({ type: 'course', course: 'CMPT 426' }, ctx).status).toBe('met')
    const area = { id: 'p', name: 'p', short: 'p', calendarTerm: '2027-1', areas: [{ id: 'a', name: 'a', credits: 6, filter: { subjects: ['CMPT'] } }] }
    expect(audit(area, ctx).areas[0]).toMatchObject({ done: 3, status: 'missing' })
  })
  it('still counts a blocked course as a prerequisite', () => {
    expect(evaluate({ type: 'course', course: 'BUS 202' }, { attempts: [took('BUS 201', '2025-1'), took('BUS 202', '2025-4')], noCredit }).status).toBe('met')
  })
  it('warns in the planner before the student adds it', () => {
    const course = (code: string) => ({ code, title: code, credits: 3 })
    const ctx = { attempts: [took('CMPT 125', '2025-1'), took('CMPT 419', '2025-7')], noCredit }
    expect(checkPlacement(course('CMPT 120'), '2027-1', ctx)).toMatchObject({ light: 'red', reasons: [{ text: 'No credit for this after CMPT 125' }] })
    expect(checkPlacement(course('CMPT 410'), '2027-1', ctx).light).toBe('yellow')
    expect(checkPlacement(course('CMPT 225'), '2027-1', ctx).light).toBe('green')
  })
})
