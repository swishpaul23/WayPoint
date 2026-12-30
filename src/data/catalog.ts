import type { Catalog } from '../../server/catalog'
import type { Program } from '../engine/audit'
import { toPrograms } from '../engine/requirements'
import type { Course } from '../engine/types'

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

export const findCourse = (code: string): Course | undefined => byCode.get(code)
export const creditsOf = (code: string) => byCode.get(code)?.credits ?? 3
/** What stops a course earning credit, for the rules engine. */
export const creditRules = () => ({ noCredit: catalog.noCredit, noDegreeUnits: catalog.noDegreeUnits })

export type ProgramInfo = { code: string; name: string; kind: string; parent?: string }
/** One of each program, whichever calendars it has. */
export const programList = (kind?: string): ProgramInfo[] =>
  [...new Map(catalog.programs.filter((p) => !kind || p.kind === kind).map(({ code, name, kind, parent }) => [code, { code, name, kind, ...(parent && { parent }) }])).values()]

/** The rules a student follows: the calendar nearest to when they started, as the server picks it. */
export function programsFor(codes: string[], admitted: string): Program[] {
  return codes.flatMap((code) => {
    const versions = catalog.programs.filter((p) => p.code === code).sort((a, b) => (a.calendar_term < b.calendar_term ? -1 : 1))
    const mine = versions.findLast((v) => v.calendar_term <= admitted) ?? versions[0]
    return mine ? toPrograms(mine) : []
  })
}

const short = (name: string) => name.replace(/ (concentration|major|minor)$/, '')
/** "Business major, Finance · Computing Science minor" */
export function programTitle(codes: string[]): string {
  const mine = programList().filter((p) => codes.includes(p.code) && p.kind !== 'university')
  return mine.filter((p) => !p.parent).sort((a, b) => Number(a.kind === 'minor') - Number(b.kind === 'minor'))
    .map((p) => [p.name, ...mine.filter((c) => c.parent === p.code).map((c) => short(c.name))].join(', ')).join(' · ')
}
export const NOT_LISTED = 'A program we don’t have yet'

/** Programs a transcript's own words point to. The student confirms them. */
export function guessPrograms(text: string): string[] {
  const [main = '', ...minors] = text.split(/\bminor in\b/i)
  const says = (where: string, name: string) => where.toLowerCase().includes(short(name).toLowerCase())
  const major = programList('major').find((p) => /\bmajor\b/i.test(main) && says(main, p.name))
  const inside = major && programList('concentration').find((p) => p.parent === major.code && says(main.split(/concentration in/i)[1] ?? '', p.name))
  return [...(major ? ['sfu-major', major.code] : []), ...(inside ? [inside.code] : []), ...programList('minor').filter((p) => says(minors.join(' '), p.name)).map((p) => p.code)]
}
