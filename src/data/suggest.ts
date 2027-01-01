import { leavesOf, type Program } from '../engine/audit'
import { breadth, wants, type PlanSlot } from '../engine/autoplan'
import { levelOf, subjectOf } from '../engine/grades'
import { attemptsOf, checkPlacement, evaluate, type Context } from '../engine/rules'
import type { Course, Rule, TermId } from '../engine/types'
import { CATALOG, findCourse } from './catalog'

const CODES = /\b[A-Z]{2,5} \d{3}[A-Z]?\b/g

/** What an open choice is for. */
function ruleOf(slot: PlanSlot, programs: Program[]): Rule | undefined {
  if (!slot.from) return { type: 'any', of: (slot.area.match(CODES) ?? []).map((course) => ({ type: 'course', course })) }
  const at = slot.from.lastIndexOf('/')
  const program = programs.find((p) => p.id === slot.from.slice(0, at))
  return program && leavesOf(program.areas).find((a) => a.id === slot.from.slice(at + 1))?.rule
}

/** The open choice a course would answer: one in the same term if it can, and the narrowest requirement first. */
export function slotFor(code: string, term: TermId | null, slots: PlanSlot[], programs: Program[]): PlanSlot | undefined {
  const course = findCourse(code)
  if (!course) return undefined
  return slots.flatMap((slot) => {
    const rule = ruleOf(slot, programs)
    return rule && wants(rule, course) ? [{ slot, score: breadth(rule) + (slot.term === term ? 0 : 0.5) }] : []
  }).sort((a, b) => a.score - b.score)[0]?.slot
}

/** The parts of a rule that still need something. */
const openParts = (rule: Rule, ctx: Context): Rule[] => {
  if (rule.type !== 'all') return [rule]
  const open = rule.of.filter((r) => ['missing', 'low_grade'].includes(evaluate(r, ctx).status))
  return open.length ? open.flatMap((r) => openParts(r, ctx)) : rule.of
}

export type Suggestion = { course: Course; /** Other open choices it would count toward as well. */ also: number }

/** Courses most students can't simply sign up for. */
const SPECIAL = /directed|honours|practicum|co-op|internship|selected topics|special topics|field (school|study)|exchange|thesis|research project|capstone/i
const MOST = 3

/**
 * A few courses for each open choice. They count toward it, normally run that term, aren't already taken or planned,
 * and have their prerequisites done by then. The ones that also help elsewhere come first. Rules only, no AI.
 */
export function suggest(slots: PlanSlot[], programs: Program[], rules: Context, runs: (code: string, term: TermId) => boolean): Map<string, Suggestion[]> {
  const ruled = slots.flatMap((slot) => { const rule = ruleOf(slot, programs); return rule ? [{ slot, rule }] : [] })
  const real: Context = { ...rules, attempts: rules.attempts.filter((a) => !slots.some((s) => s.code === a.code && s.area === a.title)) }
  const closed = new Set(real.noDegreeUnits)
  const known = new Set(programs.flatMap((p) => leavesOf(p.areas)).flatMap((a) => a.filter?.subjects ?? []))
  const shown = new Set<string>()
  const out = new Map<string, Suggestion[]>()
  for (const { slot, rule } of ruled) {
    const parts = openParts(rule, real)
    const narrow = parts.some((r) => breadth(r) < 3)
    const all = CATALOG.filter((c) => c.credits >= Math.min(3, slot.credits) && levelOf(c.code) < 500 && !closed.has(c.code) && parts.some((r) => wants(r, c)) && !attemptsOf(c.code, real).some((a) => a.grade !== 'F' && a.grade !== 'FD' && a.grade !== 'N'))
    const usual = all.filter((c) => !SPECIAL.test(c.title))
    const ranked = (usual.length ? usual : all)
      .map((course) => {
        const also = new Set(ruled.filter((x) => x.slot !== slot && x.slot.from !== slot.from && breadth(x.rule) < 5 && wants(x.rule, course)).map((x) => x.slot.from)).size
        return { course, also, score: also * 3 + (!narrow && known.has(subjectOf(course.code)) ? 1 : 0) - (course.unchecked ? 1 : 0) - (course.credits === slot.credits ? 0 : 0.5) }
      }).sort((a, b) => b.score - a.score || (a.course.code < b.course.code ? -1 : 1))
    // Each choice shows different courses while there are enough to go around.
    const fits = ({ course }: Suggestion) => !slot.term || (runs(course.code, slot.term) && checkPlacement(course, slot.term, { ...rules, attempts: rules.attempts.filter((a) => a.code !== slot.code) }).light !== 'red')
    const picks: typeof ranked = []
    const subjects = new Set<string>()
    for (const fresh of [true, false]) for (const spread of narrow ? [false] : [true, false]) for (const x of ranked) {
      if (picks.length === MOST) break
      if (picks.includes(x) || shown.has(x.course.code) === fresh || (spread && subjects.has(subjectOf(x.course.code))) || !fits(x)) continue
      picks.push(x)
      subjects.add(subjectOf(x.course.code))
    }
    picks.forEach((x) => shown.add(x.course.code))
    out.set(slot.code, picks.map(({ course, also }) => ({ course, also })))
  }
  return out
}
