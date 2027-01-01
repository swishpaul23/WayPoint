import { findCourse } from '../data/catalog'
import { autoPlan, type AutoSettings, type Plan } from '../engine/autoplan'
import { checkPlacement } from '../engine/rules'
import type { Attempt, TermId } from '../engine/types'
import { isDraft, planInput, rulesOf, type Planned } from './store'

export type Wanted = Pick<AutoSettings, 'summers' | 'coops' | 'load'> & { graduation: TermId }

/** What the student put in themselves. The last plan's own courses and co-op terms make way for the new ones. */
export function ownPart(s: Planned): Pick<Planned, 'attempts' | 'coop'> {
  return {
    attempts: s.attempts.filter((a) => !(isDraft(a) && s.auto.added.includes(a.code))),
    coop: Object.fromEntries(Object.entries(s.coop).filter(([t]) => !s.auto.coopTerms.includes(t))),
  }
}

export const inputFor = (s: Planned, want: Wanted) =>
  planInput({ ...s, ...ownPart(s), auto: { ...s.auto, summers: want.summers, coops: want.coops, load: want.load }, profile: { ...s.profile, graduation: want.graduation } })

/**
 * Makes a plan and turns it into ordinary drafts, so nothing moves afterwards unless the student moves it.
 * Courses they placed stay where they are, unless their prerequisites can't be done by then.
 */
export function createPlan(s: Planned, want: Wanted): { plan: Plan; attempts: Attempt[]; coop: Planned['coop']; auto: AutoSettings } {
  const mine = ownPart(s)
  let { attempts } = mine
  let plan: Plan
  for (let tries = 0; ; tries++) {
    const now = { ...s, ...mine, attempts }
    plan = autoPlan(inputFor({ ...now, auto: { ...s.auto, added: [], coopTerms: [] } }, want))
    const rules = { ...rulesOf(now), attempts: [...plan.attempts, ...plan.standIns] }
    const early = new Set(attempts.filter((a) => {
      const course = isDraft(a) && a.term && findCourse(a.code)
      return course && checkPlacement(course, a.term!, rules).light === 'red'
    }).map((a) => a.code))
    if (!early.size || tries === 4) break
    attempts = attempts.map((a) => (isDraft(a) && early.has(a.code) ? { ...a, term: null } : a))
  }
  const before = new Set(attempts.filter(isDraft).map((a) => a.code))
  const drafts = plan.attempts.filter(isDraft)
  return {
    plan,
    attempts: [...attempts.filter((a) => !isDraft(a)), ...drafts.map(({ code, title, credits, term }): Attempt => ({ code, title, credits, term, state: 'draft' }))],
    coop: { ...mine.coop, ...Object.fromEntries(plan.autoCoop.map((t) => [t, { course: null }])) },
    auto: {
      on: true, summers: want.summers, coops: want.coops, load: want.load, order: [],
      added: drafts.filter((a) => !before.has(a.code)).map((a) => a.code),
      coopTerms: plan.autoCoop,
      slots: [...Object.entries(plan.slots).flatMap(([term, all]) => all.map((x) => ({ ...x, term }))), ...plan.unplaced.map((x) => ({ ...x, term: null }))],
    },
  }
}
