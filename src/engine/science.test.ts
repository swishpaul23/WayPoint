import { beforeAll, describe, expect, it } from 'vitest'
import { standing } from '../account/programs'
import { findCourse, guessPrograms, programList, programsFor, setCatalog } from '../data/catalog'
import { DEMO_CATALOG } from '../demo/catalog'
import { auditAll, leavesOf, type AuditArea } from './audit'
import { autoPlan } from './autoplan'
import { credited } from './credit'
import type { Attempt, Grade, Mark, TermId } from './types'

beforeAll(() => setCatalog(DEMO_CATALOG))

const took = (code: string, labels = '', credits = 3, grade: Grade | Mark = 'B'): Attempt =>
  ({ code, title: code, credits, term: '2026-1', state: 'completed', grade, atSfu: true, designations: labels ? labels.split(' ') : [] })
/** "BPK 142 201" is two courses. */
const many = (...lists: string[]) => lists.flatMap((l) => { const [s, ...ns] = l.split(' '); return ns.map((n) => took(`${s} ${n}`, n.endsWith('W') ? 'W' : '')) })
const without = (as: Attempt[], ...codes: string[]) => as.filter((a) => !codes.includes(a.code))
const graded = (as: Attempt[], code: string | RegExp, grade: Grade | Mark) => as.map((a) => ((typeof code === 'string' ? a.code === code : code.test(a.code)) ? { ...a, grade } : a))
const moved = (as: Attempt[], ...codes: string[]) => as.map((a) => (codes.includes(a.code) ? { ...a, atSfu: false } : a))
const units = (as: Attempt[]) => as.reduce((n, a) => n + a.credits, 0)

type Who = { admitted?: TermId; declared?: TermId; inside?: string }
function run(major: string, attempts: Attempt[], { admitted = '2027-1', declared, inside }: Who = {}) {
  const programs = ['sfu-major', major, ...(inside ? [`${major}-${inside}`] : [])]
  const admittedTo = declared ? { [major]: declared, ...(inside && { [`${major}-${inside}`]: declared }) } : {}
  return auditAll(programsFor(programs, admitted, admittedTo), { attempts, noDegreeUnits: DEMO_CATALOG.noDegreeUnits, ...standing({ programs, admittedTo }, admitted) })
}
const open = (r: ReturnType<typeof run>) => r.flatMap((p) => p.areas.flatMap(function leaves(a: AuditArea): string[] {
  return a.children.length ? a.children.flatMap(leaves) : a.status === 'met' ? [] : [`${p.id.replace(/^(bphy|kin|bisc|hsci)-(bsc|ba)/, '')}/${a.id} ${a.status}`]
}))

const breadth = [took('LING 100', 'B-Soc'), took('GSWS 100', 'B-Soc'), took('HIST 101', 'B-Hum'), took('ENGL 111W', 'W B-Hum'), took('EASC 101', 'B-Sci'), took('ARCH 131', 'B-Sci'), took('GEOG 100', 'Q'), took('MATH 100', 'Q')]
const arts = (n: number, from = 200) => Array.from({ length: n }, (_, i) => took(`HIST ${from + i}`))
const science = [...many('BISC 101 102 202', 'MBB 222 231', 'CHEM 121 122 281 282', 'STAT 201', 'MATH 154 155', 'PHYS 101 102')]

const bphy = [...science, ...many('BPK 142 201 205 207 304W 305 306 307 407 408W', 'CHEM 126', 'MBB 321'), took('BPK 326', '', 5), ...many('BISC 300', 'BPK 310 336 401 412 444'), ...breadth, ...arts(2), ...arts(1, 300)]
const kinBase = [...without(science, 'BISC 102', 'BISC 202', 'MBB 222', 'CHEM 282'), ...many('BPK 142 143 201 205 207 110 241 304W 305 306 310 340'), took('BPK 326', '', 5), took('BPK 407', '', 4), ...breadth]
const kin = [...kinBase, ...many('BPK 303 336 343 375 401 412 444'), ...arts(4), ...arts(3, 300)]
const active = [...kinBase, ...many('BPK 303 343 375 405 417 307 312'), ...arts(5), ...arts(3, 300)]
const biscLower = [...without(science, 'MATH 155', 'PHYS 102'), ...many('BISC 204 205')]
const cmp = [...biscLower, ...many('BISC 300 333 306 302W 303 357 305 403 405 423 316 317'), ...breadth, ...arts(7), ...arts(3, 300)]
const eec = [...biscLower, ...many('BISC 300 333 303 360W 316 308 407 410 414 420 305', 'STAT 302'), ...breadth, ...arts(7), ...arts(3, 300)]
const free = [...biscLower, ...many('BISC 300 333 306 302W 305 309 316 317 337 403 405 407'), ...breadth, ...arts(7), ...arts(3, 300)]
const ba = [...many('HSCI 100 130 204 207 220 230 210 211 212 214 216', 'SA 150', 'CMNS 110 130 202', 'PSYC 100 102', 'STAT 201', 'HSCI 305 312 319W 340 449 410 412 431 432 402 403'), ...breadth, ...arts(3), ...arts(4, 300)]
const lifeBase = [...without(science, 'PHYS 101', 'PHYS 102'), ...many('MBB 229 331', 'HSCI 130 230 211 305 319W 321 324', 'STAT 302'), took('HSCI 336', '', 4), ...breadth, ...arts(4), ...arts(3, 300)]
const virology = [...lifeBase, ...many('HSCI 338 477 482'), took('HSCI 441', '', 4)]
const publicHealth = [...many('BISC 101 102', 'CMPT 120', 'HSCI 130 206 207 230 211 212', 'MATH 151', 'STAT 201 302', 'HSCI 305 319W 341 410 312 340 402 403 412 431 432 483'), ...breadth, ...arts(7), ...arts(4, 300)]

const ALL: [string, string | undefined, Attempt[], string[]][] = [
  ['bphy-bsc', undefined, bphy, []], ['kin-bsc', undefined, kin, []], ['kin-bsc', 'active', active, []],
  // SFU doesn't say which courses are lab courses, so a stream always has that left to ask.
  ['bisc-bsc', 'cmp', cmp, ['-cmp/labs needs_advisor']], ['bisc-bsc', 'eec', eec, ['-eec/labs needs_advisor']], ['bisc-bsc', 'open', free, ['-open/labs needs_advisor']],
  ['hsci-ba', undefined, ba, []], ['hsci-bsc', 'virology', virology, []], ['hsci-bsc', 'public', publicHealth, []],
]

describe.each(ALL)('%s %s', (major, inside, done, left) => {
  const who = { inside }
  it('is done for a finished student', () => {
    expect(units(done)).toBeGreaterThanOrEqual(120)
    expect(open(run(major, done, who))).toEqual(left)
  })
  it('gives a new student nothing for free', () => {
    const r = open(run(major, [], who))
    for (const p of programsFor(['sfu-major', major, ...(inside ? [`${major}-${inside}`] : [])], '2027-1')) for (const a of leavesOf(p.areas)) {
      if (a.id === 'stream' && p.id === 'bisc-bsc' || a.id === 'stream' && p.id === 'hsci-bsc') continue // They chose one.
      if (inside === 'active' && ['general', 'general-400'].includes(a.id)) continue // Not for them.
      expect(r.some((o) => o.includes(`/${a.id} `)), a.id).toBe(true)
    }
  })
  it('notices any one required course going missing, or being failed', () => {
    const sources = programsFor([major, ...(inside ? [`${major}-${inside}`] : [])], '2027-1').map((p) => p.areas)
    const named = new Set(JSON.stringify(sources).match(/"course":"[^"]+"/g)!.map((c) => c.slice(10, -1)))
    // A spare on the same list can rightly take its place, so only courses with no spare are checked.
    const spare: Record<string, string[]> = { 'kin-bsc undefined': ['BPK 110', 'BPK 241'], 'bisc-bsc cmp': ['BISC 306', 'BISC 303', 'BISC 302W', 'BISC 357', 'BISC 316', 'BISC 317'], 'bisc-bsc eec': ['BISC 303', 'BISC 316'], 'bisc-bsc open': ['BISC 306', 'BISC 316', 'BISC 317', 'BISC 337'] }
    for (const a of done.filter((x) => named.has(x.code) && !(spare[`${major} ${inside}`] ?? []).includes(x.code))) {
      const instead = { ...took('ENGL 199', '', a.credits), code: Number(a.code.match(/\d/)![0]) > 2 ? 'ENGL 399' : 'ENGL 199' }
      expect(open(run(major, [...without(done, a.code), instead], who)).length, `without ${a.code}`).toBeGreaterThan(left.length)
      expect(open(run(major, [...graded(done, a.code, 'F'), instead], who)).length, `failed ${a.code}`).toBeGreaterThan(left.length)
    }
  })
  it('never says done when it can’t tell where the courses were taken, or most were moved', () => {
    const at = (atSfu: boolean | undefined) => done.map((a, i) => { const { atSfu: _, ...rest } = a; return i < done.length * 0.7 ? { ...rest, ...(atSfu !== undefined && { atSfu }) } : a })
    expect(open(run(major, at(false), who)).length).toBeGreaterThan(left.length)
    expect(open(run(major, at(undefined), who)).length).toBeGreaterThan(left.length)
  })
  it('auto plans the whole degree', () => {
    const programs = ['sfu-major', major, ...(inside ? [`${major}-${inside}`] : [])], admittedTo = Object.fromEntries(programs.slice(1).map((p) => [p, '2027-1']))
    const plan = autoPlan({ programs: programsFor(programs, '2027-1', admittedTo), find: findCourse, overrides: {}, pinnedCoop: [], start: '2027-1', end: '2033-1', summers: false, coops: 0,
      ctx: { attempts: [], noDegreeUnits: DEMO_CATALOG.noDegreeUnits, ...standing({ programs, admittedTo }, '2027-1') } })
    expect([plan.ok, plan.gaps]).toEqual([true, []])
  })
  it('says nothing is done for a student from before the first calendar', () => {
    const r = run(major, done, { inside, admitted: '2021-7', declared: '2022-7' }).filter((p) => p.id.startsWith(major) && !p.id.endsWith(':wqb'))
    const all = r.flatMap((p) => p.areas.flatMap(function leaves(a: AuditArea): string[] { return a.children.length ? a.children.flatMap(leaves) : [a.status] }))
    expect(all).not.toContain('met')
  })
})

describe('Biomedical Physiology', () => {
  const at = (as: Attempt[], who?: Who) => open(run('bphy-bsc', as, who))
  it('needs a C- in everything it names', () => {
    for (const code of ['BISC 102', 'PHYS 102', 'BPK 305', 'BPK 408W']) expect(at(graded(bphy, code, 'D')).length, code).toBeGreaterThan(0)
    expect(at(graded(bphy, 'BPK 305', 'C-'))).toEqual([])
  })
  it('wants three units from List A, eight from List B and 16 in all', () => {
    expect(at([...without(bphy, 'BISC 300'), ...many('BPK 446')])).toEqual(['/list-a missing'])
    expect(at([...without(bphy, 'BPK 336'), ...many('HIST 350')])).toEqual(['/lists missing'])
    expect(at([...without(bphy, 'BPK 310', 'BPK 336', 'BPK 401'), ...many('BISC 403 405 421')])).toEqual(['/list-b missing'])
    expect(at([...without(bphy, 'BPK 401', 'BPK 412', 'BPK 444'), ...many('BPK 340', 'BISC 403 405')])).toEqual(['/list-b4 missing'])
  })
  it('asks about selected topics and directed study', () => {
    expect(at([...without(bphy, 'BPK 336'), ...many('BPK 421')])).toEqual(['/lists needs_advisor'])
    expect(at([...without(bphy, 'BPK 336', 'BPK 310'), ...many('BPK 496', 'HIST 350')])).toContain('/lists missing')
  })
  it('counted courses, not units, before Fall 2026', () => {
    const old = { admitted: '2024-7', declared: '2026-4' }
    expect(at(bphy, old)).toEqual([]) // One from List A and five from List B.
    const twoA = [...without(bphy, 'BPK 336', 'BPK 310'), ...many('BISC 403 405')]
    expect(at(twoA, old)).toEqual(['/list-b missing', '/lists missing'])
    expect(at(twoA)).toEqual([])
    expect(at(twoA, { admitted: '2024-7' })).toEqual(['/list-b needs_advisor', '/lists needs_advisor'])
  })
  it('asks from 2.00 to 2.49 in science, and says no below', () => {
    expect(at(graded(bphy, /^(BPK|BISC|CHEM|MBB|MATH|PHYS|STAT)/, 'C+'))).toEqual(['/sci-gpa needs_advisor'])
    expect(at(graded(bphy, /^(BPK|BISC|CHEM|MBB|MATH|PHYS|STAT)/, 'C-'))).toContain('/sci-gpa low_grade')
    expect(at(graded(bphy, /^(BPK|BISC|CHEM|MBB|MATH|PHYS|STAT)/, 'B-'))).toEqual([])
  })
  it('wants a lower division writing course', () => {
    expect(at([...without(bphy, 'ENGL 111W'), took('ENGL 111', 'B-Hum')])).toEqual(['/ld-w missing'])
  })
})

describe('Kinesiology', () => {
  const at = (as: Attempt[], who?: Who) => open(run('kin-bsc', as, who))
  it('counts BPK 407 once, as the lab course or as one of the 21 units', () => {
    expect(at([...without(kin, 'BPK 401'), took('HIST 350')])).toEqual(['/general missing'])
    expect(at([...without(kin, 'BPK 401'), took('BPK 409', '', 4)])).toEqual([]) // Two lab courses, so one is spare.
  })
  it('lets MBB 321 fill three of the 21 units, and no more', () => {
    expect(at([...without(kin, 'BPK 401'), ...many('MBB 321')])).toEqual([])
    expect(at([...without(kin, 'BPK 401', 'BPK 336'), ...many('MBB 321 322')])).toEqual(['/general missing'])
  })
  it('never counts the courses SFU rules out', () => {
    for (const n of ['325', '342', '457', '491']) expect(at([...without(kin, 'BPK 401'), took(`BPK ${n}`)]), n).toContain('/general missing')
  })
  it('wants a 400 division course besides the lab course', () => {
    expect(at([...without(kin, 'BPK 401', 'BPK 412', 'BPK 444'), ...many('BPK 307 311 312')])).toEqual(['/general-400 missing'])
  })
  it('asks for accreditation courses only before Spring 2027', () => {
    const old = { admitted: '2024-7', declared: '2026-7' }
    const none = [...without(kin, 'ENGL 111W'), took('ENGL 199W', 'W B-Hum')]
    expect(at(none)).toEqual([])
    expect(at(none, old)).toEqual(['/ccupeka missing'])
    expect(at([...none, ...many('PSYC 100 102')], old)).toEqual([])
  })
  it('took BPK 301 as the lab course before Fall 2026', () => {
    const lab = [...without(kin, 'BPK 407'), took('BPK 301', '', 3), ...many('PSYC 100 102')]
    expect(at(lab, { admitted: '2023-7', declared: '2026-4' })).toEqual([])
    expect(at(lab, { admitted: '2023-7', declared: '2026-7' })).toContain('/ud-lab missing')
  })
  it('Active Health: every course fills one spot', () => {
    const who = { inside: 'active' }
    expect(at([...without(active, 'BPK 312'), took('HIST 350')], who)).toEqual(['-active/more missing'])
    expect(at([...without(active, 'BPK 405', 'BPK 417'), ...many('BPK 401 402')], who)).toEqual(['-active/one missing'])
    expect(at([...without(active, 'BPK 307', 'BPK 312', 'BPK 417'), ...many('BPK 336 351'), ...arts(3, 350)], who)).toContain('-active/choice missing')
    expect(at([...without(active, 'BPK 307', 'BPK 312'), ...many('BPK 421 336')], who)).toEqual(['-active/choice needs_advisor'])
  })
  it('Active Health: BPK 375 became required in Fall 2025', () => {
    const no375 = [...without(active, 'BPK 375'), ...many('BPK 415 444', 'PSYC 100 102')]
    expect(at(no375, { inside: 'active' })).toContain('-active/all missing')
    expect(at(no375, { inside: 'active', admitted: '2023-7', declared: '2025-4' })).toEqual([])
  })
})

describe('Biological Sciences', () => {
  const at = (as: Attempt[], inside?: string, who: Who = {}) => open(run('bisc-bsc', as, { inside, ...who })).filter((x) => !x.includes('/labs '))
  it('is never done without a stream', () => { expect(at(cmp)).toEqual(['/stream missing']) })
  it('counts BISC 303 once, in the core or in the stream', () => {
    // 303 is the only third core course, so the stream loses it.
    const only303 = [...without(cmp, 'BISC 306', 'BISC 316', 'BISC 317'), ...many('BISC 313 366 309')]
    expect(at(only303, 'cmp')).toEqual([])
    expect(at([...without(only303, 'BISC 313', 'BISC 366'), ...many('BISC 308 371')], 'cmp')).toEqual(['-cmp/stream missing'])
    expect(at([...without(only303, 'BISC 302W'), ...many('BISC 360W')], 'cmp')).toEqual(['-cmp/tech missing'])
  })
  it('takes at most two research courses', () => {
    const base = without(cmp, 'BISC 305', 'BISC 403', 'BISC 423')
    expect(at([...base, ...many('BISC 497W 498 424')], 'cmp')).toEqual([])
    expect(at([...base, ...many('BISC 497W 498 499')], 'cmp')).toContain('-cmp/stream missing')
  })
  it('asks about electives from other departments', () => {
    expect(at([...without(cmp, 'BISC 316', 'BISC 317'), ...many('MBB 321 322')], 'cmp')).toEqual(['-cmp/total needs_advisor'])
    expect(at([...without(cmp, 'BISC 316', 'BISC 317'), ...many('HIST 350 351')], 'cmp')).toContain('-cmp/total missing')
  })
  it('allows two upper division transfer courses, not three', () => {
    expect(at(moved(cmp, 'BISC 316', 'BISC 317'), 'cmp')).toEqual([])
    expect(at(moved(cmp, 'BISC 316', 'BISC 317', 'BISC 305'), 'cmp')).toEqual(['/transfer missing'])
  })
  it('EEC: wants another organismal course, and three 400 level electives besides an applied one', () => {
    expect(at([...without(eec, 'BISC 316'), ...many('BISC 318')], 'eec')).toEqual(['-eec/tech missing'])
    expect(at([...without(eec, 'BISC 308'), ...many('BISC 413')], 'eec')).toEqual([])
    expect(at([...without(eec, 'BISC 308', 'BISC 407', 'BISC 410'), ...many('BISC 413 309 366')], 'eec')).toEqual([])
    expect(at([...without(eec, 'BISC 308', 'BISC 407', 'BISC 410'), ...many('BISC 413 366', 'HIST 350')], 'eec')).toContain('-eec/stream-400 missing')
    expect(at([...without(eec, 'BISC 407', 'BISC 305'), ...many('GEOG 315 316')], 'eec')).toContain('-eec/stream needs_advisor')
  })
  it('Open: 12 different courses, three at the 400 level', () => {
    expect(at([...without(free, 'BISC 337'), took('HIST 350')], 'open')).toEqual(['-open/total missing'])
    expect(at([...without(free, 'BISC 403'), took('BISC 313')], 'open')).toEqual(['-open/stream-400 missing'])
  })
  it('asks about CHEM 180 before Fall 2026', () => {
    const chem = [...without(cmp, 'CHEM 122'), took('CHEM 180')]
    expect(at(chem, 'cmp')).toEqual([])
    expect(at(chem, 'cmp', { admitted: '2024-7', declared: '2026-4' })).toEqual(['/ld-chem2 needs_advisor'])
  })
  it('does not count co-op terms', () => { expect(at([...without(cmp, 'BISC 316', 'BISC 317'), ...many('BISC 341 342')], 'cmp')).toContain('-cmp/total missing') })
})

describe('Health Sciences (BA)', () => {
  const at = (as: Attempt[], who?: Who) => open(run('hsci-ba', as, who))
  it('wants 11 different lower division health courses', () => {
    expect(at([...without(ba, 'HSCI 216'), took('HIST 220')])).toEqual(['/ld-hsci missing'])
    expect(at([...without(ba, 'HSCI 216'), took('HSCI 120')])).toEqual([])
  })
  it('counts CMNS 130 in the set or in the pair, not both', () => {
    // PSYC 100 is the only other one on the list.
    const one = [...without(ba, 'PSYC 102', 'GSWS 100', 'GEOG 100'), took('LING 102', 'B-Soc'), took('GEOG 102', 'Q'), took('HIST 220')]
    expect(at(one)).toEqual(['/ld-arts missing'])
    expect(at([...without(one, 'CMNS 110', 'CMNS 202'), ...many('POL 100 200W 210')])).toEqual([])
  })
  it('wants 18 more health units on top of the senior course', () => {
    expect(at([...without(ba, 'HSCI 403'), took('HIST 350')])).toEqual(['/ud-more missing'])
    expect(at([...without(ba, 'HSCI 449'), took('HSCI 495', '', 4)])).toEqual([])
  })
  it('needs a C- in required courses', () => { expect(at(graded(ba, 'HSCI 305', 'D'))).toContain('/ud-core low_grade') })
  it('asks when an older student doesn’t know the date', () => {
    const old = [...without(ba, 'CMNS 110', 'CMNS 202', 'HSCI 449', 'HSCI 220'), ...many('STAT 302', 'HSCI 120', 'HIST 220 221')]
    expect(at(old, { admitted: '2023-7', declared: '2024-4' })).toEqual([])
    const unsure = at(old, { admitted: '2023-7' })
    expect(unsure).toContain('/ld-set needs_advisor')
    expect(unsure.every((x) => x.endsWith('needs_advisor'))).toBe(true)
  })
})

describe('Health Sciences (BSc)', () => {
  const at = (as: Attempt[], inside?: string, who: Who = {}) => open(run('hsci-bsc', as, { inside, ...who }))
  it('is never done without a stream', () => { expect(at(virology)).toEqual(['/stream missing']) })
  it('asks when Life Sciences has no concentration', () => {
    expect(at(virology, 'life')).toEqual(['-life/conc needs_advisor', '-life/conc-two needs_advisor'])
  })
  it('keeps each concentration’s own lab', () => {
    expect(at([...without(virology, 'HSCI 441'), took('HSCI 442', '', 4)], 'virology')).toEqual(['-virology/conc missing'])
  })
  it('wanted PHYS 101 instead of MBB 229 before Summer 2026', () => {
    const old = [...without(virology, 'MBB 229'), took('PHYS 101')]
    expect(at(old, 'life', { admitted: '2024-7', declared: '2026-1' })).toEqual([])
    expect(at(old, 'virology', { admitted: '2024-7', declared: '2026-4' })).toEqual(['-virology/ld-all missing'])
  })
  it('never says a new concentration is done for a student from before it existed', () => {
    const r = at(virology, 'virology', { admitted: '2024-7', declared: '2025-7' }).filter((x) => x.startsWith('-virology'))
    expect(r.length).toBe(leavesOf(programsFor(['hsci-bsc-virology'], '2025-7')[0]!.areas).length)
  })
  it('Public Health: 24 units besides the four required courses', () => {
    expect(at([...without(publicHealth, 'HSCI 483'), took('HIST 350')], 'public')).toEqual(['-public/ud-more missing'])
  })
})

describe('credit SFU gives only one of', () => {
  const noCredit = { 'BPK 105': [{ blocked_by: { courses: ['BPK 205'], any_order: true as const } }] }
  const first = { ...took('BPK 105'), term: '2024-7' }, later = { ...took('BPK 205'), term: '2025-7' }
  const codes = (attempts: Attempt[]) => credited({ attempts, noCredit }).attempts.map((a) => a.code)
  it('drops BPK 105 once BPK 205 is done, though it came later', () => { expect(codes([first, later])).toEqual(['BPK 205']) })
  it('keeps it while BPK 205 is only planned, or was failed', () => {
    const { grade: _, ...plan } = later
    expect(codes([first, { ...plan, state: 'draft' }])).toEqual(['BPK 105', 'BPK 205'])
    expect(codes([first, { ...later, grade: 'F' }])).toContain('BPK 105')
  })
})

describe('choosing a science program', () => {
  it('knows which majors need a stream', () => {
    expect(programList('major').filter((p) => p.needsInside).map((p) => p.code).sort()).toEqual(['bisc-bsc', 'bus-major', 'hsci-bsc'])
  })
  it('reads them from a transcript', () => {
    expect(guessPrograms('Bachelor of Science Major in Kinesiology')).toEqual(['sfu-major', 'kin-bsc'])
    expect(guessPrograms('Bachelor of Arts Major in Health Sciences')).toEqual(['sfu-major', 'hsci-ba'])
    expect(guessPrograms('Bachelor of Science Honours in Biological Sciences Major')).toEqual([])
  })
})
