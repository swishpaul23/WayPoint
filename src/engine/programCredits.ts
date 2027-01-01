import { leavesOf, type Area, type AuditArea, type AuditProgram, type Program } from './audit'
import { credited } from './credit'
import { earnedCredits, levelOf, matches, subjectOf } from './grades'
import { evaluate, type Context } from './rules'
import type { Attempt, Rule } from './types'

export type ProgramCredits = { id: string; name: string; need: number; done: number }
/**
 * Everything outside the student's majors and minors: electives, breadth, and required courses in other subjects.
 * `needed` is what the degree still takes after finished and current courses. The whole degree is often more than
 * SFU's 120 minimum, because a major and a minor together can need more.
 * A finished course that has to be taken again only counts once, so it's left out of `done`.
 */
export function otherCredits(programs: ProgramCredits[], record: Context, needed: Attempt[]): Count & { total: number; counted: number; retake: number } {
  const ctx = credited(record)
  const ahead = [...ctx.attempts.filter((a) => a.state === 'enrolled'), ...needed]
  const again = new Set(ahead.map((a) => a.code))
  const finished = earnedCredits(ctx.attempts)
  const kept = earnedCredits(ctx.attempts.filter((a) => !again.has(a.code)))
  const counted = kept + (ctx.transferCredits ?? 0)
  const total = counted + [...new Map(ahead.map((a) => [a.code, a.credits])).values()].reduce((n, c) => n + c, 0)
  const sum = programs.reduce((a, p) => ({ need: a.need + p.need, done: a.done + p.done }), NONE)
  const done = Math.max(0, counted - sum.done)
  return { done, need: Math.max(done, total - sum.need), total, counted, retake: finished - kept }
}

type Count = { need: number; done: number }

const NONE: Count = { need: 0, done: 0 }
const total = (all: Count[]): Count => all.reduce((a, b) => ({ need: a.need + b.need, done: a.done + b.done }), NONE)
const auditLeaves = (areas: AuditArea[]): AuditArea[] => areas.flatMap((a) => (a.children.length ? auditLeaves(a.children) : [a]))

/**
 * Credits a major or minor asks for in its own subject: the upper division units SFU states,
 * plus the lower division courses it names. SFU doesn't publish the sum, so this is our count.
 * Courses from other subjects, like calculus for Business, are left out.
 */
export function programCredits(program: Program, result: AuditProgram, record: Context, creditsOf: (code: string) => number): ProgramCredits {
  const ctx = credited(record)
  const held = new Map(auditLeaves(result.areas).map((a) => [a.id, a.courses.filter((c) => c.status === 'met').reduce((n, c) => n + c.credits, 0)]))
  const count = ({ areas }: Program): Count => {
    const leaves = leavesOf(areas)
    const own = leaves.filter((a) => !a.shared && a.credits)
    const subjects = subjectsOf(own)
    const upper = own.map((a) => ({ need: a.credits!, done: Math.min(a.credits!, held.get(a.id) ?? 0) }))
    const seen = new Set<string>()
    // "Seven 200 division courses" goes last, because courses already named can be some of the seven.
    const named = leaves.filter((a) => a.shared && a.rule).sort((a, b) => Number(a.rule!.type === 'courses_from') - Number(b.rule!.type === 'courses_from'))
    return total([...upper, ...named.map((a) => lower(a.rule!, subjects, ctx, creditsOf, seen))])
  }
  // When we don't know which calendar is the student's, show the one that leaves the most to do.
  const { need, done } = [program, ...(program.maybe ?? [])].map(count).reduce((a, b) => (b.need - b.done > a.need - a.done ? b : a))
  return { id: program.id, name: program.name, need, done }
}

function subjectsOf(areas: Area[]): string[] {
  const named = areas.flatMap((a) => a.filter?.subjects ?? [])
  return [...new Set(named.length ? named : areas.flatMap((a) => (a.filter?.courses ?? []).map(subjectOf)))]
}

/** The lower division credits in these subjects that a rule insists on. */
function lower(rule: Rule, subjects: string[], ctx: Context, creditsOf: (code: string) => number, seen: Set<string>): Count {
  const isOwn = (code: string) => levelOf(code) < 300 && subjects.includes(subjectOf(code))
  const read = (r: Rule): Count => lower(r, subjects, ctx, creditsOf, seen)
  switch (rule.type) {
    case 'all': return total(rule.of.map(read))
    case 'course': {
      if (!isOwn(rule.course) || seen.has(rule.course)) return NONE
      seen.add(rule.course)
      const need = creditsOf(rule.course)
      return { need, done: evaluate(rule, ctx).status === 'met' ? need : 0 }
    }
    case 'any': {
      const options = rule.of.map((r) => lower(r, subjects, ctx, creditsOf, new Set(seen))).filter((c) => c.need > 0)
      if (!options.length) return NONE
      const need = Math.min(...options.map((c) => c.need))
      // ECON 233 can stand in for BUS 232, and then those credits aren't still owed.
      return { need, done: evaluate(rule, ctx).status === 'met' ? need : Math.min(need, Math.max(...options.map((c) => c.done))) }
    }
    case 'courses_from': {
      const { filter } = rule
      const own = filter.courses ? filter.courses.every(isOwn) : filter.subjects?.every((s) => subjects.includes(s)) && (filter.level_max ?? 999) < 300
      const counted = [...seen].filter((code) => matches({ code, credits: creditsOf(code) }, filter)).reduce((n, code) => n + creditsOf(code), 0)
      const need = Math.max(0, (rule.min_units ?? (rule.min_courses ?? 0) * 3) - counted)
      if (!own || !need) return NONE
      const got = ctx.attempts.filter((a) => a.state === 'completed' && !seen.has(a.code) && matches(a, filter)).reduce((n, a) => n + a.credits, 0)
      return { need, done: evaluate(rule, ctx).status === 'met' ? need : Math.min(Math.max(0, need - 1), got) }
    }
    default: return NONE
  }
}
