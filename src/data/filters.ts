import type { AuditArea, AuditProgram, Program } from '../engine/audit'
import { leavesOf } from '../engine/audit'
import { levelOf, matches } from '../engine/grades'
import { termName } from '../engine/terms'
import type { Attempt, Course, Filter, Rule, TermId } from '../engine/types'

export type Season = '1' | '4' | '7'
export const SEASONS: [Season, string][] = [['1', 'Spring'], ['4', 'Summer'], ['7', 'Fall']]
export const LABELS = [['W', 'Writing'], ['Q', 'Quantitative'], ['B-Hum', 'Humanities'], ['B-Soc', 'Social sciences'], ['B-Sci', 'Science']] as const
export const LEVELS = ['1', '2', '3', '4'] as const
export const DIVISIONS: [string, string[]][] = [['Lower division', ['1', '2']], ['Upper division', ['3', '4']]]

export type Filters = { seasons: Season[]; labels: string[]; levels: string[]; needed: boolean }

const pick = <T extends string>(text: string | null, allowed: readonly T[]) => allowed.filter((x) => text?.split(',').includes(x))
/** Filters live in the address, so Back works and a search can be shared. Anything unknown is ignored. */
export const readFilters = (p: URLSearchParams): Filters => ({
  seasons: pick(p.get('runs'), SEASONS.map(([s]) => s)), labels: pick(p.get('wqb'), LABELS.map(([l]) => l)), levels: pick(p.get('level'), LEVELS), needed: p.get('need') === '1',
})
export function writeFilters(p: URLSearchParams, f: Filters) {
  for (const [key, value] of [['runs', f.seasons.join()], ['wqb', f.labels.join()], ['level', f.levels.join()], ['need', f.needed ? '1' : '']] as const)
    if (value) p.set(key, value); else p.delete(key)
}
export const NO_FILTERS: Filters = { seasons: [], labels: [], levels: [], needed: false }
/** Both levels of a division read as one choice. */
export const levelChoices = (levels: string[]): [string, string[]][] => DIVISIONS.flatMap(([name, both]): [string, string[]][] =>
  both.every((l) => levels.includes(l)) ? [[name, both]] : both.filter((l) => levels.includes(l)).map((l) => [`${l}00 level`, [l]]))
export const countFilters = (f: Filters) => f.seasons.length + f.labels.length + levelChoices(f.levels).length + Number(f.needed)

const seasonOf = (t: TermId) => t.at(-1) as Season

/**
 * Which seasons a course runs in. For the newest term we have, that's SFU's own list for that term.
 * For the others it's a pattern: listed in at least two of the last three years.
 */
export function timetable(courses: Course[]) {
  const loaded = [...new Set(courses.flatMap((c) => c.terms ?? []))].sort().reverse()
  const newest = loaded[0]
  const recent = (s: Season) => loaded.filter((t) => seasonOf(t) === s).slice(0, newest && seasonOf(newest) === s ? 1 : 3)
  const checks = new Map(SEASONS.map(([s]) => [s, recent(s)]))
  return {
    /** The term whose list SFU has published. Undefined until term data is loaded. */
    newest,
    runsIn(c: Course, s: Season): boolean {
      const terms = checks.get(s)!
      return terms.length > 0 && terms.filter((t) => c.terms?.includes(t)).length >= Math.min(2, terms.length)
    },
  }
}

/**
 * The card's "Terms offered" line. A course with no pattern says when it last ran instead.
 * undefined when we have no term data for it.
 */
export function termsOffered(c: Course, { newest, runsIn }: ReturnType<typeof timetable>): { text: string; note: string } | undefined {
  if (!newest || !c.terms?.length) return undefined
  const seasons = SEASONS.filter(([s]) => runsIn(c, s)).map(([, name]) => name)
  const list = `${SEASONS.find(([s]) => s === seasonOf(newest))![1]} is SFU’s ${termName(newest)} list.`
  return seasons.length
    ? { text: seasons.join(', '), note: `${list} The others ran in at least two of the last three years, so check before you count on one.` }
    : { text: `No regular term. Last ran ${termName([...c.terms].sort().at(-1)!)}`, note: `It isn’t on SFU’s ${termName(newest)} list, and hasn’t run in the same season in two of the last three years.` }
}

/**
 * SFU's meeting types: https://www.sfu.ca/students/enrolment-services/enrolment/before-you-enrol/terminology.html
 * COP, IND, INT and CAP aren't in that list. Their names come from the courses that use them.
 */
const COMPONENTS: Record<string, string> = {
  LEC: 'Lecture', OLC: 'Online', SEM: 'Seminar', TUT: 'Tutorial', LAB: 'Lab', RQL: 'Lab', OPL: 'Open lab', STD: 'Studio', STL: 'Studio lab', WKS: 'Workshop', INS: 'Instruction',
  FLD: 'Field school', PRA: 'Practicum', COP: 'Co-op', INT: 'Internship', IND: 'Independent study', CAP: 'Capstone', SEC: 'No set meeting time',
}
/** Names in a fixed order, each once. A code we don't have a name for is shown as SFU writes it. */
export const componentNames = (codes: string[]) =>
  [...new Set([...Object.keys(COMPONENTS).filter((k) => codes.includes(k)).map((k) => COMPONENTS[k]!), ...codes.filter((k) => !(k in COMPONENTS))])]

const flat = (areas: AuditArea[]): AuditArea[] => areas.flatMap((a) => (a.children.length ? flat(a.children) : [a]))
const labelled = (rule?: Rule): Filter[] => !rule ? [] : 'of' in rule ? rule.of.flatMap(labelled) : rule.type === 'courses_from' && rule.filter.designations ? [rule.filter] : []

/**
 * What would count toward the WQB areas this student hasn't covered with finished, current or planned courses.
 * null when they have no program we can check. A course we aren't sure about leaves its area open.
 */
export function openWqb(sources: Program[], audits: AuditProgram[]): Filter[] | null {
  const mine = sources.filter((p) => p.id.endsWith(':wqb'))
  if (!mine.length) return null
  return mine.flatMap((p) => {
    const status = new Map(flat(audits.find((a) => a.id === p.id)?.areas ?? []).map((a) => [a.id, a.status]))
    return leavesOf(p.areas).filter((a) => !['met', 'in_progress', 'planned'].includes(status.get(a.id) ?? 'missing')).flatMap((a) => labelled(a.rule))
  })
}

export function filterCourses(courses: Course[], f: Filters, runsIn: (c: Course, s: Season) => boolean, open: Filter[] | null, taken: Set<string>): Course[] {
  return courses.filter((c) =>
    (!f.seasons.length || f.seasons.some((s) => runsIn(c, s)))
    && (!f.labels.length || f.labels.some((l) => c.designations?.includes(l)))
    && (!f.levels.length || f.levels.includes(String(Math.floor(levelOf(c.code) / 100))))
    && (!f.needed || (!taken.has(c.code) && (open ?? []).some((o) => matches(c, o)))))
}

/** Courses already finished, under way or planned, which can't fill a gap again. */
export const onRecord = (attempts: Attempt[]) => new Set(attempts.filter((a) => a.grade !== 'F' && a.grade !== 'FD' && a.grade !== 'N').map((a) => a.code))
