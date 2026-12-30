import { describe, expect, it } from 'vitest'
import { audit, auditAll, type Area, type Program } from './audit'
import { evaluate, checkPlacement } from './rules'
import type { Attempt, Grade, Mark, Rule } from './types'

const took = (code: string, grade: Grade | Mark = 'A', credits = 3, extra: Partial<Attempt> = {}): Attempt => ({ code, title: code, credits, term: '2025-7', state: 'completed', grade, ...extra })
const now = (code: string): Attempt => ({ code, title: code, credits: 3, term: '2026-7', state: 'enrolled' })
const area = (id: string, extra: Partial<Area>): Area => ({ id, name: id, credits: 3, ...extra })
const program = (id: string, areas: Area[], extra: Partial<Program> = {}): Program => ({ id, name: `${id} program`, short: id, calendarTerm: '2026-7', areas, ...extra })
const list = (...courses: string[]) => ({ filter: { courses } })
const need = (course: string): Rule => ({ type: 'course', course, min_grade: 'C-' })
const codes = (p: ReturnType<typeof audit>, id: string) => p.areas.find((a) => a.id === id)!.courses.map((c) => c.code)
const statuses = (p: ReturnType<typeof audit>) => p.areas.map((a) => a.status)

describe('placing courses', () => {
  it('leaves a course for the area that has no other choice', () => {
    const p = audit(program('p', [area('wide', list('X 300', 'X 310')), area('narrow', list('X 300'))]), { attempts: [took('X 300'), took('X 310')] })
    expect(statuses(p)).toEqual(['met', 'met'])
    expect(codes(p, 'narrow')).toEqual(['X 300'])
  })
  it('keeps calendar order when several splits are as good', () => {
    const p = audit(program('p', [area('a', list('X 1', 'X 2')), area('b', list('X 1', 'X 2'))]), { attempts: [took('X 1')] })
    expect(statuses(p)).toEqual(['met', 'missing'])
  })
  it('sends courses an area doesn’t need to electives', () => {
    const p = audit(program('p', [area('a', list('X 1', 'X 2')), area('rest', { takesRest: true })]), { attempts: [took('X 1'), took('X 2')] })
    expect(statuses(p)).toEqual(['met', 'met'])
  })
  it('chooses with the area’s own rule in mind', () => {
    const p = audit(program('p', [area('a', { filter: { subjects: ['X'] } }), area('b', { filter: { subjects: ['X'] }, rule: need('X 1') })]), { attempts: [took('X 1'), took('X 2')] })
    expect(statuses(p)).toEqual(['met', 'met'])
    expect(codes(p, 'b')).toEqual(['X 1'])
  })
  it('keeps the student’s own move, even when it completes less', () => {
    const p = audit(program('p', [area('wide', list('X 300', 'X 310')), area('narrow', list('X 300'))]), { attempts: [took('X 300'), took('X 310')] }, { 'p:X 300': 'wide' })
    expect(statuses(p)).toEqual(['met', 'missing'])
  })
  it('lets an area that only looks at courses share them', () => {
    const p = audit(program('p', [area('w', { filter: { designations: ['W'] }, shared: true }), area('soc', { filter: { designations: ['B-Soc'] } }), area('hum', { filter: { designations: ['B-Hum'] } })]),
      { attempts: [took('X 1', 'A', 3, { designations: ['W', 'B-Soc', 'B-Hum'] })] })
    expect(statuses(p)).toEqual(['met', 'met', 'missing'])
  })
})

describe('when an area is done', () => {
  it('is not done while its own rule fails, whatever the credits say', () => {
    const p = audit(program('p', [area('a', { filter: { subjects: ['BUS'] }, rule: need('BUS 315') })]), { attempts: [took('BUS 410')] })
    expect(p.areas[0]).toMatchObject({ done: 3, status: 'missing' })
    expect(p.status).toBe('missing')
  })
  it('is not done while a required course is missing', () => {
    const p = audit(program('p', [area('a', { filter: { subjects: ['X'] }, required: ['X 1'] })]), { attempts: [took('X 2')] })
    expect(p.status).toBe('missing')
  })
  it('shows a failed required course instead of hiding it', () => {
    const p = audit(program('p', [area('a', { filter: { subjects: ['X'] }, required: ['X 1'], minGrade: 'C-' })]), { attempts: [took('X 1', 'F'), took('X 2')] })
    expect(p.areas[0]!.courses).toContainEqual(expect.objectContaining({ code: 'X 1', status: 'low_grade', grade: 'F' }))
    expect(p.status).toBe('low_grade')
  })
  it('is in progress while the last course is', () => {
    expect(audit(program('p', [area('a', list('X 1'))]), { attempts: [now('X 1')] }).status).toBe('in_progress')
  })
})

describe('details that could show a wrong "done"', () => {
  const any = { filter: { subjects: ['X'] } }
  it('does not count a course the student moved to electives', () => {
    const p = audit(program('p', [area('a', { ...any, rule: need('X 1') }), area('rest', { takesRest: true })]), { attempts: [took('X 1'), took('X 2')] }, { 'p:X 1': 'rest' })
    expect(p.areas[0]!.status).toBe('missing')
  })
  it('does not drop a low grade to pass a GPA rule', () => {
    const p = audit(program('p', [area('a', { ...any, rule: { type: 'gpa', min: 3 } }), area('rest', { takesRest: true })]), { attempts: [took('X 1', 'B'), took('X 2', 'D')] })
    expect(p.areas[0]!.status).toBe('low_grade')
  })
  it('accepts a renumbered course as the required one', () => {
    const p = audit(program('p', [area('a', { required: ['NEW 1'] })]), { attempts: [took('OLD 1')], sameAs: { 'NEW 1': 'OLD 1' } })
    expect(p.areas[0]!.courses.map((c) => [c.code, c.status])).toEqual([['OLD 1', 'met']])
  })
  it('asks when a finished course has no grade to check', () => {
    const p = audit(program('p', [area('a', { ...any, minGrade: 'C-' })]), { attempts: [{ ...took('X 1'), grade: undefined }] })
    expect(p.status).toBe('needs_advisor')
  })
})

describe('a major and a minor together', () => {
  const ud = (id: string) => program(id, [area('ud', { filter: { subjects: ['X'], level_min: 300 } })])
  it('counts an upper division course in one of them only', () => {
    expect(auditAll([ud('major'), ud('minor')], { attempts: [took('X 300')] }).map((p) => p.status)).toEqual(['met', 'missing'])
    expect(auditAll([ud('major'), ud('minor')], { attempts: [took('X 300'), took('X 310')] }).map((p) => p.status)).toEqual(['met', 'met'])
  })
  it('shares lower division courses', () => {
    const lower = (id: string) => program(id, [area('ld', { required: ['X 100'] })])
    expect(auditAll([lower('major'), lower('minor')], { attempts: [took('X 100')] }).map((p) => p.status)).toEqual(['met', 'met'])
  })
  it('lets the student choose which program gets it', () => {
    expect(auditAll([ud('major'), ud('minor')], { attempts: [took('X 300')] }, { 'minor:X 300': 'ud' }).map((p) => p.status)).toEqual(['missing', 'met'])
  })
  it('still counts it as an elective in the other program', () => {
    const major = program('major', [area('ud', { filter: { subjects: ['X'], level_min: 300 } }), area('rest', { takesRest: true })])
    const [first] = auditAll([major, ud('minor')], { attempts: [took('X 300')] }, { 'minor:X 300': 'ud' })
    expect(first!.areas.map((a) => a.done)).toEqual([0, 3])
  })
  it('sends a course both programs require to an advisor', () => {
    const both = (id: string) => program(id, [area('ud', { required: ['X 300'] })])
    const [first, second] = auditAll([both('major'), both('minor')], { attempts: [took('X 300')] })
    expect(first!.status).toBe('met')
    expect(second!.areas[0]!.courses[0]).toMatchObject({ code: 'X 300', status: 'needs_advisor' })
    expect(second!.areas[0]!.reasons[0]!.text).toContain('major program')
    expect(second!.status).not.toBe('met')
  })
  it('does not let university-wide rules use a course up', () => {
    const uni = program('uni', [area('ud', { filter: { level_min: 300 } })], { overlay: true })
    expect(auditAll([uni, ud('major')], { attempts: [took('X 300')] }).map((p) => p.status)).toEqual(['met', 'met'])
  })
})

/** Every possible split, with no shortcuts. */
function mostAreas(areas: Area[], attempts: Attempt[], at = 0, used: number[] = areas.map(() => 0)): number {
  if (at === attempts.length) return areas.filter((a, i) => used[i]! >= a.credits!).length
  const a = attempts[at]!
  return Math.max(mostAreas(areas, attempts, at + 1, used), ...areas.flatMap((area, i) =>
    area.filter!.courses!.includes(a.code) ? [mostAreas(areas, attempts, at + 1, used.map((u, j) => (j === i ? u + a.credits : u)))] : []))
}

describe('compared with trying everything', () => {
  it('completes as many areas on 400 random cases', () => {
    let seed = 7
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n
    for (let i = 0; i < 400; i++) {
      const attempts = Array.from({ length: 1 + random(7) }, (_, k) => took(`X ${100 + k}`, 'A', 3 + random(2)))
      const areas = Array.from({ length: 1 + random(4) }, (_, k) => area(`a${k}`, { credits: 3 * (1 + random(3)), ...list(...attempts.filter(() => random(2)).map((a) => a.code)) }))
      const got = audit(program('p', areas), { attempts }).areas
      expect(got.filter((a) => a.status === 'met').length, `case ${i}`).toBe(mostAreas(areas, attempts))
      const placed = got.flatMap((a) => a.courses.map((c) => c.code))
      expect(new Set(placed).size).toBe(placed.length)
    }
  })
  it('does the same across a major and a minor, without using a course twice', () => {
    let seed = 11
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n
    for (let i = 0; i < 300; i++) {
      const attempts = Array.from({ length: 1 + random(7) }, (_, k) => took(`X ${300 + k}`, 'A', 3 + random(2)))
      const areas = Array.from({ length: 4 }, (_, k) => area(`a${k}`, { credits: 3 * (1 + random(2)), ...list(...attempts.filter(() => random(2)).map((a) => a.code)) }))
      const got = auditAll([program('major', areas.slice(0, 2)), program('minor', areas.slice(2))], { attempts }).flatMap((p) => p.areas)
      expect(got.filter((a) => a.status === 'met').length, `case ${i}`).toBe(mostAreas(areas, attempts))
      const placed = got.flatMap((a) => a.courses.map((c) => c.code))
      expect(new Set(placed).size).toBe(placed.length)
    }
  })
  it('stays quick and never guesses "done" on a very tangled record', () => {
    const attempts = Array.from({ length: 45 }, (_, k) => took(`X ${100 + k}`, 'A', 3 + (k % 2)))
    const areas = Array.from({ length: 9 }, (_, k) => area(`a${k}`, { credits: 17, filter: { courses: attempts.filter((_, j) => (j * 7 + k * 5) % 3).map((a) => a.code) } }))
    const started = performance.now()
    const got = audit(program('p', areas), { attempts })
    expect(performance.now() - started).toBeLessThan(1000)
    for (const a of got.areas) {
      const units = a.courses.reduce((n, c) => n + c.credits, 0)
      expect(a.status).toBe(units >= 17 ? 'met' : 'needs_advisor')
    }
  })
})

describe('new rule types', () => {
  const run = (rule: Rule, attempts: Attempt[], extra = {}) => evaluate(rule, { attempts, ...extra }).status
  it('does not let a P pass a pool with a minimum grade', () => {
    const rule: Rule = { type: 'courses_from', min_courses: 1, min_grade: 'C-', filter: { subjects: ['X'] } }
    expect(run(rule, [took('X 1', 'P')])).toBe('needs_advisor')
    expect(run(rule, [took('X 1', 'P'), took('X 2', 'B')])).toBe('met')
    expect(run({ ...rule, min_grade: undefined }, [took('X 1', 'P')])).toBe('met')
  })
  it('needs courses from different groups, one group for each course', () => {
    const rule: Rule = { type: 'courses_from', min_courses: 2, min_groups: 2, groups: [{ courses: ['X 1', 'X 2'] }, { courses: ['X 1', 'X 3'] }], filter: { subjects: ['X'] } }
    expect(run(rule, [took('X 1')])).toBe('missing')
    expect(run(rule, [took('X 2'), took('X 4')])).toBe('missing')
    expect(run(rule, [took('X 1'), took('X 2')])).toBe('met')
    expect(run(rule, [took('X 1'), now('X 2')])).toBe('in_progress')
  })
  it('counts only so many from a limited list', () => {
    const rule: Rule = { type: 'courses_from', min_courses: 3, limits: [{ filter: { subjects: ['Y'] }, max_courses: 1 }], filter: {} }
    expect(run(rule, [took('X 1'), took('Y 1'), took('Y 2')])).toBe('missing')
    expect(run(rule, [took('X 1'), took('X 2'), took('Y 2')])).toBe('met')
  })
  it('closes a course once there are too many credits', () => {
    const rule: Rule = { type: 'units', max: 30 }
    expect(run(rule, [], { transferCredits: 30 })).toBe('met')
    expect(run(rule, [took('X 1')], { transferCredits: 30 })).toBe('missing')
  })
  it('checks programs, and asks when it doesn’t know them', () => {
    const rule: Rule = { type: 'program', programs: ['bus-major'], name: 'Business majors' }
    expect(run(rule, [], { programs: ['bus-major'] })).toBe('met')
    expect(run(rule, [], { programs: ['cs-major'] })).toBe('missing')
    expect(run(rule, [])).toBe('needs_advisor')
  })
  it('shows a note without letting it pass or block anything', () => {
    const note: Rule = { type: 'note', text: 'Best taken with BUS 360W' }
    expect(run({ type: 'all', of: [need('X 1'), note] }, [took('X 1')])).toBe('met')
    expect(run({ type: 'any', of: [need('X 1'), note] }, [])).toBe('missing')
    expect(checkPlacement({ code: 'Z 1', title: '', credits: 3, prereq: note }, '2027-1', { attempts: [] }).light).toBe('green')
  })
  it('matches WQB labels and leaves out a subject', () => {
    const rule: Rule = { type: 'courses_from', min_units: 3, filter: { designations: ['Q'], exclude_subjects: ['MATH'] } }
    expect(run(rule, [took('MATH 151', 'A', 3, { designations: ['Q'] })])).toBe('missing')
    expect(run(rule, [took('STAT 270', 'A', 3, { designations: ['Q'] })])).toBe('met')
    expect(run(rule, [took('STAT 270')])).toBe('missing')
  })
  it('checks how much was taken at SFU', () => {
    const rule: Rule = { type: 'residency', min_fraction: 0.5, program_units: 12 }
    const sfu = (code: string, atSfu?: boolean) => took(code, 'A', 3, { atSfu })
    expect(run(rule, [sfu('X 1', true), sfu('X 2', true)])).toBe('met')
    expect(run(rule, [sfu('X 1', true)])).toBe('missing')
    expect(run(rule, [sfu('X 1', true), sfu('X 2')])).toBe('needs_advisor')
    expect(run(rule, [sfu('X 1', true), sfu('X 2', true)], { transferCredits: 9 })).toBe('missing')
  })
})
