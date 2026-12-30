import { countedAttempts, failed, gpa, matches, meetsGrade } from './grades'
import type { Attempt, Course, Grade, Reason, Result, Rule, Status, TermId } from './types'

/** Worst to best. "all" takes its weakest child, "any" its strongest. */
const RANK: Status[] = ['missing', 'low_grade', 'needs_advisor', 'planned', 'in_progress', 'met']
const rank = (s: Status) => RANK.indexOf(s)

export type Context = {
  attempts: Attempt[]
  /** When set, only courses finished before this term count (same term too, if concurrent). */
  term?: TermId
  /** Codes treated as the same course, e.g. a renumbered one. */
  sameAs?: Record<string, string>
  /** Units from another school or exams. They count toward unit totals, not toward any one course. */
  transferCredits?: number
}

export const statusOf = (a: Attempt, min?: Grade): Status => {
  if (a.state === 'enrolled') return 'in_progress'
  if (a.state === 'draft') return 'planned'
  if (!a.grade) return 'met'
  const meets = meetsGrade(a.grade, min ?? 'D')
  return meets === null ? 'needs_advisor' : meets ? 'met' : 'low_grade'
}

export function attemptsOf(code: string, ctx: Context): Attempt[] {
  const alias = ctx.sameAs?.[code]
  return ctx.attempts.filter((a) => a.code === code || a.code === alias || ctx.sameAs?.[a.code] === code)
}

const inTime = (a: Attempt, term?: TermId, concurrent?: boolean) => {
  if (!term) return true
  if (!a.term) return false
  return concurrent ? a.term <= term : a.term < term
}

export function evaluate(rule: Rule, ctx: Context): Result {
  switch (rule.type) {
    case 'course': {
      const found = attemptsOf(rule.course, ctx).filter((a) => inTime(a, ctx.term, rule.concurrent))
      const best = found
        .map((a) => ({ a, status: statusOf(a, rule.min_grade) }))
        .sort((x, y) => rank(y.status) - rank(x.status))[0]
      if (!best) {
        const when = rule.concurrent ? 'in the same term or earlier' : 'first'
        return one('missing', `Needs ${rule.course} ${when}`, rule.course)
      }
      const min = rule.min_grade
      if (best.status === 'low_grade')
        return one('low_grade', `${rule.course} needs ${min ?? 'D'}, you got ${best.a.grade}`, rule.course)
      if (best.status === 'needs_advisor')
        return one('needs_advisor', `${rule.course} needs ${min}, and ${best.a.grade} doesn’t say if you reached it`, rule.course)
      if (best.status === 'in_progress')
        return one('in_progress', `${rule.course} is still in progress${min ? `, needs ${min}` : ''}`, rule.course)
      return { status: best.status, reasons: [] }
    }
    case 'all': {
      const kids = rule.of.map((r) => evaluate(r, ctx))
      const status = kids.reduce<Status>((w, k) => (rank(k.status) < rank(w) ? k.status : w), 'met')
      return { status, reasons: kids.flatMap((k) => k.reasons) }
    }
    case 'any':
      return nOf(1, rule.of, ctx)
    case 'n_of':
      return nOf(rule.n, rule.of, ctx)
    case 'units': {
      const pool = ctx.attempts.filter((a) => inTime(a, ctx.term) && matches(a.code, rule.filter))
      const other = rule.filter ? 0 : (ctx.transferCredits ?? 0)
      return total(rule.min, pool, (as) => as.reduce((n, a) => n + a.credits, other), 'credits')
    }
    case 'courses_from': {
      const pool = ctx.attempts.filter(
        (a) => inTime(a, ctx.term) && matches(a.code, rule.filter) && statusOf(a, rule.min_grade) !== 'low_grade',
      )
      return rule.min_units !== undefined
        ? total(rule.min_units, pool, (as) => as.reduce((n, a) => n + a.credits, 0), 'credits')
        : total(rule.min_courses ?? 1, pool, (as) => as.length, 'courses')
    }
    case 'gpa': {
      const value = gpa(ctx.attempts, rule.filter)
      if (value === null) return one('missing', `Needs a ${rule.min.toFixed(2)} GPA, no grades yet`)
      return value >= rule.min
        ? { status: 'met', reasons: [] }
        : one('low_grade', `Needs a ${rule.min.toFixed(2)} GPA, yours is ${value.toFixed(2)}`)
    }
    case 'manual':
      return one('needs_advisor', rule.reason)
    default:
      // A rule type this version does not know must never pass silently.
      return one('needs_advisor', 'This rule can’t be checked here')
  }
}

const one = (status: Status, text: string, course?: string): Result => ({ status, reasons: [{ status, text, course }] })

function nOf(n: number, of: Rule[], ctx: Context): Result {
  const kids = of.map((r) => evaluate(r, ctx)).sort((a, b) => rank(b.status) - rank(a.status))
  const status = kids[n - 1]?.status ?? 'missing'
  if (status === 'met' || status === 'planned') return { status, reasons: [] }
  const chosen = kids.slice(0, n)
  if (status === 'missing') {
    const names = kids.flatMap((k) => k.reasons.map((r) => r.course)).filter(Boolean)
    if (names.length === of.length) return one('missing', `Needs ${n === 1 ? 'one' : n} of ${names.join(', ')}`)
  }
  return { status, reasons: chosen.flatMap((k) => k.reasons) }
}

function total(min: number, pool: Attempt[], measure: (a: Attempt[]) => number, noun: string): Result {
  const unique = (as: Attempt[]) => [...new Map(as.map((a) => [a.code, a])).values()]
  const done = countedAttempts(pool).filter((a) => !failed(a.grade!))
  const withProgress = unique([...done, ...pool.filter((a) => a.state === 'enrolled')])
  const withPlans = unique([...withProgress, ...pool.filter((a) => a.state === 'draft')])
  if (measure(done) >= min) return { status: 'met', reasons: [] }
  if (measure(withProgress) >= min) return one('in_progress', `Reaches ${min} ${noun} once this term is done`)
  if (measure(withPlans) >= min) return { status: 'planned', reasons: [] }
  return one('missing', `Needs ${min} ${noun}, you have ${measure(done)}`)
}

/** Courses a rule names anywhere inside it. */
export function coursesIn(rule?: Rule): string[] {
  if (!rule) return []
  if (rule.type === 'course') return [rule.course]
  return 'of' in rule ? [...new Set(rule.of.flatMap(coursesIn))] : []
}

/** What a course directly unlocks. */
export function unlocks(code: string, catalog: Course[], sameAs: Record<string, string> = {}): Course[] {
  const same = (c: string) => c === code || sameAs[c] === code || sameAs[code] === c
  return catalog.filter((c) => coursesIn(c.prereq).some(same))
}

/** Every course held up by this one, following the chain, unless another route is already open. */
export function blockedBy(code: string, catalog: Course[], ctx: Context): string[] {
  const blocked: string[] = []
  const queue = [code]
  while (queue.length) {
    for (const c of unlocks(queue.shift()!, catalog, ctx.sameAs)) {
      if (blocked.includes(c.code) || c.code === code) continue
      if (attemptsOf(c.code, ctx).some((a) => a.state === 'completed')) continue
      if (!c.prereq || evaluate(c.prereq, ctx).status === 'met') continue
      blocked.push(c.code)
      queue.push(c.code)
    }
  }
  return blocked
}

export type Light = 'red' | 'yellow' | 'green'

/** Planner warning: red missing or low grade, yellow in progress or advisor needed, green fine. */
export function checkPlacement(course: Course, term: TermId, ctx: Context): { light: Light; reasons: Reason[] } {
  if (attemptsOf(course.code, ctx).some((a) => a.state === 'completed' && a.grade && meetsGrade(a.grade, 'C-')))
    return { light: 'yellow', reasons: [{ status: 'met', text: 'You’ve already completed this course' }] }
  if (!course.prereq) return { light: 'green', reasons: [] }
  const { status, reasons } = evaluate(course.prereq, { ...ctx, term })
  const light = status === 'missing' || status === 'low_grade' ? 'red'
    : status === 'in_progress' || status === 'needs_advisor' ? 'yellow' : 'green'
  return { light, reasons: light === 'green' ? [] : reasons }
}

export const COOP_MAX_CREDITS = 4

/** A co-op term holds one 1-credit co-op course plus one more course, 4 credits in total. */
export function coopRoom(drafts: Attempt[], adding?: Course): { ok: boolean; reason?: string } {
  if (!adding) return { ok: drafts.length === 0 }
  if (drafts.length >= 1) return { ok: false, reason: 'A co-op term fits one course beside co-op' }
  if (1 + adding.credits > COOP_MAX_CREDITS)
    return { ok: false, reason: `${adding.code} is ${adding.credits} credits. Only ${COOP_MAX_CREDITS - 1} fit beside co-op` }
  return { ok: true }
}


export type TermChoice = { term: TermId; full: boolean; note?: string }

/** Terms a course could be added to, with a warning where it wouldn't work as a step toward `target`. */
export function termChoices(course: Course, target: Course, terms: TermId[], ctx: Context, coopTerms: TermId[]): TermChoice[] {
  const own = attemptsOf(course.code, ctx).filter((a) => a.state === 'draft')
  const rest = ctx.attempts.filter((a) => !own.includes(a))
  const targetTerm = attemptsOf(target.code, ctx).find((a) => a.state === 'draft')?.term
  return terms.map((term) => {
    const coop = coopTerms.includes(term)
    const full = coop && !coopRoom(rest.filter((a) => a.state === 'draft' && a.term === term), course).ok
    if (full) return { term, full, note: 'Co-op term, full' }
    const placed: Attempt = { code: course.code, title: course.title, credits: course.credits, term, state: 'draft' }
    const late = targetTerm && checkPlacement(target, targetTerm, { ...ctx, attempts: [...rest, placed] }).reasons
      .some((r) => r.course === course.code && (r.status === 'missing' || r.status === 'low_grade'))
    if (late) return { term, full, note: `Too late for ${target.code}` }
    const before = course.prereq && evaluate(course.prereq, { ...ctx, term }).reasons.find((r) => r.status === 'missing' || r.status === 'low_grade')
    return { term, full, note: before ? before.text : coop ? 'Co-op term' : undefined }
  })
}
