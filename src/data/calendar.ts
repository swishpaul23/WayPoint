import { nextTerm } from '../engine/terms'
import type { TermId } from '../engine/types'

/**
 * First day of classes and first day of final exams, from SFU. Checked January 1, 2027.
 * To Fall 2028: the Academic Dates pages in SFU's calendar. After that: Senate paper S.25-189.
 */
const DATES: Record<TermId, [classes: string, exams: string]> = {
  '2026-7': ['2026-09-09', '2026-12-09'],
  '2027-1': ['2027-01-05', '2027-04-14'], '2027-4': ['2027-05-10', '2027-08-11'], '2027-7': ['2027-09-08', '2027-12-09'],
  '2028-1': ['2028-01-10', '2028-04-13'], '2028-4': ['2028-05-08', '2028-08-08'], '2028-7': ['2028-09-06', '2028-12-07'],
  '2029-1': ['2029-01-08', '2029-04-16'], '2029-4': ['2029-05-07', '2029-08-07'], '2029-7': ['2029-09-05', '2029-12-06'],
  '2030-1': ['2030-01-07', '2030-04-12'], '2030-4': ['2030-05-06', '2030-08-06'],
}

/** SFU's own dates, or the last ones we know for that season moved to this year. Add new terms above before that happens. */
function datesOf(term: TermId): [classes: string, exams: string] {
  const known = DATES[term]
  if (known) return known
  const [year, season] = term.split('-')
  const last = Object.keys(DATES).filter((t) => t.endsWith(`-${season}`)).sort().at(-1)!
  return DATES[last]!.map((d) => `${year}${d.slice(4)}`) as [string, string]
}

/** A term runs from its first day of classes until the next one's. Dates are like 2027-01-05. */
export function termOn(day: string): TermId {
  let term: TermId = '2026-7'
  for (let next = nextTerm(term); datesOf(next)[0] <= day; next = nextTerm(next)) term = next
  return term
}

/** From the first day of exams, the next term is the upcoming one. */
export const examsBegun = (day: string, term: TermId = termOn(day)) => day >= datesOf(term)[1]

/** The date at SFU, wherever the student is. */
export const dayAtSfu = (now: Date = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Vancouver', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)

// The sample student is always partway through Fall 2026, and so are the tests. Real accounts follow the calendar.
const env = import.meta.env
const live = env.MODE !== 'test' && Boolean(env.VITE_SUPABASE_URL && env.VITE_SUPABASE_PUBLISHABLE_KEY)
export const TODAY: string = live ? dayAtSfu() : ((env.MODE !== 'test' && (env.VITE_TODAY as string | undefined)) || '2027-01-01')
export const CURRENT_TERM = termOn(TODAY)
/** Whether the next term counts as the upcoming semester yet. */
export const NEXT_IS_UPCOMING = examsBegun(TODAY, CURRENT_TERM)
