import { attemptMeets, countedAttempts, failed, gpa, matches, POINTS } from './grades'
import { blockedCredit, credited, type NoCredit } from './credit'
import type { Attempt, Course, Filter, Grade, Reason, Result, Rule, Status, TermId } from './types'

/** Worst to best. "all" takes its weakest child, "any" its strongest. */
const RANK: Status[] = ['missing', 'low_grade', 'needs_advisor', 'planned', 'in_progress', 'met']
export const rank = (s: Status) => RANK.indexOf(s)

export type Context = {
  attempts: Attempt[]
  /** When set, only courses finished before this term count (same term too, if concurrent). */
  term?: TermId
  /** Codes treated as the same course, e.g. a renumbered one. */
  sameAs?: Record<string, string>
  /** Units from another school or exams. They count toward unit totals, not toward any one course. */
  transferCredits?: number
  /** Ids of the student's programs. Missing means we don't know. */
  programs?: string[]
  /** When the student was admitted: by program id, and `sfu` for the university. Missing means we don't know. */
  admitted?: Record<string, TermId>
  /** By course code: what stops it earning credit. */
  noCredit?: Record<string, NoCredit[]>
  /** Courses whose units never count toward a degree, such as co-op work terms. */
  noDegreeUnits?: string[]
  /** The course on record that stops this one earning credit. `credited` works it out, so only the audit has it. */
  spent?: (code: string) => string | undefined
  /** Counts a required course as missing even when it would earn no credit, for adding up what a degree takes. */
  allMissing?: true
}

export const statusOf = (a: Attempt, min?: Grade): Status => {
  if (a.state === 'enrolled') return 'in_progress'
  if (a.state === 'draft') return 'planned'
  if (a.creditUnsure) return 'needs_advisor'
  if (!a.grade) return min && min !== 'D' ? 'needs_advisor' : 'met'
  const meets = attemptMeets(a, min ?? 'D')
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
        const by = ctx.spent?.(rule.course)
        if (by) return one('needs_advisor', `SFU gives no credit for ${rule.course} after ${by}. Ask an advisor what counts instead`, rule.course)
        const when = rule.concurrent ? 'in the same term or earlier' : 'first'
        return one('missing', `Needs ${rule.course} ${when}`, rule.course)
      }
      const min = rule.min_grade
      if (best.status === 'low_grade')
        return one('low_grade', `${rule.course} needs ${min ?? 'D'}, you got ${best.a.grade}`, rule.course)
      if (best.status === 'needs_advisor')
        return one('needs_advisor', `${rule.course} needs ${min}, and ${best.a.grade ?? 'your record'} doesn’t say if you reached it`, rule.course)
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
      if (ctx.noCredit || ctx.noDegreeUnits) return evaluate(rule, credited(ctx))
      const pool = ctx.attempts.filter((a) => inTime(a, ctx.term) && matches(a, rule.filter))
      const other = rule.filter ? 0 : (ctx.transferCredits ?? 0)
      const units = (as: Attempt[]) => sumCredits(as) + other
      if (rule.max !== undefined) {
        const have = units(stages(pool).planned)
        if (have > rule.max) return one('missing', `Only open with ${rule.max} credits or fewer, and you’d have ${have}`)
      }
      return rule.min === undefined ? { status: 'met', reasons: [] } : total(pool, [{ min: rule.min, measure: units, noun: 'credits' }])
    }
    case 'courses_from': {
      const pool = ctx.attempts.filter(
        (a) => inTime(a, ctx.term) && matches(a, rule.filter) && statusOf(a, rule.min_grade) !== 'low_grade' && !(rule.at_sfu && a.atSfu === false),
      )
      const counted = (as: Attempt[]) => (rule.limits ?? []).reduce(withinLimit, as)
      const goals: Measure[] = []
      if (rule.min_units !== undefined) goals.push({ min: rule.min_units, measure: (as) => sumCredits(counted(as)), noun: 'credits' })
      if (rule.min_courses !== undefined || !goals.length) goals.push({ min: rule.min_courses ?? 1, measure: (as) => counted(as).length, noun: 'courses' })
      if (rule.min_groups) goals.push({ min: rule.min_groups, measure: (as) => groupsCovered(counted(as), rule.groups ?? []), noun: 'areas' })
      return total(pool, goals, rule.min_grade, rule.name, rule.at_sfu)
    }
    case 'residency': {
      const { done, inProgress, planned } = stages(ctx.attempts.filter((a) => inTime(a, ctx.term) && matches(a, rule.filter)))
      const transfer = ctx.transferCredits ?? 0
      const holds = (as: Attempt[], sfu: (a: Attempt) => boolean, moved: number) =>
        sumCredits(as.filter(sfu)) >= rule.min_fraction * Math.max(rule.program_units, sumCredits(as) + moved) - 1e-9
      const sure = (as: Attempt[]) => holds(as, (a) => a.atSfu === true, transfer)
      if (sure(done)) return { status: 'met', reasons: [] }
      if (sure(inProgress)) return one('in_progress', 'Enough of your credits are from SFU once this term is done')
      if (sure(planned)) return { status: 'planned', reasons: [] }
      const need = Math.ceil(rule.min_fraction * rule.program_units)
      // Transfer credits are one total, so we can't tell which of them match a filter.
      return holds(done, (a) => a.atSfu !== false, rule.filter ? 0 : transfer)
        ? one('needs_advisor', `Needs at least ${need} credits taken at SFU, and we can’t tell where all of yours were taken`)
        : one('missing', `Needs at least ${need} credits taken at SFU, you have ${sumCredits(done.filter((a) => a.atSfu))}`)
    }
    case 'program':
      return programStatus(rule, ctx) === 'met' ? { status: 'met', reasons: [] } : one(programStatus(rule, ctx), `Only open to ${rule.name}`)
    case 'note':
      return one('met', rule.text)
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

function programStatus(rule: Extract<Rule, { type: 'program' }>, ctx: Context): Status {
  if (rule.programs && !ctx.programs) return 'needs_advisor'
  const mine = rule.programs ? rule.programs.filter((p) => ctx.programs!.includes(p)) : ['sfu']
  if (!mine.length) return 'missing'
  if (!rule.admitted_from && !rule.admitted_to) return 'met'
  const each = mine.map((p): Status => {
    const term = ctx.admitted?.[p]
    if (!term) return 'needs_advisor'
    return term >= (rule.admitted_from ?? '') && term <= (rule.admitted_to ?? '9999') ? 'met' : 'missing'
  })
  return each.sort((a, b) => rank(b) - rank(a))[0]!
}

/** Whether a rule is only for students in another program, or admitted at another time. */
function closedTo(rule: Rule, ctx: Context): boolean {
  if (rule.type === 'program') return programStatus(rule, ctx) === 'missing'
  return rule.type === 'all' ? rule.of.some((r) => closedTo(r, ctx)) : 'of' in rule && rule.of.every((r) => closedTo(r, ctx))
}

function nOf(n: number, all: Rule[], ctx: Context): Result {
  // A course that would earn no credit isn't worth asking about while another choice is open.
  if (ctx.spent) {
    const open = nOf(n, all, { ...ctx, spent: undefined })
    const closed = all.filter((r) => r.type === 'course' && evaluate(r, { ...ctx, spent: undefined }).status === 'missing' && ctx.spent!(r.course))
    if (open.status !== 'missing' || all.filter((r) => r.type !== 'note').length - closed.length >= n) return open
  }
  // A note is advice, so it can't stand in for a real choice.
  const of = all.filter((r) => r.type !== 'note')
  // Between routes that aren't met, explain one the student could take, not one meant for someone else.
  const kids = of.map((r) => ({ ...evaluate(r, ctx), closed: closedTo(r, ctx) })).sort((a, b) => rank(b.status) - rank(a.status) || Number(a.closed) - Number(b.closed))
  const status = kids[n - 1]?.status ?? 'missing'
  if (status === 'met' || status === 'planned') return { status, reasons: [] }
  const chosen = kids.slice(0, n)
  if (status === 'missing') {
    const names = kids.flatMap((k) => k.reasons.map((r) => r.course)).filter(Boolean)
    if (names.length === of.length) return one('missing', `Needs ${n === 1 ? 'one' : n} of ${names.join(', ')}`)
  }
  return { status, reasons: chosen.flatMap((k) => k.reasons) }
}

const sumCredits = (as: Attempt[]) => as.reduce((n, a) => n + a.credits, 0)

/** Passed courses, then with this term's added, then with planned ones. Each course appears once. */
function stages(pool: Attempt[]) {
  const unique = (as: Attempt[]) => [...new Map(as.map((a) => [a.code, a])).values()]
  const done = countedAttempts(pool).filter((a) => !failed(a.grade!))
  const inProgress = unique([...done, ...pool.filter((a) => a.state === 'enrolled')])
  return { done, inProgress, planned: unique([...inProgress, ...pool.filter((a) => a.state === 'draft')]) }
}

type Measure = { min: number; measure: (as: Attempt[]) => number; noun: string }

function total(pool: Attempt[], goals: Measure[], minGrade?: Grade, name?: string, atSfu?: boolean): Result {
  // A P gives credit, but doesn't say whether it reaches the grade this rule needs.
  const graded = pool.filter((a) => statusOf(a, minGrade) !== 'needs_advisor')
  const sure = stages(graded.filter((a) => !atSfu || a.atSfu === true))
  const short = (as: Attempt[]) => goals.find((g) => g.measure(as) < g.min)
  const first = short(sure.done)
  if (!first) return { status: 'met', reasons: [] }
  if (!short(sure.inProgress)) return one('in_progress', `Reaches ${first.min} ${first.noun} once this term is done`)
  if (!short(sure.planned)) return { status: 'planned', reasons: [] }
  if (atSfu && !short(stages(graded).planned)) return one('needs_advisor', `Needs ${first.min} ${first.noun} taken at SFU, and we can’t tell where all of yours were taken`)
  if (!short(stages(pool).planned)) return one('needs_advisor', `Needs ${first.min} ${first.noun} at ${minGrade} or better, and a pass mark doesn’t say if you reached it`)
  return one('missing', name ? `Needs ${name}` : `Needs ${first.min} ${first.noun}${atSfu ? ' taken at SFU' : ''}, you have ${first.measure(sure.done)}`)
}

/** Drops courses past a limit, keeping the largest. */
function withinLimit(as: Attempt[], limit: { filter: Filter; max_courses?: number; max_units?: number }): Attempt[] {
  let courses = 0
  let units = 0
  const drop = new Set<Attempt>()
  for (const a of as.filter((x) => matches(x, limit.filter)).sort((x, y) => y.credits - x.credits)) {
    if (courses + 1 > (limit.max_courses ?? Infinity) || units + a.credits > (limit.max_units ?? Infinity)) drop.add(a)
    else {
      courses++
      units += a.credits
    }
  }
  return as.filter((a) => !drop.has(a))
}

/** The most groups these courses can cover when each course stands for one. */
function groupsCovered(as: Attempt[], groups: Filter[]): number {
  const holder = new Map<Attempt, number>()
  const cover = (g: number, tried: Set<Attempt>): boolean => as.some((a) => {
    if (tried.has(a) || !matches(a, groups[g])) return false
    tried.add(a)
    if (holder.has(a) && !cover(holder.get(a)!, tried)) return false
    holder.set(a, g)
    return true
  })
  return groups.filter((_, g) => cover(g, new Set())).length
}

/** Courses a rule names anywhere inside it. */
export function coursesIn(rule?: Rule): string[] {
  if (!rule) return []
  if (rule.type === 'course') return [rule.course]
  return 'of' in rule ? [...new Set(rule.of.flatMap(coursesIn))] : []
}

/** Every course a rule would take, in the order it names them. A rule by subject is looked up in the catalog. */
export function listedIn(rule: Rule | undefined, catalog: Course[]): string[] {
  if (!rule) return []
  const read = (r: Rule): string[] => 'of' in r ? r.of.flatMap(read)
    : r.type === 'course' ? [r.course]
      : r.type === 'courses_from' ? (r.filter.courses ?? catalog.filter((c) => matches(c, r.filter)).map((c) => c.code)) : []
  return [...new Set(read(rule))]
}

/** What SFU adds that we can't check, such as a topic that must match. */
export const notesIn = (rule?: Rule): string[] =>
  !rule ? [] : 'of' in rule ? [...new Set(rule.of.flatMap(notesIn))] : rule.type === 'manual' ? [rule.reason] : rule.type === 'note' ? [rule.text] : []

/** What a course directly unlocks. */
export function unlocks(code: string, catalog: Course[], sameAs: Record<string, string> = {}): Course[] {
  const same = (c: string) => c === code || sameAs[c] === code || sameAs[code] === c
  return catalog.filter((c) => coursesIn(c.prereq).some(same))
}

/**
 * Every course held up by a low grade in this one, following the chain, unless another route is already open.
 * A course still waiting on something else isn't held up by a grade that's good enough for it.
 */
export function blockedBy(code: string, catalog: Course[], ctx: Context): string[] {
  const tooLow = (rule: Rule): boolean => 'of' in rule ? rule.of.some(tooLow)
    : rule.type === 'course' && (rule.course === code || ctx.sameAs?.[rule.course] === code || ctx.sameAs?.[code] === rule.course) && evaluate(rule, ctx).status === 'low_grade'
  const blocked: string[] = []
  const queue = [code]
  while (queue.length) {
    const from = queue.shift()!
    for (const c of unlocks(from, catalog, ctx.sameAs)) {
      if (blocked.includes(c.code) || c.code === code) continue
      if (attemptsOf(c.code, ctx).some((a) => a.state === 'completed')) continue
      if (!c.prereq || evaluate(c.prereq, ctx).status === 'met' || (from === code && !tooLow(c.prereq))) continue
      blocked.push(c.code)
      queue.push(c.code)
    }
  }
  return blocked
}

export type Light = 'red' | 'yellow' | 'green'

/** The highest grade any rule asks of this course. */
export function minGradeIn(rule: Rule | undefined, a: Pick<Attempt, 'code' | 'credits' | 'designations'>): Grade {
  if (!rule) return 'D'
  if ('of' in rule) return rule.of.map((r) => minGradeIn(r, a)).reduce((hi, g) => (POINTS[g] > POINTS[hi] ? g : hi), 'D' as Grade)
  if (rule.type === 'course') return rule.course === a.code ? (rule.min_grade ?? 'D') : 'D'
  return rule.type === 'courses_from' && matches(a, rule.filter) ? (rule.min_grade ?? 'D') : 'D'
}

/**
 * GPAs SFU asks for before a whole group of courses, stated on a program page and not in each course's prerequisites.
 * Only a warning: a GPA can still change before the term comes. It says nothing until there are grades.
 * 2.40: Computing Science major and minor, "Prerequisite Grade Requirement", Fall 2023 to Spring 2027.
 * 2.25: Criminology major, "Upper Division Course Access and Requirements", Fall 2023 to Spring 2027.
 */
const TO_ENROL: { filter: Filter; min: number; name: string }[] = [
  { filter: { subjects: ['CMPT'], level_min: 200 }, min: 2.4, name: 'computing courses at the 200 level and up' },
  { filter: { subjects: ['CRIM'], level_min: 300 }, min: 2.25, name: 'upper division criminology courses' },
]

function gpaWarnings(course: Course, ctx: Context): Reason[] {
  const mine = gpa(ctx.attempts)
  if (mine === null) return []
  return TO_ENROL.filter((r) => mine < r.min && matches({ code: course.code, credits: course.credits }, r.filter))
    .map((r) => ({ status: 'needs_advisor', text: `SFU asks for a ${r.min.toFixed(2)} cumulative GPA to take ${r.name}, and yours is ${(Math.floor(mine * 100) / 100).toFixed(2)}` }))
}

/** Planner warning: red missing or low grade, yellow in progress or advisor needed, green fine. */
export function checkPlacement(course: Course, term: TermId, ctx: Context): { light: Light; reasons: Reason[] } {
  if (attemptsOf(course.code, ctx).some((a) => a.state === 'completed' && a.grade && attemptMeets(a, 'C-')))
    return { light: 'yellow', reasons: [{ status: 'met', text: 'You’ve already completed this course' }] }
  const spent = noCreditFor(course, term, ctx)
  if (spent) return spent
  const warnings = gpaWarnings(course, ctx)
  if (!course.prereq) return { light: warnings.length ? 'yellow' : 'green', reasons: warnings }
  const { status, reasons } = evaluate(course.prereq, { ...ctx, term })
  const light = status === 'missing' || status === 'low_grade' ? 'red'
    : status === 'in_progress' || status === 'needs_advisor' ? 'yellow' : 'green'
  if (light === 'green') return { light: warnings.length ? 'yellow' : 'green', reasons: warnings }
  return { light, reasons: [...reasons, ...warnings] }
}

function noCreditFor(course: Course, term: TermId, ctx: Context): { light: Light; reasons: Reason[] } | null {
  const placed: Attempt = { code: course.code, title: course.title, credits: course.credits, term, state: 'draft' }
  const others = ctx.attempts.filter((a) => a.code !== course.code)
  const blocked = blockedCredit({ ...ctx, attempts: [...others, placed] }).get(placed)
  if (!blocked) return null
  return blocked.only_if
    ? { light: 'yellow', reasons: [{ status: 'needs_advisor', course: blocked.by, text: `You may get no credit for this after ${blocked.by}: ${blocked.only_if}` }] }
    : { light: 'red', reasons: [{ status: 'missing', course: blocked.by, text: `No credit for this after ${blocked.by}` }] }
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
    const full = coop && !coopRoom(rest.filter((a) => a.state !== 'completed' && a.term === term), course).ok
    if (full) return { term, full, note: 'Co-op term, full' }
    const placed: Attempt = { code: course.code, title: course.title, credits: course.credits, term, state: 'draft' }
    const late = targetTerm && checkPlacement(target, targetTerm, { ...ctx, attempts: [...rest, placed] }).reasons
      .some((r) => r.course === course.code && (r.status === 'missing' || r.status === 'low_grade'))
    if (late) return { term, full, note: `Too late for ${target.code}` }
    const before = course.prereq && evaluate(course.prereq, { ...ctx, term }).reasons.find((r) => r.status === 'missing' || r.status === 'low_grade')
    return { term, full, note: before ? before.text : coop ? 'Co-op term' : undefined }
  })
}
