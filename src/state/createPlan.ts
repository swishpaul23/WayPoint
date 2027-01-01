import { findCourse } from '../data/catalog'
import { GRADUATION_TERMS } from '../data/sample'
import { autoPlan, graduationChoices, LOADS, type AutoSettings, type Choice, type Plan } from '../engine/autoplan'
import { checkPlacement } from '../engine/rules'
import type { Attempt, TermId } from '../engine/types'
import { isAhead, isDraft, planInput, rulesOf, type Planned } from './planning'

export type Wanted = Pick<AutoSettings, 'summers' | 'coops' | 'load'> & { graduation: TermId | '' }

/** What the student put in themselves. The last plan's own courses and co-op terms make way for the new ones. */
export function ownPart(s: Planned): Pick<Planned, 'attempts' | 'coop'> {
  return {
    attempts: s.attempts.filter((a) => !(isDraft(a) && s.auto.added.includes(a.code))),
    coop: Object.fromEntries(Object.entries(s.coop).filter(([t]) => !s.auto.coopTerms.includes(t))),
  }
}

const inputFor = (s: Planned, want: Wanted) =>
  planInput({ ...s, auto: { ...s.auto, added: [], coopTerms: [], summers: want.summers, coops: want.coops, load: want.load }, profile: { ...s.profile, graduation: want.graduation } })

/** Lets go of every course in a term that's over the limit, so the plan can spread them out. */
function underLimit(attempts: Attempt[], load: number): Attempt[] {
  const credits = new Map<TermId, number>()
  for (const a of attempts) if (isAhead(a) && a.term) credits.set(a.term, (credits.get(a.term) ?? 0) + a.credits)
  return attempts.map((a) => (isDraft(a) && a.term && credits.get(a.term)! > load ? { ...a, term: null } : a))
}

export type Created = {
  plan: Plan
  attempts: Attempt[]
  coop: Planned['coop']
  auto: AutoSettings
  /** Courses the student had placed that had to go in another term. */
  shifted: string[]
  /** The student's own courses, with the ones that had to move let go. */
  own: Attempt[]
}

/**
 * Makes a plan and turns it into ordinary drafts, so nothing moves afterwards unless the student moves it.
 * Courses they placed stay where they are, unless the term is over the limit or their prerequisites can't be done by then.
 */
export function createPlan(s: Planned, want: Wanted): Created {
  const mine = ownPart(s)
  let attempts = underLimit(mine.attempts, want.load)
  let plan: Plan
  for (let tries = 0; ; tries++) {
    const now = { ...s, ...mine, attempts }
    plan = autoPlan(inputFor(now, want))
    const rules = { ...rulesOf(now), attempts: [...plan.attempts, ...plan.standIns] }
    const early = new Set(attempts.filter((a) => {
      const course = isDraft(a) && a.term && findCourse(a.code)
      return course && checkPlacement(course, a.term!, rules).light === 'red'
    }).map((a) => a.code))
    if (!early.size || tries === 4) break
    attempts = attempts.map((a) => (isDraft(a) && early.has(a.code) ? { ...a, term: null } : a))
  }
  const before = new Map(mine.attempts.filter(isDraft).map((a) => [a.code, a.term]))
  const drafts = plan.attempts.filter(isDraft)
  return {
    plan, own: attempts,
    attempts: [...attempts.filter((a) => !isDraft(a)), ...drafts.map(({ code, title, credits, term }): Attempt => ({ code, title, credits, term, state: 'draft' }))],
    coop: { ...mine.coop, ...Object.fromEntries(plan.autoCoop.map((t) => [t, { course: null }])) },
    shifted: drafts.filter((a) => before.get(a.code) && before.get(a.code) !== a.term).map((a) => a.code),
    auto: {
      on: true, summers: want.summers, coops: want.coops, load: want.load, order: [],
      added: drafts.filter((a) => !before.has(a.code)).map((a) => a.code),
      coopTerms: plan.autoCoop,
      slots: [...Object.entries(plan.slots).flatMap(([term, all]) => all.map((x) => ({ ...x, term }))), ...plan.unplaced.map((x) => ({ ...x, term: null }))],
    },
  }
}

export type Checked = {
  choices: Choice[]
  /** The date the plan is for. Not the one asked for when that can't work within the limit. */
  graduation: TermId
  moved: boolean
  /** The course load that would keep the date asked for, if one does. */
  keepWith?: number
  next: Created
}

/** Everything the panel shows for a set of choices, and the plan "Create plan" will use. */
export function checkPlan(s: Planned, want: Wanted): Checked {
  const asked = want.graduation && want.graduation >= GRADUATION_TERMS[0]! ? want.graduation : ''
  const first = createPlan(s, { ...want, graduation: asked || GRADUATION_TERMS.at(-1)! })
  const choices = graduationChoices(inputFor({ ...s, ...ownPart(s), attempts: first.own }, { ...want, graduation: '' }), GRADUATION_TERMS)
  if (asked && first.plan.ok) return { choices: choices.map((c) => (c.term === asked ? { ...c, fit: 'ok' } : c)), graduation: asked, moved: false, next: first }
  for (const { term } of choices.filter((c) => c.fit === 'ok')) {
    const next = createPlan(s, { ...want, graduation: term })
    if (!next.plan.ok) continue
    const keepWith = asked ? LOADS.find((load) => load > want.load && createPlan(s, { ...want, graduation: asked, load }).plan.ok) : undefined
    return { choices, graduation: term, moved: !!asked, ...(keepWith && { keepWith }), next }
  }
  return { choices, graduation: asked || GRADUATION_TERMS.at(-1)!, moved: false, next: first }
}
