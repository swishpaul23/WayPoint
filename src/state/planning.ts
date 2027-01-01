import { standing } from '../account/programs'
import { CATALOG, creditRules, findCourse, programsFor } from '../data/catalog'
import { timetable, type Season } from '../data/filters'
import { CURRENT_TERM } from '../data/calendar'
import type { Profile } from '../data/sample'
import type { AutoSettings, PlanInput } from '../engine/autoplan'
import type { Context } from '../engine/rules'
import { nextTerm, termRange } from '../engine/terms'
import type { Attempt, TermId } from '../engine/types'

// Everything planning needs, and nothing of the screen, so it also runs in a worker.

export type Coop = { course: string | null }

/** The parts of a student's record that decide a plan. */
export type Planned = {
  attempts: Attempt[]
  coop: Record<TermId, Coop>
  overrides: Record<string, string>
  auto: AutoSettings
  programs: string[]
  admittedTo: Record<string, TermId>
  profile: Pick<Profile, 'graduation' | 'transferCredits' | 'admitted'>
}

export const NEXT = nextTerm(CURRENT_TERM)

export const isDraft = (a: Attempt) => a.state === 'draft'
/** Enrolled in the coming term, so SFU has the course and planning leaves it alone. */
export const isEnrolledAhead = (a: Attempt) => a.state === 'enrolled' && a.term !== null && a.term >= NEXT
/** Under way this term. */
export const isCurrent = (a: Attempt) => a.state === 'enrolled' && a.term === CURRENT_TERM
/** Planned for a term that has since started, and never marked. */
export const isUnconfirmed = (a: Attempt) => isDraft(a) && a.term === CURRENT_TERM
/** From a term that's over, with no grade yet. */
export const isAwaitingGrade = (a: Attempt) => a.state === 'enrolled' && a.term !== null && a.term < CURRENT_TERM
/** Anything in the terms ahead. */
export const isAhead = (a: Attempt) => isDraft(a) || isEnrolledAhead(a)

/** Courses under way or planned are SFU ones, and carry today's labels until SFU publishes that term's. */
const known = (a: Attempt): Attempt => a.state === 'completed' ? a
  : { ...a, atSfu: true, designations: a.designations ?? findCourse(a.code)?.designations ?? [] }

export const rulesOf = ({ attempts, programs, admittedTo, profile }: Pick<Planned, 'attempts' | 'programs' | 'admittedTo' | 'profile'>): Context => ({
  // Saved demo data can be from before this existed.
  attempts: attempts.map(known), transferCredits: profile.transferCredits ?? 0, ...standing({ programs, admittedTo }, profile.admitted), ...creditRules(),
})

/** Whether SFU normally offers a course in a term like this one. A course with no pattern might run any time. */
export function seasonal(): (code: string, term: TermId) => boolean {
  const { newest, runsIn } = timetable(CATALOG)
  return (code, term) => {
    const course = findCourse(code)
    if (!newest || !course?.terms?.length) return true
    return runsIn(course, term.at(-1) as Season) || !(['1', '4', '7'] as const).some((s) => runsIn(course, s))
  }
}

export const planInput = (s: Planned): PlanInput => ({
  programs: programsFor(s.programs, s.profile.admitted, s.admittedTo), find: findCourse, overrides: s.overrides, ctx: rulesOf(s),
  pinnedCoop: Object.keys(s.coop), start: NEXT, end: s.profile.graduation || NEXT, summers: s.auto.summers, coops: s.auto.coops, load: s.auto.load, runs: seasonal(),
})

/** The terms ahead, up to graduation. */
export function upcomingTerms(graduation: TermId | ''): TermId[] {
  return termRange(NEXT, graduation !== '' && graduation >= NEXT ? graduation : nextTerm(nextTerm(nextTerm(NEXT))))
}

/** Open choices as courses, so a rule like "60 credits first" can count them. */
export const standInsOf = (slots: AutoSettings['slots']): Attempt[] => slots.map(({ code, area, credits, term }) => ({ code, title: area, credits, term, state: 'draft', atSfu: true }))
