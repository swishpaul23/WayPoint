import type { Catalog } from '../../server/catalog'
import { declaredIn } from '../account/programs'
import type { Program } from '../engine/audit'
import { toPrograms } from '../engine/requirements'
import { termName } from '../engine/terms'
import type { Course, TermId } from '../engine/types'
import { CURRENT_TERM } from './calendar'

/**
 * SFU's courses and rules, the same for every student. Set once, before any screen that needs it is shown:
 * from /api/catalog, or from src/demo when the app runs without accounts.
 */
let catalog: Catalog = { programs: [], courses: [], noCredit: {}, noDegreeUnits: [] }
let byCode = new Map<string, Course>()
export let CATALOG: Course[] = []

export function setCatalog(next: Catalog) {
  catalog = next
  CATALOG = next.courses
  byCode = new Map(CATALOG.map((c) => [c.code, c]))
}

export const currentCatalog = () => catalog
export const findCourse = (code: string): Course | undefined => byCode.get(code)
export const creditsOf = (code: string) => byCode.get(code)?.credits ?? 3
/** What stops a course earning credit, for the rules engine. */
export const creditRules = () => ({ noCredit: catalog.noCredit, noDegreeUnits: catalog.noDegreeUnits })

export type ProgramInfo = { code: string; name: string; kind: string; parent?: string; /** SFU changed it, so when a student declared it matters. */ dated?: true
  /** It can't be finished without choosing a concentration or stream. */ needsInside?: true }
/** One of each program, whichever calendars it has. */
export const programList = (kind?: string): ProgramInfo[] =>
  [...new Map(catalog.programs.filter((p) => !kind || p.kind === kind).map(({ code, name, kind, parent }) => [code, { code, name, kind, ...(parent && { parent }) }])).values()]
    .map((p) => ({ ...p, ...(catalog.programs.filter((v) => v.code === p.code).length > 1 && { dated: true as const }),
      ...(catalog.programs.some((v) => v.code === p.code && v.requirements.some((r) => r.rule?.type === 'program')) && { needsInside: true as const }) }))

/**
 * The rules a student follows: the calendar from when they declared that program, as the server picks it.
 * If they haven't said when, it's the earliest it could be, with every later calendar kept beside it, so the audit
 * can ask instead of answering where those rules differ. A student from before every calendar we have is told to ask.
 */
export function programsFor(codes: string[], admitted: TermId, admittedTo: Record<string, TermId> = {}): Program[] {
  return codes.flatMap((code) => {
    const { exact, earliest } = declaredIn(code, admittedTo, admitted)
    const versions = catalog.programs.filter((p) => p.code === code).sort((a, b) => (a.calendar_term < b.calendar_term ? -1 : 1))
    const mine = versions.findLast((v) => v.calendar_term <= earliest) ?? versions[0]
    if (!mine) return []
    const tooOld = versions.length > 1 && earliest < mine.calendar_term
      ? `We don’t have SFU’s rules from before ${termName(mine.calendar_term)}, and they may be different. Ask an advisor, or set when you declared in Profile` : undefined
    const maybe = exact ? [] : versions.filter((v) => v.calendar_term > mine.calendar_term && v.calendar_term <= CURRENT_TERM)
      .flatMap((v) => toPrograms(v).filter((p) => p.id === code))
    // Writing, quantitative and breadth rules are SFU's own, and didn't change with the program.
    return toPrograms(mine).map((p) => (p.id !== code ? p : { ...p, ...(tooOld && { tooOld }), ...(maybe.length && { maybe }) }))
  })
}

const short = (name: string) => name.replace(/ (concentration|stream|major|minor)$/, '')
/** "Business major, Finance · Computing Science minor" */
export function programTitle(codes: string[]): string {
  const mine = programList().filter((p) => codes.includes(p.code) && p.kind !== 'university')
  return mine.filter((p) => !p.parent).sort((a, b) => Number(a.kind === 'minor') - Number(b.kind === 'minor'))
    .map((p) => [p.name, ...mine.filter((c) => c.parent === p.code).map((c) => short(c.name))].join(', ')).join(' · ')
}
export const NOT_LISTED = 'A program we don’t have yet'

/** Programs a transcript's own words point to. The student confirms them. */
export function guessPrograms(text: string): string[] {
  // An extended minor has its own rules, which we don't have.
  const [main = '', ...minors] = text.split(/(?<!\bextended )\bminor in\b/i)
  /** "Psychology" is a minor, and so is "Educational Psychology". */
  const startsWith = (where: string, subject: string) => new RegExp(`^\\W*${subject}\\b`, 'i').test(where)
  /** "Computing Science (BSc)" needs both the subject and the degree. Joint and honours programs have their own rules. */
  const says = (where: string, name: string) => {
    const [, subject = short(name), degree] = short(name).match(/^(.*) \((BSc|BA)\)$/) ?? []
    const text = where.toLowerCase()
    return text.includes(subject.toLowerCase()) && (!degree || (text.includes(degree === 'BSc' ? 'bachelor of science' : 'bachelor of arts') && !/\b(joint|honours|second degree|dual degree)\b/.test(text)))
  }
  const major = programList('major').find((p) => /\bmajor\b/i.test(main) && says(main, p.name))
  const inside = major && programList('concentration').find((p) => p.parent === major.code && says(main.split(/concentration in/i)[1] ?? '', p.name))
  return [...(major ? ['sfu-major', major.code] : []), ...(inside ? [inside.code] : []), ...programList('minor').filter((p) => minors.some((m) => startsWith(m, short(p.name)))).map((p) => p.code)]
}
