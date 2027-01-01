import { beforeAll, describe, expect, it } from 'vitest'
import { minorFits, standing } from '../account/programs'
import { findCourse, guessPrograms, programList, programsFor, setCatalog } from '../data/catalog'
import { DEMO_CATALOG } from '../demo/catalog'
import { auditAll, leavesOf, type AuditArea } from './audit'
import { autoPlan } from './autoplan'
import type { Attempt, Grade, Mark, TermId } from './types'

beforeAll(() => setCatalog(DEMO_CATALOG))

const took = (code: string, credits = 3, grade: Grade | Mark = 'B'): Attempt => ({ code, title: code, credits, term: '2026-1', state: 'completed', grade, atSfu: true, designations: [] })
/** "HIST 101 102" is two courses. */
const many = (list: string, credits = 3) => { const [s, ...n] = list.split(' '); return n.map((x) => took(`${s} ${x}`, credits)) }
const without = (as: Attempt[], ...codes: string[]) => as.filter((a) => !codes.includes(a.code))
const graded = (as: Attempt[], code: string | RegExp, grade: Grade | Mark) => as.map((a) => ((typeof code === 'string' ? a.code === code : code.test(a.code)) ? { ...a, grade } : a))
const moved = (as: Attempt[], ...codes: string[]) => as.map((a) => (codes.includes(a.code) ? { ...a, atSfu: false } : a))

const run = (minor: string, attempts: Attempt[], declared: TermId = '2027-1', others: string[] = []) => {
  const programs = [...others, minor], admittedTo = { [minor]: declared }
  return auditAll(programsFor(programs, declared, admittedTo), { attempts, noDegreeUnits: DEMO_CATALOG.noDegreeUnits, ...standing({ programs, admittedTo }, declared) })
}
const leaves = (a: AuditArea): AuditArea[] => (a.children.length ? a.children.flatMap(leaves) : [a])
const open = (r: ReturnType<typeof run>, id = r.at(-1)!.id) => r.find((p) => p.id === id)!.areas.flatMap(leaves).filter((a) => a.status !== 'met').map((a) => `${a.id} ${a.status}`)

const calc = many('MATH 151 152')
const DONE: Record<string, Attempt[]> = {
  'bus-minor': many('BUS 200 251 272 221 233 237 311 340 341 401 381').concat(took('ECON 103', 4)),
  'psyc-minor': [...many('PSYC 100 102 241 250 330 355 362 370 381'), took('PSYC 201W', 4)],
  'crim-minor': many('CRIM 101 131 135 331 335 350 402 302'),
  'econ-minor': [...many('ECON 103 105 201', 4), ...many('ECON 290 335 362 381 392 453')],
  'cmns-minor': [...many('CMNS 110 120W 130'), ...many('CMNS 311 312 313 410', 4)],
  'kin-minor': many('BPK 110 140 142 143 105 201 325 342 303 310 340'),
  'bphy-minor': [...many('BISC 101 102', 4), ...many('CHEM 121 281', 4), ...many('CHEM 122 126 282', 2), ...many('BPK 142 205 207 305 306 325 307 310'), ...many('MBB 222 231'), ...many('MATH 154 155'), ...many('PHYS 101 102')],
  'bisc-minor': [...many('BISC 101 102', 4), ...many('BISC 202 204 300 303 306 316 333')],
  'hsci-minor': [took('HSCI 130', 4), ...many('HSCI 100 204 207 230 211 212 305 312 319W 330 340')],
  'math-minor': [...calc, ...many('MATH 232 251 308 320 322 340 343')],
  'stat-minor': [...calc, ...many('STAT 270 302 330 380 410'), took('DATA 260'), took('BUS 336', 4)],
  'pol-minor': [...many('POL 100 221 222'), took('POL 200W', 4), ...many('POL 321 324', 4), ...many('IS 302 304', 4)],
  'phil-minor': many('PHIL 320 321 326 329 350'),
  'engl-minor': [...many('ENGL 111W 112W 202 203'), ...many('ENGL 300 312 320 400W', 4)],
  'hist-minor': [...many('HIST 101 102 204'), ...many('HIST 325 326 338 436', 4)],
  'soc-minor': [...many('SA 150 250 101', 4), ...many('SA 321 325 322 450', 4)],
}
/** What SFU leaves to an advisor, so it's never simply done. */
const ALWAYS: Record<string, string[]> = { 'bisc-minor': ['approval needs_advisor'] }
const still = (m: string) => ALWAYS[m] ?? []
const MINORS = Object.entries(DONE)

it('covers every minor in the app', () => expect([...programList('minor').map((p) => p.code)].sort()).toEqual([...Object.keys(DONE), 'cmpt-minor'].sort()))

describe.each(MINORS)('%s', (minor, done) => {
  it('is done for a finished student, apart from what only an advisor can say', () => expect(open(run(minor, done))).toEqual(still(minor)))
  it('gives a new student nothing for free, in any calendar', () => {
    for (const v of DEMO_CATALOG.programs.filter((p) => p.code === minor))
      expect(open(run(minor, [], v.calendar_term))).toHaveLength(leavesOf(programsFor([minor], v.calendar_term, { [minor]: v.calendar_term })[0]!.areas).length)
  })
  it('notices any one course missing or failed', () => {
    for (const a of done) {
      expect(open(run(minor, without(done, a.code))).length, `without ${a.code}`).toBeGreaterThan(still(minor).length)
      expect(open(run(minor, graded(done, a.code, 'F'))).length, `failed ${a.code}`).toBeGreaterThan(still(minor).length)
    }
  })
  it('needs a 2.00 in the subject', () => expect(open(run(minor, graded(done, /./, 'C-')))).toContain('gpa low_grade'))
  it('never says done when most of it was taken elsewhere, or nobody knows where', () => {
    const upper = done.filter((a) => /^\w+ [34]/.test(a.code)).map((a) => a.code)
    expect(open(run(minor, moved(done, ...upper.slice(0, -1)))).length).toBeGreaterThan(still(minor).length)
    expect(open(run(minor, done.map(({ atSfu: _, ...a }) => a))).length).toBeGreaterThan(still(minor).length)
  })
  it('does not share upper division courses with a major', () => {
    // The same courses, all claimed by a made-up major first.
    const upper = done.filter((a) => /^\w+ [34]/.test(a.code))
    const rival = { id: 'rival', name: 'Rival', short: 'Rival', calendarTerm: '2027-1', areas: [{ id: 'all', name: 'All', credits: upper.reduce((n, a) => n + a.credits, 0), filter: { courses: upper.map((a) => a.code) } }] }
    const [first, second] = auditAll([rival, ...programsFor([minor], '2027-1', { [minor]: '2027-1' })], { attempts: done, programs: [minor] })
    expect([first!.status, second!.areas.flatMap(leaves).find((a) => a.id === 'upper')!.status]).not.toEqual(['met', 'met'])
  })
  it('asks a student from before Fall 2023', () => {
    const r = programsFor([minor], '2022-7', { [minor]: '2022-7' })[0]!
    expect(r.tooOld).toBeTruthy()
  })
  it('fits in an auto plan beside a major', () => {
    const major = minorFits(minor, ['crim-ba']) ? 'crim-ba' : 'psyc-ba'
    const programs = ['sfu-major', major, minor], admittedTo = { [major]: '2026-7', [minor]: '2027-1' }
    const plan = autoPlan({ programs: programsFor(programs, '2026-7', admittedTo), find: findCourse, overrides: {}, pinnedCoop: [], start: '2027-1', end: '2033-1', summers: false, coops: 0,
      ctx: { attempts: [], noDegreeUnits: DEMO_CATALOG.noDegreeUnits, ...standing({ programs, admittedTo }, '2026-7') } })
    expect(plan.gaps).toEqual([])
    expect(plan.ok).toBe(true)
  })
})

describe('what each minor asks for', () => {
  const now = (m: string, as: Attempt[], term?: TermId) => open(run(m, as, term))
  it('Business: one swap from the second list, not two', () => {
    const b = DONE['bus-minor']!
    expect(now('bus-minor', [...without(b, 'BUS 221'), took('PHIL 105')])).toEqual([])
    expect(now('bus-minor', [...without(b, 'BUS 221', 'BUS 233'), ...many('PHIL 105 110')])).toEqual(['ld-three missing'])
  })
  it('Business: BUS 401 has to be from SFU, and a D doesn’t count', () => {
    const b = DONE['bus-minor']!
    expect(now('bus-minor', moved(b, 'BUS 401'))).toEqual(['ud-401 missing'])
    expect(now('bus-minor', graded(b, 'BUS 272', 'D'))).toEqual(['ld-people low_grade'])
  })
  it('Business before Fall 2025 asked for 16 units and no sixth choice', () => {
    const four = [...many('BUS 200 251 272 221 233 237'), took('ECON 103', 4), ...many('BUS 311 340 341 401', 4)]
    expect(now('bus-minor', four, '2024-7')).toEqual([])
    expect(now('bus-minor', four, '2025-7')).toEqual(['core missing'])
    expect(now('bus-minor', DONE['bus-minor']!, '2024-7')).toEqual(['upper missing'])
  })
  it('Psychology: three units of directed study at most, and a C in 201W', () => {
    const p = DONE['psyc-minor']!
    expect(now('psyc-minor', [...without(p, 'PSYC 381'), took('PSYC 493')])).toEqual([])
    expect(now('psyc-minor', [...without(p, 'PSYC 381', 'PSYC 370'), ...many('PSYC 493 494')])).toEqual(['upper missing'])
    expect(now('psyc-minor', graded(p, 'PSYC 201W', 'C-'))).toEqual(['ld-methods low_grade'])
  })
  it('asks when the page wants fewer SFU units than SFU’s general rule', () => {
    expect(now('psyc-minor', moved(DONE['psyc-minor']!, 'PSYC 330', 'PSYC 355'))).toEqual(['sfu-ud needs_advisor'])
    expect(now('psyc-minor', moved(DONE['psyc-minor']!, 'PSYC 330', 'PSYC 355', 'PSYC 362'))).toEqual(['sfu-ud missing'])
    expect(now('econ-minor', moved(DONE['econ-minor']!, 'ECON 335', 'ECON 362'))).toEqual(['sfu-ud needs_advisor'])
    expect(now('hsci-minor', moved(DONE['hsci-minor']!, 'HSCI 305', 'HSCI 312'))).toEqual(['sfu-ud needs_advisor'])
    expect(now('soc-minor', moved(DONE['soc-minor']!, 'SA 321', 'SA 322'))).toEqual(['sfu-ud needs_advisor'])
  })
  it('Criminology: a 2.25, and never CRIM 301', () => {
    const c = DONE['crim-minor']!
    expect(now('crim-minor', graded(c, /./, 'C'))).toEqual(['cgpa low_grade', 'udgpa low_grade', 'gpa low_grade', 'ud-gpa low_grade'])
    expect(now('crim-minor', [...without(c, 'CRIM 302'), took('CRIM 301')])).toEqual(['upper missing'])
  })
  it('Economics: ECON 113 counts at a B- now, and asked about first attempts before', () => {
    const e = [...without(DONE['econ-minor']!, 'ECON 103'), took('ECON 113', 3, 'B-')]
    expect(now('econ-minor', e)).toEqual([])
    expect(now('econ-minor', e, '2026-7')).toEqual(['ld-micro needs_advisor'])
    expect(now('econ-minor', e, '2025-7')).toEqual(['ld-micro low_grade'])
    expect(now('econ-minor', graded(e, 'ECON 113', 'C+'))).toEqual(['ld-micro low_grade'])
  })
  it('Biomedical Physiology: a topics course says to ask', () =>
    expect(now('bphy-minor', [...without(DONE['bphy-minor']!, 'BPK 310'), took('BPK 420')])).toEqual(['ud-two needs_advisor']))
  it('Biology: two research courses at most, and one transfer course', () => {
    const b = DONE['bisc-minor']!
    expect(now('bisc-minor', moved(b, 'BISC 300'))).toEqual(['approval needs_advisor'])
    expect(now('bisc-minor', moved(b, 'BISC 300', 'BISC 303'))).toEqual(['approval needs_advisor', 'sfu-ud missing'])
    expect(now('bisc-minor', [...without(b, 'BISC 300', 'BISC 303', 'BISC 306'), ...many('BISC 497W 498 499')])).toContain('upper missing')
    expect(now('bisc-minor', [...without(b, 'BISC 300'), took('MASC 415')])).toEqual(['approval needs_advisor'])
  })
  it('Health Sciences: BISC 101 stood in for HSCI 100 until Fall 2024', () => {
    const h = [...without(DONE['hsci-minor']!, 'HSCI 100'), took('BISC 101', 4)]
    expect(now('hsci-minor', h, '2024-4')).toEqual([])
    expect(now('hsci-minor', h, '2024-7')).toEqual(['ld-bio missing'])
  })
  it('Mathematics: MATH 100 isn’t the fourth course', () => expect(now('math-minor', [...without(DONE['math-minor']!, 'MATH 251'), took('MATH 100')])).toEqual(['ld-more missing']))
  it('Statistics: exactly one of the four, and four units from outside at most', () => {
    const s = DONE['stat-minor']!
    expect(now('stat-minor', [...without(s, 'STAT 410'), took('STAT 305')])).toContain('upper missing')
    expect(now('stat-minor', [...without(s, 'STAT 302', 'STAT 410'), took('ECON 333', 4)])).toContain('ud-stat missing')
    expect(now('stat-minor', [...without(s, 'STAT 410'), took('STAT 310', 4)])).toContain('ud-stat missing')
    expect(now('stat-minor', [...without(s, 'DATA 260'), took('STAT 260')])).toEqual(['ld-r needs_advisor'])
    expect(now('stat-minor', [...without(s, 'DATA 260'), took('STAT 260')], '2025-7')).toEqual([])
  })
  it('Political Science: half can come from SFU’s list, and no other course', () => {
    const p = DONE['pol-minor']!
    expect(now('pol-minor', [...without(p, 'POL 324'), took('IS 314', 4)])).toEqual(['ud-pol missing'])
    expect(now('pol-minor', [...without(p, 'IS 302'), took('IS 400', 4)])).toEqual(['upper missing'])
    expect(now('pol-minor', graded(p, 'POL 100', 'C-'))).toEqual(['ld-all low_grade'])
  })
  it('Philosophy: PHIL 300 doesn’t count', () => expect(now('phil-minor', [...without(DONE['phil-minor']!, 'PHIL 350'), took('PHIL 300')])).toEqual(['upper missing']))
  it('English: directed studies can’t be the 400 division course', () => expect(now('engl-minor', [...without(DONE['engl-minor']!, 'ENGL 400W'), took('ENGL 490', 4)])).toEqual(['ud-400 missing']))
  it('History: a 200 division course since Fall 2024', () => {
    const h = [...without(DONE['hist-minor']!, 'HIST 204'), took('HIST 106')]
    expect(now('hist-minor', h)).toEqual(['ld-200 missing'])
    expect(now('hist-minor', h, '2024-4')).toEqual([])
  })
  it('Sociology: anthropology isn’t sociology, and (SA) courses say to ask', () => {
    const s = DONE['soc-minor']!
    const swap = (code: string) => [...without(s, 'SA 321', 'SA 325'), took('SA 318', 4), took(code, 4)]
    expect(now('soc-minor', swap('SA 364'))).toEqual(['ud-s missing'])
    expect(now('soc-minor', swap('SA 315'))).toEqual(['ud-s needs_advisor'])
  })
  it('asks when the rules differ and nobody knows the date', () => {
    const r = auditAll(programsFor(['hsci-minor'], '2023-7'), { attempts: [...without(DONE['hsci-minor']!, 'HSCI 100'), took('BISC 101', 4)], programs: ['hsci-minor'] })
    expect(r[0]!.areas.flatMap(leaves).find((a) => a.id === 'ld-bio')!.status).toBe('needs_advisor')
  })
})

describe('choosing a minor', () => {
  it('never offers one in the student’s own subject', () => {
    const offered = (...programs: string[]) => programList('minor').map((p) => p.code).filter((m) => minorFits(m, programs))
    expect(offered('sfu-major', 'bus-major', 'bus-finance')).not.toContain('bus-minor')
    expect(offered('sfu-major', 'econ-bsc')).not.toContain('econ-minor')
    expect(offered('sfu-major', 'cmpt-ba')).not.toContain('cmpt-minor')
    for (const major of ['kin-bsc', 'bphy-bsc']) expect(offered(major).filter((m) => /kin|bphy/.test(m))).toEqual([])
    expect(offered('sfu-major', 'psyc-ba', 'crim-minor')).toContain('crim-minor')
    expect(offered('sfu-major')).toHaveLength(17)
    expect(minorFits('bus-major', ['bus-major', 'bus-finance'])).toBe(true)
  })
  it('reads it from a transcript, without taking a similar name for it', () => {
    const minor = (words: string) => guessPrograms(`Bachelor of Arts Major in Criminology Minor in ${words}`).slice(2)
    expect(minor('Psychology')).toEqual(['psyc-minor'])
    expect(minor('Business Administration')).toEqual(['bus-minor'])
    expect(minor('Educational Psychology')).toEqual([])
    expect(minor('Secondary Mathematics Education')).toEqual([])
    expect(guessPrograms('Bachelor of Arts Major in Criminology Extended Minor in English')).toEqual(['sfu-major', 'crim-ba'])
  })
})
