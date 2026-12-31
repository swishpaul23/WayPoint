import { beforeAll, describe, expect, it } from 'vitest'
import { standing } from '../account/programs'
import { findCourse, guessPrograms, programsFor, setCatalog } from '../data/catalog'
import { DEMO_CATALOG } from '../demo/catalog'
import { auditAll, leavesOf, type AuditArea } from './audit'
import { autoPlan } from './autoplan'
import { checkPlacement, evaluate, type Context } from './rules'
import type { Attempt, Grade, Mark, TermId } from './types'

beforeAll(() => setCatalog(DEMO_CATALOG))

const took = (code: string, labels = '', credits = 3, grade: Grade | Mark = 'B', term = '2026-1'): Attempt =>
  ({ code, title: code, credits, term, state: 'completed', grade, atSfu: true, designations: labels ? labels.split(' ') : [] })
const many = (...codes: string[]) => codes.map((c) => took(c))

const lower = [took('CMPT 105W', 'W'), took('CMPT 120', 'Q B-Sci'), took('CMPT 125', 'Q'), took('CMPT 201', '', 4), took('CMPT 295', '', 4), took('MATH 151', 'Q'), took('MATH 152', 'Q'),
  ...many('CMPT 210', 'CMPT 225', 'CMPT 276', 'MACM 101', 'STAT 271', 'MATH 232')]
const core = [took('CMPT 307'), took('CMPT 376W', 'W')]
const breadth = [took('ECON 103', 'B-Soc'), took('PSYC 100', 'B-Soc'), took('HIST 101', 'B-Hum'), took('PHIL 100W', 'W B-Hum'), took('BISC 100', 'B-Sci'), took('PHYS 100', 'B-Sci'), ...many('GEOG 100', 'ENGL 101')]
const electives = many('HIST 102', 'HIST 200', 'HIST 210', 'POL 100', 'POL 200', 'GEOG 200', 'LING 100', 'LING 200', 'ENGL 200', 'ENGL 201')

/** 30 upper division computing units: 307, 376W, three other areas, four at the 400 level and one more. */
const cmpt30 = [...core, ...many('CMPT 310', 'CMPT 371', 'CMPT 354', 'CMPT 410', 'CMPT 420', 'CMPT 431', 'CMPT 454', 'CMPT 361')]
/** Two table courses on top of the 30 units, one of them math. */
const bsc = [...lower, ...cmpt30, ...many('CMPT 383', 'MACM 401', 'MACM 316'), ...breadth, ...electives, ...many('HIST 300', 'HIST 301')]
const psyc = many('PSYC 201', 'PSYC 210', 'PSYC 300', 'PSYC 301')
const ba = [...lower, ...cmpt30, took('CMPT 303'), ...psyc, ...breadth, ...electives, ...many('HIST 300', 'HIST 301', 'HIST 302')]

/** Fall 2024 rules, nothing counted twice: five areas, four more at the 400 level, and the table courses on top. */
const old33 = [...core, ...many('CMPT 310', 'CMPT 361', 'CMPT 371', 'CMPT 354', 'CMPT 410', 'CMPT 420', 'CMPT 431', 'CMPT 454')]
const oldBsc = [...lower, ...old33, ...many('CMPT 308', 'MACM 401', 'MACM 316', 'HIST 300', 'HIST 301'), ...breadth, ...electives]
const oldBa = [...lower, ...old33, ...many('CMPT 308'), ...psyc, ...breadth, ...electives, ...many('HIST 300', 'HIST 301')]

type Who = { degree?: 'bsc' | 'ba'; admitted?: TermId; declared?: TermId; area?: string } & Partial<Omit<Context, 'admitted'>>
function run(attempts: Attempt[], { degree = 'bsc', admitted = '2026-7', declared, area, ...extra }: Who = {}) {
  const major = `cmpt-${degree}`
  const programs = ['sfu-major', major, ...(area ? [`${major}-${area}`] : [])]
  const admittedTo = declared ? { [major]: declared } : {}
  const sources = programsFor(programs, admitted, admittedTo)
  return auditAll(sources, { attempts, noDegreeUnits: DEMO_CATALOG.noDegreeUnits, ...standing({ programs, admittedTo }, admitted), ...extra })
}
const open = (r: ReturnType<typeof run>) => r.flatMap((p) => p.areas.flatMap(function leaves(a: AuditArea): string[] {
  return a.children.length ? a.children.flatMap(leaves) : a.status === 'met' ? [] : [`${p.id.replace(/^cmpt-(bsc|ba)/, '')}/${a.id} ${a.status}`]
}))
const without = (as: Attempt[], ...codes: string[]) => as.filter((a) => !codes.includes(a.code))
const graded = (as: Attempt[], code: string, grade: Grade | Mark) => as.map((a) => (a.code === code ? { ...a, grade } : a))
const units = (as: Attempt[]) => as.reduce((n, a) => n + a.credits, 0)

const NOW: [string, Attempt[], Who][] = [['BSc', bsc, { degree: 'bsc' }], ['BA', ba, { degree: 'ba' }]]
const OLD: [string, Attempt[], Who][] = [['BSc', oldBsc, { degree: 'bsc', admitted: '2024-7' }], ['BA', oldBa, { degree: 'ba', admitted: '2024-7' }]]

describe.each([...NOW.map(([n, a, w]) => [`${n}, Fall 2026 on`, a, w] as const), ...OLD.map(([n, a, w]) => [`${n}, Fall 2024 rules`, a, w] as const)])('Computing Science %s', (_name, done, who) => {
  it('is done for a finished student', () => {
    expect(units(done)).toBeGreaterThanOrEqual(120)
    expect(open(run(done, who))).toEqual([])
  })
  it('names exactly the course that is missing', () => {
    expect(open(run([...without(done, 'STAT 271'), took('HIST 103')], who))).toEqual(['/ld-all missing'])
    // Swapped for another computing course, so only the course itself is missing.
    expect(open(run([...without(done, 'CMPT 376W'), took('CMPT 384'), took('HIST 106W', 'W')], who))).toEqual(['/ud-core missing', ':wqb/w-ud missing'])
  })
  it('does not accept a failed course, or a D in the writing course', () => {
    expect(open(run([...graded(done, 'CMPT 225', 'F'), took('HIST 103')], who))).toEqual(['/ld-all low_grade'])
    expect(open(run(graded(done, 'CMPT 376W', 'D'), who))).toContain(':wqb/w-ud missing')
  })
  it('needs a 2.00 in upper division computing', () => {
    const low = done.map((a) => (/^(CMPT|MACM) [34]/.test(a.code) ? { ...a, grade: 'C-' as Grade } : { ...a, grade: 'A' as Grade }))
    expect(open(run(low, who))).toContain('/gpa low_grade')
  })
  it('asks about MATH 154 with a B+, and turns down a B', () => {
    const math = (g: Grade) => open(run([...without(done, 'MATH 151'), took('MATH 154', 'Q', 3, g)], who))
    expect(math('B+')).toEqual(['/ld-calc1 needs_advisor'])
    expect(math('B')).toEqual(['/ld-calc1 low_grade'])
  })
  it('counts CMPT 130 and 135 in place of 120 and 125', () => {
    expect(open(run([...without(done, 'CMPT 120', 'CMPT 125'), took('CMPT 130', 'Q B-Sci'), took('CMPT 135', 'Q')], who))).toEqual([])
  })
  it('does not count co-op terms', () => {
    const coop = many('CMPT 426', 'CMPT 427', 'CMPT 428', 'CMPT 429')
    const r = open(run([...without(done, 'CMPT 410', 'CMPT 420', 'CMPT 431', 'CMPT 454'), ...coop], who))
    expect(r).toContain('/depth missing')
  })
  it('wants two thirds of the computing courses from SFU, and never guesses where they were taken', () => {
    const upper = done.filter((a) => /^CMPT [34]/.test(a.code)).map((a) => a.code).slice(0, 5)
    const moved = (atSfu: boolean | undefined) => done.map((a) => { const { atSfu: _, ...rest } = a; return upper.includes(a.code) ? { ...rest, ...(atSfu !== undefined && { atSfu }) } : a })
    expect(open(run(moved(false), who))).toContain('/sfu-ud missing')
    expect(open(run(moved(undefined), who))).toContain('/sfu-ud needs_advisor')
  })
  it('gives a new student nothing for free', () => {
    const programs = programsFor(['sfu-major', `cmpt-${who.degree}`], who.admitted ?? '2026-7')
    const r = run([], who)
    for (const p of programs) for (const a of leavesOf(p.areas)) expect(open(r).some((o) => o.includes(`/${a.id} `)), a.id).toBe(true)
  })
})

describe('Computing Science from Fall 2026', () => {
  it('needs four different areas', () => {
    const three = [...without(bsc, 'CMPT 354', 'CMPT 454', 'CMPT 361', 'CMPT 383'), ...many('CMPT 417', 'CMPT 405', 'CMPT 308', 'CMPT 409')]
    expect(open(run(three))).toEqual(['/breadth missing'])
  })
  it('lets an area course count toward the 400 level units', () => {
    expect(open(run([...without(bsc, 'CMPT 310', 'CMPT 361'), ...many('CMPT 384', 'CMPT 308')]))).toEqual([])
  })
  it('asks about CMPT 415 instead of counting it', () => {
    expect(open(run([...without(bsc, 'CMPT 420'), took('CMPT 415')]))).toEqual(['/depth needs_advisor'])
  })
  it('wants 30 CMPT units in the BSc and 33 in the BA', () => {
    expect(open(run([...without(bsc, 'CMPT 361', 'CMPT 383'), ...many('MATH 308', 'HIST 302')]))).toEqual(['/ud-cmpt missing'])
    expect(open(run([...without(ba, 'CMPT 303'), took('MACM 401')], { degree: 'ba' }))).toEqual(['/ud-cmpt missing'])
  })
  it('wants the BA’s 15 units in one subject, six of them upper division', () => {
    const split = [...without(ba, 'PSYC 300', 'PSYC 301'), ...many('SA 300', 'SA 301')]
    expect(open(run(split, { degree: 'ba' }))).toEqual([]) // HIST has 15 with six upper division.
    const none = without(split, 'HIST 300', 'HIST 301', 'HIST 302')
    expect(open(run([...none, ...many('BISC 300', 'BISC 301', 'BISC 302')], { degree: 'ba' }))).toEqual(['/arts missing'])
  })
})

describe('the BSc’s two table courses', () => {
  it('come on top of the 30 computing units', () => {
    expect(open(run([...without(bsc, 'MACM 401'), took('HIST 302')]))).toEqual(['/tables missing'])
    expect(open(run([...without(bsc, 'MACM 401', 'CMPT 383'), ...many('HIST 302', 'POL 300')]))).toEqual(['/tables missing'])
  })
  it('never include MACM 316, or a course outside the tables', () => {
    expect(open(run([...without(bsc, 'MACM 401'), took('MATH 320')]))).toEqual(['/tables missing'])
  })
  it('can be all computing, or all math', () => {
    expect(open(run([...without(bsc, 'MACM 401'), took('CMPT 308')]))).toEqual([])
    expect(open(run([...without(bsc, 'CMPT 383'), took('MATH 308')]))).toEqual([])
  })
  it('are not asked of the BA', () => { expect(open(run(ba, { degree: 'ba' }))).toEqual([]) })
})

describe('Computing Science under the Fall 2024 rules', () => {
  const who: Who = { admitted: '2024-7' }
  it('is not done with what is enough today', () => {
    const four = [...without(bsc, 'CMPT 361', 'CMPT 383'), ...many('CMPT 308', 'CMPT 417')]
    expect(open(run(four, { declared: '2026-7' }))).toEqual([])
    expect(open(run(four, who)).length).toBeGreaterThan(0)
  })
  it('does not count one course for both an area and the 400 level units', () => {
    // Still five areas and enough units, but one 400 level course would have to count twice.
    expect(open(run([...without(oldBsc, 'CMPT 361', 'CMPT 308'), ...many('CMPT 461', 'HIST 303')], who)).join()).toMatch(/missing/)
  })
})

describe('which computing rules a student gets', () => {
  const calendar = (admitted: TermId, declared?: TermId) => programsFor(['cmpt-bsc'], admitted, declared ? { 'cmpt-bsc': declared } : {})[0]!
  it.each([['2024-7', undefined, '2024-7'], ['2026-4', undefined, '2024-7'], ['2024-7', '2026-7', '2026-7'], ['2026-7', undefined, '2026-7'], ['2027-1', undefined, '2027-1'], ['2022-7', '2025-1', '2024-7']])(
    'admitted %s, declared %s: the %s calendar', (admitted, declared, term) => {
      expect(calendar(admitted, declared).calendarTerm).toBe(term)
      expect(calendar(admitted, declared).tooOld).toBeUndefined()
    })
  it('never says done to someone from before Fall 2024', () => {
    const r = run([...oldBsc, took('CMPT 300')], { admitted: '2023-7' }).find((p) => p.id === 'cmpt-bsc')!
    expect(r.status).toBe('needs_advisor')
    expect(open([r])).toHaveLength(leavesOf(programsFor(['cmpt-bsc'], '2023-7')[0]!.areas).length)
    expect(JSON.stringify(r)).toContain('before Fall 2024')
  })
  it('leaves programs with one calendar as they were', () => {
    expect(programsFor(['cmpt-minor'], '2020-7')[0]!.tooOld).toBeUndefined()
  })
  it('reads the degree from a transcript, and not joint or honours programs', () => {
    expect(guessPrograms('Major in Computing Science, Bachelor of Science')).toEqual(['sfu-major', 'cmpt-bsc'])
    expect(guessPrograms('Bachelor of Arts Major in Computing Science')).toEqual(['sfu-major', 'cmpt-ba'])
    expect(guessPrograms('Joint Major in Mathematics and Computing Science, Bachelor of Science')).toEqual([])
    expect(guessPrograms('Major in Computing Science')).toEqual([])
  })
})

describe('concentrations', () => {
  const ai = [...without(bsc, 'CMPT 361'), took('CMPT 417')]
  it('need four courses in the area, two at the 400 level, and share them with the major', () => {
    expect(open(run(ai, { area: 'ai' }))).toEqual([])
    expect(open(run(bsc, { area: 'ai' }))).toEqual(['-ai/four missing'])
    const theory = [...without(bsc, 'CMPT 361', 'HIST 300', 'HIST 301'), ...many('CMPT 308', 'MACM 300', 'CMPT 405')]
    expect(open(run(theory, { area: 'theory' }))).toEqual(['-theory/two-400 missing'])
  })
  it('are never required', () => { expect(open(run(bsc))).toEqual([]) })
})

describe('the 2.40 GPA for computing courses', () => {
  const place = (code: string, grade?: Grade) => checkPlacement(findCourse(code)!, '2027-4', { attempts: grade ? [...lower.map((a) => ({ ...a, grade }))] : [] })
  it('warns in yellow from the 200 level up, and says both numbers', () => {
    const r = place('CMPT 307', 'C')
    expect(r.light).toBe('yellow')
    expect(r.reasons[0]!.text).toMatch(/2\.40.*2\.00/)
    expect(place('CMPT 307', 'B').light).toBe('green')
  })
  it('says nothing for other courses, or before there are grades', () => {
    expect(place('MACM 316', 'C').light).toBe('green')
    expect(place('CMPT 225').reasons.map((r) => r.text).join()).not.toContain('2.40')
  })
})

describe('new prerequisites', () => {
  const check = (code: string, attempts: Attempt[]) => evaluate(findCourse(code)!.prereq!, { attempts, term: '2027-7' }).status
  it.each([
    ['MATH 152', took('MATH 151', '', 3, 'C-'), 'met'], ['MATH 152', took('MATH 157', '', 3, 'B-'), 'low_grade'], ['MATH 152', took('MATH 157', '', 3, 'B'), 'met'],
    ['STAT 271', took('CMPT 210', '', 3, 'D'), 'low_grade'], ['MACM 101', took('MATH 151', '', 3, 'D'), 'met'], ['MATH 232', took('MACM 101'), 'met'],
    ['MATH 151', took('HIST 101'), 'needs_advisor'],
  ] as const)('%s after %o is %s', (code, a, status) => { expect(check(code, [a])).toBe(status) })
  it('lets STAT 270 run beside its math', () => {
    expect(check('STAT 270', [{ ...took('MATH 152'), state: 'draft', grade: undefined, term: '2027-7' }])).toBe('planned')
  })
})

describe('auto plan', () => {
  const plan = (degree: string, attempts: Attempt[], admitted = '2027-1', end = '2031-1', extra: string[] = []) => {
    const programs = ['sfu-major', `cmpt-${degree}`, ...extra]
    return autoPlan({ programs: programsFor(programs, admitted), find: findCourse, overrides: {}, pinnedCoop: [], start: '2027-4', end, summers: false, coops: 0,
      ctx: { attempts, noDegreeUnits: DEMO_CATALOG.noDegreeUnits, ...standing({ programs, admittedTo: {} }, admitted) } })
  }
  it.each([['bsc', '2027-1', []], ['ba', '2027-1', []], ['bsc', '2025-7', []], ['ba', '2025-7', []], ['bsc', '2027-1', ['cmpt-bsc-ai']], ['ba', '2027-1', ['cmpt-ba-theory']]])('plans a whole %s from nothing, admitted %s, %o', (degree, admitted, extra) => {
    const p = plan(degree, [], admitted, '2031-7', extra)
    expect(p.gaps).toEqual([])
    expect(p.ok).toBe(true)
    const total = [...p.attempts, ...p.standIns].reduce((n, a) => n + a.credits, 0)
    expect(total).toBeGreaterThanOrEqual(120)
    expect(total).toBeLessThanOrEqual(129)
    for (const a of p.attempts) if (findCourse(a.code)) expect(checkPlacement(findCourse(a.code)!, a.term!, { attempts: [...p.attempts, ...p.standIns] }).light, a.code).not.toBe('red')
  })
  it('still places computing courses with a GPA under 2.40', () => {
    const low = many('CMPT 120', 'CMPT 125', 'MACM 101', 'MATH 151').map((a) => ({ ...a, grade: 'C' as Grade }))
    const p = plan('bsc', low)
    expect(p.ok).toBe(true)
    expect(p.attempts.some((a) => a.code === 'CMPT 225' && a.term)).toBe(true)
  })
  it('builds the BA subject on what the student already has', () => {
    const p = plan('ba', many('PSYC 100', 'PSYC 102', 'PSYC 201', 'PSYC 300'))
    const arts = p.standIns.filter((a: Attempt & { slot?: string }) => a.slot === '15 units in one Arts and Social Sciences subject')
    expect(arts.reduce((n, a) => n + a.credits, 0)).toBeLessThanOrEqual(6)
    expect(arts.every((a) => a.code.startsWith('PSYC'))).toBe(true)
  })
})
