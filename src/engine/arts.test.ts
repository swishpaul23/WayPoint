import { beforeAll, describe, expect, it } from 'vitest'
import { declaredIn, standing } from '../account/programs'
import { findCourse, programList, programsFor, setCatalog } from '../data/catalog'
import { DEMO_CATALOG } from '../demo/catalog'
import { auditAll, leavesOf, type AuditArea } from './audit'
import { autoPlan } from './autoplan'
import { checkPlacement, type Context } from './rules'
import type { Attempt, Grade, Mark, TermId } from './types'

beforeAll(() => setCatalog(DEMO_CATALOG))

const took = (code: string, labels = '', credits = 3, grade: Grade | Mark = 'B'): Attempt =>
  ({ code, title: code, credits, term: '2026-1', state: 'completed', grade, atSfu: true, designations: labels ? labels.split(' ') : [] })
const many = (...codes: string[]) => codes.map((c) => took(c))
const without = (as: Attempt[], ...codes: string[]) => as.filter((a) => !codes.includes(a.code))
const graded = (as: Attempt[], code: string | RegExp, grade: Grade | Mark) => as.map((a) => ((typeof code === 'string' ? a.code === code : code.test(a.code)) ? { ...a, grade } : a))
const units = (as: Attempt[]) => as.reduce((n, a) => n + a.credits, 0)

type Who = { admitted?: TermId; declared?: TermId; area?: string }
function run(major: string, attempts: Attempt[], { admitted = '2026-7', declared, area }: Who = {}) {
  const programs = ['sfu-major', major, ...(area ? [`${major}-${area}`] : [])]
  const admittedTo = declared ? { [major]: declared } : {}
  return auditAll(programsFor(programs, admitted, admittedTo), { attempts, noDegreeUnits: DEMO_CATALOG.noDegreeUnits, ...standing({ programs, admittedTo }, admitted) })
}
const open = (r: ReturnType<typeof run>) => r.flatMap((p) => p.areas.flatMap(function leaves(a: AuditArea): string[] {
  return a.children.length ? a.children.flatMap(leaves) : a.status === 'met' ? [] : [`${p.id.replace(/^(psyc|crim|cmns|econ)-(bsc|ba)/, '')}/${a.id} ${a.status}`]
}))

/** Eight breadth courses outside each of these majors, one Writing and one Quantitative. */
const breadth = [took('LING 100', 'B-Soc'), took('GSWS 100', 'B-Soc'), took('HIST 101', 'B-Hum'), took('ENGL 111W', 'W B-Hum'), took('BISC 100', 'B-Sci'), took('PHYS 100', 'B-Sci'), took('GEOG 100'), took('MATH 100', 'Q')]
const arts = (n: number) => Array.from({ length: n }, (_, i) => took(`HIST ${200 + i}`))
const artsUpper = (n: number) => Array.from({ length: n }, (_, i) => took(`HIST ${300 + i}`))

const psyc = [...many('PSYC 100', 'PSYC 102', 'PSYC 221', 'PSYC 241', 'PSYC 250'), took('PSYC 201W', 'W', 4), took('PSYC 210', 'Q', 4), took('PSYC 300W', 'W', 4), took('PSYC 301', 'Q', 4),
  ...many('PSYC 330', 'PSYC 355', 'PSYC 362', 'PSYC 363', 'PSYC 370', 'PSYC 371', 'PSYC 381', 'PSYC 383'), ...breadth, ...arts(9), ...artsUpper(5)]
const crimLower = [...many('CRIM 101', 'CRIM 103', 'CRIM 104', 'CRIM 131', 'CRIM 135', 'CRIM 220', 'CRIM 230', 'CRIM 241', 'POL 151', 'PHIL 120', 'PSYC 100', 'PSYC 102'), took('SA 150', '', 4), took('STAT 203', 'Q')]
const crimCore = [took('CRIM 300W', 'W', 4), took('CRIM 320', 'Q', 4), took('CRIM 321', '', 4), took('CRIM 330', '', 4)]
const crimMore = many('CRIM 302', 'CRIM 304', 'CRIM 331', 'CRIM 335', 'CRIM 350', 'CRIM 402')
const crim = [...crimLower, ...crimCore, ...crimMore, ...breadth, ...arts(4), ...artsUpper(5)]
const econLower = [took('ECON 103', 'Q', 4), took('ECON 105', 'Q', 4), took('ECON 201', 'Q', 4), took('ECON 220W', 'W', 4), took('MATH 157', 'Q'), took('BUS 232', 'Q'), took('ECON 290')]
const econUpper = [took('ECON 302', '', 4), took('ECON 305', '', 4), took('ECON 333', '', 4), ...many('ECON 335', 'ECON 362', 'ECON 381', 'ECON 392', 'ECON 453'), took('ECON 355W', 'W', 4)]
const econ = [...econLower, ...econUpper, ...breadth, ...arts(9), ...artsUpper(5)]
const econBsc = [took('ECON 103', 'Q', 4), took('ECON 105', 'Q', 4), took('ECON 201', 'Q', 4), took('ECON 220W', 'W', 4), took('ECON 233', 'Q'), ...many('MATH 151', 'MATH 152', 'MATH 251', 'MATH 232', 'CMPT 120', 'CMPT 125', 'CMPT 225', 'MACM 101'),
  took('ECON 302', '', 4), took('ECON 305', '', 4), took('ECON 333', '', 4), took('ECON 435', '', 5), took('ECON 355W', 'W', 4), ...many('ECON 332', 'ECON 335', 'ECON 453'), ...breadth, ...arts(3), ...artsUpper(5)]
const cmnsLower = [took('CMNS 110'), took('CMNS 120W', 'W'), took('CMNS 130'), took('CMNS 201W', 'W', 4), took('CMNS 202', '', 4), ...many('CMNS 210', 'CMNS 215', 'CMNS 221', 'CMNS 230', 'CMNS 235')]
const cmnsUpper = [took('CMNS 304W', 'W', 4), ...['311', '312', '313', '314', '410', '425', '427'].map((n) => took(`CMNS ${n}`, '', 4))]
const cmns = [...cmnsLower, ...cmnsUpper, took('STAT 201', 'Q'), ...breadth, ...arts(7), ...artsUpper(4)]

const MAJORS: [string, Attempt[]][] = [['psyc-ba', psyc], ['crim-ba', crim], ['econ-ba', econ], ['econ-bsc', econBsc], ['cmns-ba', cmns]]

describe.each(MAJORS)('%s', (major, done) => {
  it('is done for a finished student', () => {
    expect(units(done)).toBeGreaterThanOrEqual(120)
    expect(open(run(major, done))).toEqual([])
  })
  it('gives a new student nothing for free', () => {
    const r = run(major, [])
    for (const p of programsFor(['sfu-major', major], '2026-7')) for (const a of leavesOf(p.areas)) expect(open(r).some((o) => o.includes(`/${a.id} `)), a.id).toBe(true)
  })
  it('notices any one of its own courses going missing, or being failed', () => {
    const subject = major.slice(0, 4).toUpperCase()
    const named = new Set(JSON.stringify(programsFor([major], '2026-7').map((p) => p.areas)).match(/"course":"[^"]+"/g)!.map((c) => c.slice(10, -1)))
    // Choices, such as either calculus course, are named too, but only the one this student took can go missing.
    for (const a of done.filter((x) => named.has(x.code))) {
      // Replaced by an elective at the same level, so unit totals can't be what notices.
      const instead = { ...took('ENGL 199', '', a.credits), code: Number(a.code.match(/\d/)![0]) > 2 ? `${subject} 399` : 'ENGL 199' }
      expect(open(run(major, [...without(done, a.code), instead])).length, `without ${a.code}`).toBeGreaterThan(0)
      expect(open(run(major, [...graded(done, a.code, 'F'), instead])).length, `failed ${a.code}`).toBeGreaterThan(0)
    }
  })
  it('wants a 2.00 or better in the subject', () => {
    const subject = major.slice(0, 4).toUpperCase()
    const low = done.map((a) => ({ ...a, grade: (a.code.startsWith(subject) ? 'C-' : 'A') as Grade }))
    expect(open(run(major, low))).toContain('/gpa low_grade')
  })
  it('never says done when it can’t tell where the courses were taken, or most were moved', () => {
    const { length } = done
    const moved = (atSfu: boolean | undefined) => done.map((a, i) => { const { atSfu: _, ...rest } = a; return i < length * 0.7 ? { ...rest, ...(atSfu !== undefined && { atSfu }) } : a })
    expect(open(run(major, moved(false))).length).toBeGreaterThan(0)
    expect(open(run(major, moved(undefined))).length).toBeGreaterThan(0)
  })
  it('makes no difference between saying the date and not, for a student only one version fits', () => {
    expect(open(run(major, done, { declared: '2026-7' }))).toEqual([])
  })
  it('auto plans the whole degree', () => {
    const programs = ['sfu-major', major]
    const plan = autoPlan({ programs: programsFor(programs, '2026-7', { [major]: '2026-7' }), find: findCourse, overrides: {}, pinnedCoop: [], start: '2027-1', end: '2032-1', summers: false, coops: 0,
      ctx: { attempts: [], noDegreeUnits: DEMO_CATALOG.noDegreeUnits, ...standing({ programs, admittedTo: { [major]: '2026-7' } }, '2026-7') } })
    expect([plan.ok, plan.gaps]).toEqual([true, []])
  })
})

describe('Psychology', () => {
  it('needs a C in PSYC 201W and a C- in PSYC 300W', () => {
    expect(open(run('psyc-ba', graded(psyc, 'PSYC 201W', 'C-')))).toEqual(['/ld-methods low_grade'])
    expect(open(run('psyc-ba', graded(psyc, 'PSYC 300W', 'D')))).toContain('/ud-300 low_grade')
  })
  it('asks about a transferred PSYC 201', () => {
    const moved = [...without(psyc, 'PSYC 201W'), { ...took('PSYC 201', '', 4), atSfu: false }]
    expect(open(run('psyc-ba', moved))).toEqual(['/ld-methods needs_advisor'])
  })
  it('wants a course from both groups', () => {
    expect(open(run('psyc-ba', [...without(psyc, 'PSYC 221'), took('PSYC 260')]))).toEqual(['/ld-areas missing'])
    expect(open(run('psyc-ba', [...without(psyc, 'PSYC 250'), took('PSYC 280')]))).toEqual([])
  })
  it('counts six units of directed study and research, and no more', () => {
    const base = without(psyc, 'PSYC 370', 'PSYC 371', 'PSYC 381', 'PSYC 383') // 20 units left.
    expect(open(run('psyc-ba', [...base, ...many('PSYC 493', 'PSYC 494', 'PSYC 370', 'PSYC 371')]))).toEqual([])
    expect(open(run('psyc-ba', [...base, ...many('PSYC 493', 'PSYC 494', 'PSYC 495', 'PSYC 370')]))).toEqual(['/ud-psyc missing'])
  })
  it('wants 15 upper division units from SFU, and no more than that', () => {
    const upper = psyc.filter((a) => /^PSYC 3/.test(a.code)).map((a) => a.code)
    const home = (n: number) => psyc.map((a) => (upper.includes(a.code) && upper.indexOf(a.code) >= n ? { ...a, atSfu: false } : a))
    expect(open(run('psyc-ba', home(5)))).not.toContain('/sfu-psyc missing') // 4 + 4 + 3 + 3 + 3
    expect(open(run('psyc-ba', home(4)))).toContain('/sfu-psyc missing')
    const unsure = home(4).map((a) => { const { atSfu, ...rest } = a; return atSfu === false ? rest : a })
    expect(open(run('psyc-ba', unsure))).toContain('/sfu-psyc needs_advisor')
  })
})

describe('Criminology', () => {
  it('needs a C- in every required course', () => {
    for (const code of ['CRIM 101', 'CRIM 241', 'SA 150', 'POL 151', 'STAT 203', 'PHIL 120', 'PSYC 102', 'CRIM 330']) {
      expect(open(run('crim-ba', graded(crim, code, 'D'))).length, code).toBeGreaterThan(0)
      expect(open(run('crim-ba', graded(crim, code, 'C-'))), code).toEqual([])
    }
  })
  it('wants a 200 division course besides CRIM 220 and 230', () => {
    expect(open(run('crim-ba', [...without(crim, 'CRIM 241'), took('HIST 230')]))).toEqual(['/ld-a200 missing'])
  })
  it('needs a 2.25, not a 2.00', () => {
    // C+ is 2.33, C is 2.00.
    expect(open(run('crim-ba', graded(crim, /./, 'C+')))).toEqual([])
    expect(open(run('crim-ba', graded(crim, /./, 'C')))).toEqual(['/cgpa low_grade', '/udgpa low_grade', '/gpa low_grade', '/ud-gpa low_grade'])
  })
  it('wants 32 criminology units since Summer 2026, and 30 before', () => {
    const thirty = [...without(crim, 'CRIM 402', 'CRIM 350'), took('CRIM 370', '', 2), took('HIST 310', '', 4)]
    expect(units(thirty.filter((a) => /^CRIM [34]/.test(a.code)))).toBe(30)
    expect(open(run('crim-ba', thirty, { admitted: '2024-7', declared: '2026-4' }))).toEqual(['/ud-crim missing'])
    expect(open(run('crim-ba', thirty, { admitted: '2024-7', declared: '2026-1' }))).toEqual([])
    expect(open(run('crim-ba', thirty, { admitted: '2024-7' }))).toEqual(['/ud-crim needs_advisor'])
  })
  it('never counts CRIM 301', () => {
    expect(open(run('crim-ba', [...without(crim, 'CRIM 402', 'CRIM 350'), ...many('CRIM 301', 'HIST 311')]))).toEqual(['/ud-crim missing'])
  })
  it('warns about upper division courses under a 2.25, and not at 2.25', () => {
    const at = (grade: Grade): Context => ({ attempts: [took('CRIM 101', '', 3, grade), took('CRIM 135', '', 3, grade), took('CRIM 230', '', 3, grade)] })
    const course = (code: string) => ({ code, title: code, credits: 3 })
    expect(checkPlacement(course('CRIM 331'), '2027-1', at('C')).light).toBe('yellow')
    expect(checkPlacement(course('CRIM 331'), '2027-1', at('C+')).light).toBe('green')
    expect(checkPlacement(course('CRIM 251'), '2027-1', at('C')).light).toBe('green')
  })
})

describe('Economics (BA)', () => {
  it('needs a C- in required courses and in the 30 units', () => {
    expect(open(run('econ-ba', graded(econ, 'BUS 232', 'D')))).toEqual(['/ld-all low_grade'])
    const thirty = without(econ, 'ECON 381')
    expect(open(run('econ-ba', graded([...thirty, took('HIST 310')], 'ECON 362', 'D')))).toEqual(['/ud-econ missing'])
  })
  it('asks about ECON 113 at the grade SFU gives, and turns down a lower one', () => {
    const first = (g: Grade, who: Who = {}) => open(run('econ-ba', [...without(econ, 'ECON 103'), took('ECON 113', 'Q', 4, g)], who))
    expect(first('B-')).toEqual(['/ld-micro needs_advisor'])
    expect(first('C+')).toEqual(['/ld-micro low_grade'])
    // It was an A- before Summer 2026.
    expect(first('B-', { admitted: '2025-7', declared: '2025-7' })).toEqual(['/ld-micro low_grade'])
    expect(first('A-', { admitted: '2025-7', declared: '2025-7' })).toEqual(['/ld-micro needs_advisor'])
  })
  it('waives the extra 200 division course only by asking', () => {
    const none = [...without(econ, 'ECON 290'), took('ECON 233', 'Q')]
    expect(open(run('econ-ba', none))).toEqual(['/ld-more missing'])
    expect(open(run('econ-ba', graded(none, 'ECON 201', 'A-')))).toEqual(['/ld-more needs_advisor'])
  })
  it('asks about calculus SFU added after the student declared', () => {
    const calc = [...without(econ, 'MATH 157'), took('MATH 151', 'Q')]
    expect(open(run('econ-ba', calc))).toEqual([])
    expect(open(run('econ-ba', calc, { admitted: '2023-7', declared: '2024-4' }))).toEqual(['/ld-calc needs_advisor'])
    expect(open(run('econ-ba', calc, { admitted: '2023-7' }))).toEqual(['/ld-calc needs_advisor'])
    expect(open(run('econ-ba', calc, { admitted: '2023-7', declared: '2024-7' }))).toEqual([])
  })
  it('wants 60 units in the faculty, and asks when languages make up the rest', () => {
    const few = (subject: string) => econ.map((a) => (/^HIST/.test(a.code) ? { ...a, code: a.code.replace('HIST', subject) } : a))
    expect(open(run('econ-ba', few('BISC')))).toEqual(['/fass missing'])
    expect(open(run('econ-ba', few('SPAN')))).toEqual(['/fass needs_advisor'])
  })
})

describe('the Economics concentrations', () => {
  const data = [...econ, ...many('ECON 334', 'ECON 480', 'DATA 260')] // 333, BUS 232, then 334, 335, 480 and DATA 260.
  it('Data Analysis: four courses, four of the six in economics', () => {
    const who = { area: 'data' }
    expect(open(run('econ-ba', data, who))).toEqual([])
    expect(open(run('econ-ba', without(data, 'DATA 260'), who))).toEqual(['-data/choice missing'])
    expect(open(run('econ-ba', [...without(data, 'ECON 334'), took('CMPT 129')], who))).toEqual(['-data/econ missing'])
    expect(open(run('econ-ba', graded(data, 'ECON 480', 'D'), who))).toContain('-data/choice missing')
  })
  it('Data Analysis before Fall 2026: STAT 260 counts, and DATA 260 asks', () => {
    const who = { area: 'data', admitted: '2025-7', declared: '2025-7' }
    expect(open(run('econ-ba', data, who))).toEqual(['-data/choice needs_advisor'])
    expect(open(run('econ-ba', [...without(data, 'DATA 260'), took('STAT 260')], who).slice(0, 4))).toContain('-data/choice needs_advisor') // The concentration's own date isn't known.
  })
  it('Data Analysis in Fall 2023: STAT 310 and 311 are one course', () => {
    const two = [...without(data, 'DATA 260'), ...many('STAT 310', 'STAT 311')]
    const sources = programsFor(['econ-ba-data'], '2023-7', { 'econ-ba-data': '2023-7' })
    const status = (as: Attempt[]) => open(auditAll(sources, { attempts: as }))
    expect(status(two)).toEqual([])
    expect(status(without(two, 'ECON 480'))).toContain('-data/choice missing')
  })
  // ECON 290, one of 335, 453 and 480, then four more with at least three in economics.
  const policy = [...econ, ...many('ECON 104', 'POL 253')] // 335, 362, 381, 392, 453, 355W and 104 are on the list.
  const just = (as: Attempt[], ...codes: string[]) => [...as.filter((a) => !/^ECON (104|335|355W|362|381|392|453)$|^POL/.test(a.code)), ...many(...codes)]
  it('Public Policy: five more, one of them from outside economics at most', () => {
    const area = (as: Attempt[]) => open(run('econ-ba', as, { area: 'policy' })).filter((x) => x.startsWith('-policy'))
    expect(area(policy)).toEqual([])
    expect(area(just(policy, 'ECON 335', 'ECON 362', 'ECON 381', 'ECON 392', 'POL 253'))).toEqual([])
    expect(area(just(policy, 'ECON 335', 'ECON 362', 'ECON 381', 'POL 253'))).toEqual(['-policy/choice missing'])
    expect(area(just(policy, 'ECON 335', 'ECON 362', 'ECON 381', 'POL 253', 'POL 100'))).toEqual(['-policy/choice missing'])
    expect(area(just(policy, 'ECON 104', 'ECON 362', 'ECON 381', 'ECON 392', 'POL 253'))).toEqual(['-policy/methods missing'])
    expect(area(just(policy, 'ECON 335', 'ECON 453', 'ECON 381', 'ECON 392', 'POL 253'))).toEqual([])
  })
  it('Public Policy never says done to someone from before it existed', () => {
    const r = open(run('econ-ba', policy, { area: 'policy', admitted: '2024-7', declared: '2024-7' })).filter((x) => x.startsWith('-policy'))
    expect(r).toEqual(['-policy/core needs_advisor', '-policy/methods needs_advisor', '-policy/choice needs_advisor'])
  })
  it('start no earlier than the major they are in', () => {
    expect(declaredIn('econ-ba-data', { 'econ-ba': '2026-7' }, '2024-7')).toEqual({ earliest: '2026-7' })
    expect(programList('concentration').filter((p) => p.parent === 'econ-ba').map((p) => [p.code, p.dated])).toEqual([['econ-ba-data', true], ['econ-ba-policy', true]])
  })
})

describe('Economics (BSc)', () => {
  it('needs a B in ECON 113, not a B-', () => {
    const first = (g: Grade) => open(run('econ-bsc', [...without(econBsc, 'ECON 103'), took('ECON 113', 'Q', 4, g)]))
    expect([first('B'), first('B-')]).toEqual([[], ['/ld-micro low_grade']])
  })
  it('does not count DATA 260 twice', () => {
    const once = [...without(econBsc, 'CMPT 125', 'CMPT 225'), ...many('DATA 260', 'HIST 220')]
    expect(open(run('econ-bsc', once))).toEqual(['/ld-more missing'])
    expect(open(run('econ-bsc', [...once, took('CMPT 125')]))).toEqual([])
    expect(open(run('econ-bsc', [...once, took('CMPT 225')]))).toEqual([])
  })
  it('wants a 400 division course besides ECON 435', () => {
    expect(open(run('econ-bsc', [...without(econBsc, 'ECON 453'), took('ECON 362')]))).toEqual(['/ud-400 missing'])
  })
})

describe('Communication', () => {
  it('needs seven 200 division and eight upper division courses since Fall 2025', () => {
    expect(open(run('cmns-ba', [...without(cmns, 'CMNS 235'), took('HIST 230')]))).toEqual(['/ld-200 missing'])
    expect(open(run('cmns-ba', [...without(cmns, 'CMNS 314'), took('HIST 310', '', 4)]))).toEqual(['/ud-courses missing', '/ud-cmns missing'])
    expect(open(run('cmns-ba', [...without(cmns, 'CMNS 427'), took('CMNS 315', '', 4)]))).toEqual(['/ud-400 missing'])
  })
  it('needed five and seven before', () => {
    const old = [...without(cmns, 'CMNS 235', 'CMNS 230', 'CMNS 314', 'CMNS 427'), took('HIST 230'), took('HIST 231'), took('HIST 310', '', 4), took('CMNS 315', '', 4)]
    expect(open(run('cmns-ba', old, { admitted: '2024-7', declared: '2025-4' }))).toEqual([])
    expect(open(run('cmns-ba', old, { admitted: '2024-7', declared: '2025-7' }))).toEqual(['/ld-200 missing', '/ud-courses missing', '/ud-cmns missing', '/ud-400 missing'])
    expect(open(run('cmns-ba', old, { admitted: '2024-7' })).every((x) => x.endsWith('needs_advisor'))).toBe(true)
  })
  it('does not count directed study, placements or practicums', () => {
    for (const code of ['CMNS 482', 'CMNS 489', 'CMNS 461', 'CMNS 495'])
      expect(open(run('cmns-ba', [...without(cmns, 'CMNS 427'), took(code, '', 4), took('HIST 310', '', 4)])), code).toEqual(['/ud-courses missing', '/ud-cmns missing', '/ud-400 missing'])
  })
  it('asks when directed study is needed to reach 44 upper division units', () => {
    const near = [...without(cmns, 'HIST 303'), took('CMNS 482', '', 3)]
    expect(units(near.filter((a) => /^\w+ [34]/.test(a.code)))).toBe(44)
    expect(open(run('cmns-ba', near))).toEqual(['/ud-units needs_advisor'])
  })
  it('wants six upper division and two 400 division courses from SFU', () => {
    const move = (...codes: string[]) => cmns.map((a) => (codes.includes(a.code) ? { ...a, atSfu: false } : a))
    expect(open(run('cmns-ba', move('CMNS 311', 'CMNS 312')))).toEqual([])
    expect(open(run('cmns-ba', move('CMNS 311', 'CMNS 312', 'CMNS 313')))).toEqual(['/sfu-ud missing'])
    expect(open(run('cmns-ba', move('CMNS 410', 'CMNS 425')))).toEqual(['/sfu-400 missing'])
  })
  it('needs a 2.25 in communication', () => {
    expect(open(run('cmns-ba', graded(cmns, /^CMNS/, 'C')))).toEqual(['/gpa low_grade'])
    expect(open(run('cmns-ba', graded(cmns, /^CMNS/, 'C+')))).toEqual([])
  })
})

describe('older calendars', () => {
  it.each([['psyc-ba', '2023-7', '2023-7'], ['psyc-ba', '2026-1', '2023-7'], ['crim-ba', '2026-1', '2023-7'], ['crim-ba', '2026-4', '2026-4'], ['econ-ba', '2024-4', '2023-7'], ['econ-ba', '2026-1', '2024-7'], ['econ-ba', '2026-7', '2026-4'], ['cmns-ba', '2025-4', '2023-7'], ['cmns-ba', '2026-7', '2025-7'], ['cmns-ba', '2027-1', '2027-1']])(
    '%s declared in %s follows %s', (code, declared, calendar) => expect(programsFor([code], declared, { [code]: declared })[0]!.calendarTerm).toBe(calendar))
  it.each(MAJORS)('%s: nothing is done for a student from before the first calendar', (major, done) => {
    const r = run(major, done, { admitted: '2021-7', declared: '2022-7' }).find((p) => p.id === major)!
    const statuses = r.areas.flatMap(function leaves(a: AuditArea): string[] { return a.children.length ? a.children.flatMap(leaves) : [a.status] })
    expect(statuses).not.toContain('met')
  })
  it('Psychology didn’t change, so an unknown date changes nothing', () => { expect(open(run('psyc-ba', psyc, { admitted: '2023-7' }))).toEqual([]) })
})

describe('auto plan', () => {
  it.each([['econ-ba', 'data', '2026-7'], ['econ-ba', 'policy', '2026-7'], ['econ-ba', 'data', '2024-7'], ['econ-ba', '', '2023-7'], ['crim-ba', '', '2024-7'], ['cmns-ba', '', '2024-7'], ['psyc-ba', '', '2023-7']])('plans %s %s declared in %s', (major, area, declared) => {
    const programs = ['sfu-major', major, ...(area ? [`${major}-${area}`] : [])], admittedTo = { [major]: declared, ...(area && { [`${major}-${area}`]: declared }) }
    const plan = autoPlan({ programs: programsFor(programs, declared, admittedTo), find: findCourse, overrides: {}, pinnedCoop: [], start: '2027-1', end: '2032-1', summers: false, coops: 0,
      ctx: { attempts: [], noDegreeUnits: DEMO_CATALOG.noDegreeUnits, ...standing({ programs, admittedTo }, declared) } })
    expect([plan.ok, plan.gaps]).toEqual([true, []])
  })
})

describe('with a minor', () => {
  it('an upper division course isn’t used by both', () => {
    const programs = ['sfu-major', 'econ-ba', 'bus-minor']
    const sources = programsFor(programs, '2026-7')
    expect(() => auditAll(sources, { attempts: econ, ...standing({ programs, admittedTo: {} }, '2026-7') })).not.toThrow()
  })
})
