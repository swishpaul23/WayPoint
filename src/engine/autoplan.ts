import { auditAll, leavesOf, type AuditArea, type Program } from './audit'
import { credited } from './credit'
import { failed, levelOf, matches, subjectOf } from './grades'
import { attemptsOf, COOP_MAX_CREDITS, coursesIn, evaluate, statusOf, type Context } from './rules'
import { termRange } from './terms'
import type { Attempt, Course, Filter, Grade, Rule, TermId } from './types'

/** The plan's settings, and what it put in the student's record. The courses themselves are ordinary drafts. */
export type AutoSettings = {
  /** True once a plan has been created. */
  on: boolean
  summers: boolean
  coops: number
  /** Most credits in one term. */
  load: number
  /** Choices the plan left open. */
  slots: PlanSlot[]
  /** Courses and co-op terms the plan added, so the next plan can replace them. Touching one makes it the student's own. */
  added: string[]
  coopTerms: TermId[]
  /** How the student ordered things inside their terms, by course code or slot id. */
  order: string[]
}
export const MAX_COOPS = 5

// SFU Calendar, Spring 2027: 15 units a term is recommended, 18 is the most, 9 is full time.
export const NORMAL_LOAD = 15
export const MAX_LOAD = 18
export const FULL_TIME = 9
export const LOADS = [FULL_TIME, 12, NORMAL_LOAD, MAX_LOAD]
export const AUTO_OFF: AutoSettings = { on: false, summers: false, coops: 0, load: NORMAL_LOAD, slots: [], added: [], coopTerms: [], order: [] }

/** Credits the student still has to choose a course for. */
export type Slot = {
  area: string; credits: number
  /** A made-up or stand-in code, unique in the plan. */
  code: string
  /** "programId/areaId" of the requirement it's for. Empty when it's a choice between prerequisites, which `area` names. */
  from: string
}
/** Always in a term, where its suggestions are shown. It isn't a course, so it can't wait under Unassigned. */
export type PlanSlot = Slot & { term: TermId }

export type PlanInput = {
  programs: Program[]
  find: (code: string) => Course | undefined
  /** The student's own record and drafts. */
  ctx: Context
  overrides: Record<string, string>
  /** Co-op terms the student marked. */
  pinnedCoop: TermId[]
  start: TermId
  end: TermId
  summers: boolean
  coops: number
  /** Most credits in a term. The plan never goes over it: a date that would need more is too soon. */
  load?: number
  /** Whether SFU normally offers a course that term. Left out, every course is assumed to run. */
  runs?: (code: string, term: TermId) => boolean
}

export type Plan = {
  /** Everything fits by the end term. */
  ok: boolean
  /** The record with every draft placed. A draft without a term did not fit. */
  attempts: Attempt[]
  slots: Record<TermId, Slot[]>
  /** Courses holding the place of those choices, so a rule like "60 credits first" can count them. Never shown as chosen. */
  standIns: Attempt[]
  /** Requirements that planning courses can't finish, such as declaring a concentration. */
  gaps: string[]
  autoCoop: TermId[]
  /** Open credits that did not fit, and the choices they belong to. */
  slotsLeft: number
  unplaced: Slot[]
  /** Terms with classes that aren't co-op. */
  study: TermId[]
}

export type Choice = { term: TermId; fit: 'ok' | 'too_soon' }

const isSummer = (t: TermId) => t.endsWith('-4')
const sum = (ns: number[]) => ns.reduce((a, b) => a + b, 0)
const credits = (xs: { credits: number }[]) => sum(xs.map((x) => x.credits))
const short = (r: { status: string }) => r.status === 'missing' || r.status === 'low_grade'

/**
 * Places everything left in the degree between two terms. Courses the student placed stay put.
 * It never saves anything: the same input always gives the same plan.
 */
export function autoPlan(input: PlanInput): Plan {
  return arrange(input, workLeft(input))
}

/** What the degree still needs beyond finished and current courses, whatever the student has drafted. Choices are stand-ins. */
export function stillNeeded(input: PlanInput): Todo[] {
  return workLeft({ ...input, ctx: { ...input.ctx, allMissing: true, attempts: input.ctx.attempts.filter((a) => a.state !== 'draft') } }).todo
}

/** Which terms the student could graduate in, given everything else they chose. */
export function graduationChoices(input: PlanInput, terms: TermId[]): Choice[] {
  // What's left to take only depends on the date through which placed courses fall before it.
  const known = new Map<string, Work>()
  return terms.filter((t) => input.summers || !isSummer(t)).map((term) => {
    const key = input.ctx.attempts.filter((a) => a.state === 'draft' && a.term && a.term >= input.start && a.term <= term).map((a) => a.code).join()
    if (!known.has(key)) known.set(key, workLeft({ ...input, end: term }))
    const plan = arrange({ ...input, end: term }, known.get(key)!)
    return { term, fit: plan.ok ? 'ok' : 'too_soon' }
  })
}

/** In a term that's being planned: a draft, or a course the student has enrolled in ahead of time. */
const isAhead = (a: Attempt, start: TermId) => a.state === 'draft' || (a.state === 'enrolled' && a.term !== null && a.term >= start)

/** Something to place. `slot` is set on a stand-in: a course the student still has to choose, and what it's for. */
export type Todo = Attempt & { slot?: string; /** "programId/areaId" it was added for. Empty for a prerequisite. */ from?: string }
type Work = { base: Attempt[]; todo: Todo[]; gaps: string[] }

/** Far more than any degree needs. Stops a rule nothing can satisfy from looping. */
const MOST_ADDED = 250

/**
 * Asks the audit what is still missing, adds something toward it, and asks again until nothing is.
 * Required courses are named. Where the student has a choice, a stand-in holds the place,
 * so one course that counts in several areas is only planned once.
 */
function workLeft({ programs: all, find, ctx, overrides, start, end }: PlanInput): Work {
  // Plans for the earliest rules that could be the student's. Checking every later version at each step would be too slow.
  const programs = all.map(({ maybe: _, ...p }) => p)
  const isPinned = (a: Attempt) => a.term !== null && a.term >= start && a.term <= end
  const base = ctx.attempts.filter((a) => a.state !== 'draft' || isPinned(a))
  const todo: Todo[] = ctx.attempts.filter((a) => a.state === 'draft' && !isPinned(a)).map((a) => ({ ...a, term: null }))
  const now = (): Context => ({ ...ctx, attempts: [...base, ...todo] })
  const isShort = (rule: Rule) => short(evaluate(rule, now()))
  const has = (code: string) => attemptsOf(code, now()).length > 0
  /** Courses that would earn no credit aren't worth planning. The audit says to ask about them. */
  const { spent } = credited(ctx)
  /** Subjects the student's programs mention. Another faculty's course is a poor pick when one of these would do. */
  const familiar = new Set(programs.flatMap((p) => leavesOf(p.areas)).flatMap((a) => (a.rule ? subjectsIn(a.rule) : [])))
  /** The requirement being worked on. */
  let from = ''

  /** Added, with their own prerequisites still to check. */
  const waiting: string[] = []
  const put = (code: string, slot?: string, extra: Partial<Attempt> = {}) => {
    const course = find(code)
    todo.push({ code, title: course?.title ?? code, credits: course?.credits ?? 3, term: null, state: 'draft', atSfu: true, ...(course?.designations && { designations: course.designations }), ...extra, from, ...(slot && { slot }) })
    waiting.push(code)
  }
  const add = (code: string, min: Grade = 'C-', slot?: string) => {
    if (attemptsOf(code, now()).some((a) => statusOf(a, min) !== 'low_grade')) return false
    put(code, slot)
    return true
  }
  /** Adds what a course needs first. */
  const prepare = (rule?: Rule) => {
    if (!rule || !isShort(rule)) return
    if (rule.type === 'course') add(rule.course, rule.min_grade ?? 'D')
    else if (rule.type === 'all') rule.of.forEach(prepare)
    else if (rule.type === 'n_of') cheapest(rule.of).slice(0, rule.n).forEach(prepare)
    else if (rule.type === 'any') {
      const options = cheapest(rule.of)
      const least = cost(options[0]!)
      const equal = options.filter((r) => r.type === 'course' && cost(r) === least) as Extract<Rule, { type: 'course' }>[]
      if (options[0]!.type !== 'course' || equal.length < 2) return prepare(options[0])
      // Several would do, so it's the student's choice.
      add(equal[0]!.course, equal[0]!.min_grade ?? 'D', equal.slice(0, 4).map((r) => r.course).join(' or '))
    }
  }

  /** Roughly how many more courses a rule takes. Infinity when planning courses can't meet it. */
  let open: Rule[] = []
  const cost = (rule: Rule, seen: string[] = []): number => {
    if (rule.type === 'note' || !isShort(rule)) return 0
    switch (rule.type) {
      case 'course': {
        if (seen.includes(rule.course)) return Infinity
        // Nearly free when another requirement wants it anyway.
        return (open.some((r) => breadth(r) < 2 && wants(r, stand(rule.course))) ? 0.1 : 1) + (familiar.has(subjectOf(rule.course)) ? 0 : 3) + before(rule.course, seen)
      }
      case 'all': return sum(rule.of.map((r) => cost(r, seen)))
      case 'any': return Math.min(...rule.of.map((r) => cost(r, seen)))
      case 'n_of': return sum(rule.of.map((r) => cost(r, seen)).sort((a, b) => a - b).slice(0, rule.n))
      // For one subject, count what the student already has, so a subject they've started is the cheapest to finish.
      case 'courses_from': return rule.min_courses ?? Math.ceil(((rule.min_units ?? 3) - (rule.filter.subjects?.length === 1 && rule.min_units ? Math.min(unitsIn(rule.filter), rule.min_units - 1) : 0)) / 3)
      case 'units': return rule.max === undefined ? 0.5 : Infinity
      default: return Infinity
    }
  }
  const before = (code: string, seen: string[] = []): number => {
    const rule = find(code)?.prereq
    if (!rule) return find(code)?.unchecked || !find(code) ? 1 : 0
    const n = cost(rule, [...seen, code])
    // A prerequisite with no courses in it, such as a GPA, can still be met. It just isn't the first pick.
    return n === Infinity ? 20 : n
  }
  const cheapest = (rules: Rule[]) => rules.filter((r) => r.type !== 'note').map((r) => ({ r, n: cost(r) })).sort((a, b) => a.n - b.n).map((x) => x.r)

  /** How many other unfinished areas a course would also help. */
  const helps = (a: Pick<Attempt, 'code' | 'credits' | 'designations'>) => open.filter((r) => wants(r, a)).length

  /** Adds one step toward a rule. False when nothing it needs can be planned. */
  const work = (rule: Rule, area: string): boolean => {
    if (!isShort(rule)) return false
    switch (rule.type) {
      case 'course': return !spent?.(rule.course) && add(rule.course, rule.min_grade ?? 'D')
      case 'all': return rule.of.map((r) => work(r, area)).some(Boolean)
      case 'n_of':
      case 'any': {
        const real = rule.of.filter((r) => r.type !== 'note' && !(r.type === 'course' && spent?.(r.course)))
        const single = real.filter((r) => r.type === 'course' && isShort(r)) as Extract<Rule, { type: 'course' }>[]
        const best = cheapest(real).filter((r) => isShort(r) && cost(r) < Infinity)
        if (best[0]?.type !== 'course') return best.some((r) => work(r, area))
        const pick = single.map((r) => ({ r, score: helps(stand(r.course)) - before(r.course) * 2 })).sort((a, b) => b.score - a.score)[0]!.r
        // One option left isn't a choice.
        return add(pick.course, pick.min_grade ?? 'D', real.length > 1 ? area : undefined)
      }
      case 'courses_from': return fill(rule, area)
      case 'units': {
        if (rule.min === undefined || rule.max !== undefined) return false
        const have = unitsIn(rule.filter) + (rule.filter ? 0 : (ctx.transferCredits ?? 0))
        for (const c of sizes(rule.min - have)) put(blank(rule.filter), 'Electives', { credits: c })
        return rule.min > have
      }
      default: return false
    }
  }
  const stand = (code: string) => ({ code, credits: find(code)?.credits ?? 3, designations: find(code)?.designations ?? [] })
  const unitsIn = (filter?: Filter) => {
    const kept = new Map(credited(now()).attempts.filter((a) => !a.grade || !failed(a.grade)).map((a) => [a.code, a]))
    return credits([...kept.values()].filter((a) => matches(a, filter)))
  }
  /** A made-up code at the right subject and level, like BUS 4XX. */
  const blank = (filter: Filter = {}) => {
    const code = `${filter.subjects?.[0] ?? 'ANY'} ${Math.max(1, Math.floor((filter.level_min ?? 100) / 100))}XX`
    let n = 1
    while (has(`${code} (${n})`)) n++
    return `${code} (${n})`
  }
  const fill = (rule: Extract<Rule, { type: 'courses_from' }>, area: string): boolean => {
    const { filter, groups = [], limits = [] } = rule
    if (!filter.courses) {
      const label = filter.designations?.[0]
      put(blank(filter), area, { credits: Math.max(3, filter.units_min ?? 0), ...(label && { designations: [label] }) })
      return true
    }
    const mine = now().attempts.filter((a) => matches(a, filter) && statusOf(a, rule.min_grade) !== 'low_grade')
    const uncovered = groups.filter((g) => !mine.some((a) => matches(a, g)))
    const full = limits.filter((l) => mine.filter((a) => matches(a, l.filter)).length >= (l.max_courses ?? Infinity))
    const pick = filter.courses.map(stand)
      .filter((a) => matches(a, filter) && !has(a.code) && !spent?.(a.code) && !full.some((l) => matches(a, l.filter)))
      .map((a) => ({ a, score: helps(a) + (uncovered.some((g) => matches(a, g)) ? 50 : 0) - before(a.code) * 2 }))
      .sort((x, y) => y.score - x.score)[0]
    if (!pick) return false
    put(pick.a.code, area)
    return true
  }

  waiting.push(...[...todo, ...base.filter((b) => b.state === 'draft')].map((a) => a.code))

  const leaves = programs.flatMap((p) => leavesOf(p.areas).map((area) => ({ id: `${p.id}/${area.id}`, area })))
  const stuck = new Set<string>()
  let left: typeof leaves = []
  for (let i = 0; i <= MOST_ADDED; i++) {
    const status = new Map(auditAll(programs, now(), overrides).flatMap((p) => p.areas.flatMap(function read(a: AuditArea): [string, string][] {
      return a.children.length ? a.children.flatMap(read) : [[`${p.id}/${a.id}`, a.status]]
    })))
    left = leaves.filter((l) => l.area.rule && short({ status: status.get(l.id)! }))
    open = left.map((l) => l.area.rule!)
    const next = left.filter((l) => !stuck.has(l.id)).sort((a, b) => breadth(a.area.rule!) - breadth(b.area.rule!))[0]
    if (i === MOST_ADDED) break
    // Prerequisites go in after the choices, which may already cover them, but before electives fill what's left.
    if (waiting.length && (!next || breadth(next.area.rule!) > 1)) {
      from = ''
      prepare(find(waiting.shift()!)?.prereq)
      continue
    }
    if (!next) break
    const { rule, name, shared } = next.area
    from = next.id
    // The record has enough courses, but other areas are using them, so this one needs more of its own.
    const taken = !shared && rule!.type === 'courses_from' && !isShort(rule!)
    if (!(taken ? fill(rule as Extract<Rule, { type: 'courses_from' }>, name) : work(rule!, name))) stuck.add(next.id)
  }
  // A GPA depends on grades, which planning can't change.
  return { base, todo, gaps: left.filter((l) => !onlyGrades(l.area.rule!)).map((l) => l.area.name) }
}

/** A GPA, on its own or with a lower one that needs an advisor. */
const onlyGrades = (rule: Rule): boolean => rule.type === 'gpa' || ('of' in rule && rule.of.some(onlyGrades) && rule.of.every((r) => r.type === 'manual' || r.type === 'note' || onlyGrades(r)))

/** Narrow rules go first, so the courses they need can also count toward the wide ones. */
export function breadth(rule: Rule): number {
  if ('of' in rule) return Math.max(0, ...rule.of.map(breadth))
  if (rule.type === 'units') return rule.filter ? 5 : 6
  if (rule.type !== 'courses_from') return 0
  if (rule.filter.courses) return 1
  if (rule.filter.designations) return 3
  return rule.filter.subjects ? 2 : 4
}

function subjectsIn(rule: Rule): string[] {
  if ('of' in rule) return rule.of.flatMap(subjectsIn)
  if (rule.type === 'course') return [subjectOf(rule.course)]
  return rule.type === 'courses_from' || rule.type === 'units' ? [...(rule.filter?.subjects ?? []), ...(rule.filter?.courses ?? []).map(subjectOf)] : []
}

/** Whether a course would count toward a rule. */
export function wants(rule: Rule, a: Pick<Attempt, 'code' | 'credits' | 'designations'>): boolean {
  if ('of' in rule) return rule.of.some((r) => wants(r, a))
  if (rule.type === 'course') return rule.course === a.code
  return (rule.type === 'courses_from' || rule.type === 'units') && matches(a, rule.filter)
}

/** Three-credit courses, with one of four when that lands exactly. */
function sizes(n: number): number[] {
  const whole = Math.ceil(n)
  if (whole <= 0) return []
  return whole % 3 === 1 && whole > 3 ? [...Array<number>((whole - 4) / 3).fill(3), 4] : Array<number>(Math.ceil(whole / 3)).fill(3)
}

/** Most arrangements of co-op terms to try before moving to a heavier load. */
const TRIES = 60

function arrange(input: PlanInput, work: Work): Plan {
  const range = termRange(input.start, input.end)
  const pinned = input.pinnedCoop.filter((t) => range.includes(t))
  const wanted = Math.max(0, input.coops - pinned.length)
  const taught = range.filter((t) => (input.summers || !isSummer(t)) && !pinned.includes(t))
  const lastTaught = taught.at(-1) ?? input.start
  // SFU co-op can't be the last term, and applying takes the term before.
  const free = range.filter((t) => t > input.start && t < lastTaught && !pinned.includes(t) && !work.base.some((a) => isAhead(a, input.start) && a.term === t))
  const count = Math.min(wanted, free.length)
  const options = coopOptions(range, free, pinned, count, input.summers)

  const drafts = work.base.filter((a) => isAhead(a, input.start))
  const total = credits(work.todo) + credits(drafts)
  let fallback: Plan | undefined
  const load = input.load ?? NORMAL_LOAD
  // When nothing else fits, a course can go in a term it doesn't normally run in, and the screen says so beside it.
  const ways: [cap: number, besideCoop: boolean, inSeason: boolean][] = [[load, false, true], [load, true, true], ...(input.runs ? [[load, false, false], [load, true, false]] as [number, boolean, boolean][] : [])]
  for (const [w, [cap, besideCoop, inSeason]] of ways.entries()) {
    for (const [i, autoCoop] of options.slice(0, TRIES).entries()) {
      // Too soon to fit: the best arrangement at the highest load shows as much as possible.
      const last = w === ways.length - 1 && i === 0
      const coop = [...pinned, ...autoCoop]
      const study = taught.filter((t) => !autoCoop.includes(t))
      const room = study.length * cap + (besideCoop ? coop.length * (COOP_MAX_CREDITS - 1) : 0) + credits(drafts.filter((a) => !study.includes(a.term!)))
        // A term the student enrolled in past the limit takes nothing more, and its extra credits don't crowd the others.
        + sum(study.map((t) => Math.max(0, credits(drafts.filter((a) => a.term === t)) - cap)))
      if (total > room && !last) continue
      const plan = schedule(input, work, range, study, coop, cap, besideCoop, inSeason)
      const result = { ...plan, ok: plan.ok && count === wanted, autoCoop, study }
      if (result.ok) return result
      if (last) fallback = result
    }
  }
  return fallback!
}

/** Ways to place the co-op terms, best first: idle summers, work and study taking turns, evenly spread. */
function coopOptions(range: TermId[], free: TermId[], pinned: TermId[], count: number, summers: boolean): TermId[][] {
  if (!count) return [[]]
  const at = new Map(range.map((t, i) => [t, i]))
  const all: { terms: TermId[]; score: number }[] = []
  const pick = (from: number, chosen: TermId[]) => {
    if (chosen.length === count) {
      const spots = [...chosen, ...pinned].map((t) => at.get(t)!).sort((a, b) => a - b)
      const backToBack = spots.filter((s, i) => i > 0 && s - spots[i - 1]! === 1).length
      const usesStudy = summers ? 0 : chosen.filter((t) => !isSummer(t)).length
      const uneven = sum(spots.map((s, i) => Math.abs(s - ((i + 1) * range.length) / (spots.length + 1))))
      all.push({ terms: chosen, score: backToBack * 100 + usesStudy * 40 + uneven })
      return
    }
    for (let i = from; i <= free.length - (count - chosen.length); i++) pick(i + 1, [...chosen, free[i]!])
  }
  pick(0, [])
  return all.sort((a, b) => a.score - b.score).map((o) => o.terms)
}

function schedule(
  { find, ctx, runs }: PlanInput, { base, todo, gaps }: Work,
  range: TermId[], study: TermId[], coop: TermId[], cap: number, besideCoop: boolean, inSeason: boolean,
): Omit<Plan, 'autoCoop' | 'study'> {
  const same = (a: string, b: string) => a === b || ctx.sameAs?.[a] === b || ctx.sameAs?.[b] === a
  const needs = new Map(todo.map((c) => [c.code, coursesIn(find(c.code)?.prereq)]))
  /** How many terms a course and everything waiting on it take, one after another. */
  const chain = (code: string, seen: string[] = []): number =>
    1 + Math.max(0, ...todo.filter((c) => !seen.includes(c.code) && c.code !== code && needs.get(c.code)!.some((n) => same(n, code))).map((c) => chain(c.code, [...seen, code])))
  const length = new Map(todo.map((c) => [c.code, chain(c.code)]))
  // Mix the choices, so one term doesn't end up as all electives.
  const spread = new Map([...Map.groupBy(todo.filter((c) => c.slot), (c) => c.slot)].flatMap(([, all]) => all.map((c, i) => [c.code, (i + 0.5) / all.length] as const)))
  /** First and second year choices from a list or for one subject, then the rest mixed together. */
  const late = (c: Todo) => (levelOf(c.code) < 300 && !c.code.startsWith('ANY') ? 0 : levelOf(c.code) < 300 ? 1 : 2)

  // Courses others wait on go first, then named ones, then lower levels. That leaves time if a required course is full.
  let left = [...todo].sort((a, b) => length.get(b.code)! - length.get(a.code)! || Number(!!a.slot) - Number(!!b.slot)
    || (a.slot ? late(a) - late(b) || spread.get(a.code)! - spread.get(b.code)! : levelOf(a.code) - levelOf(b.code)))
  const placed: Todo[] = [...base]

  for (const term of range) {
    const isCoop = coop.includes(term)
    if (isCoop ? !besideCoop : !study.includes(term)) continue
    const mine = placed.filter((a) => isAhead(a, range[0]!) && a.term === term)
    if (isCoop && mine.length) continue
    let load = credits(mine)
    const ahead = study.filter((t) => t >= term)
    const later = placed.filter((a) => isAhead(a, range[0]!) && a.term && a.term > term && study.includes(a.term))
    const share = (credits(left) + credits(later) + load) / Math.max(1, ahead.length)
    const tight = share > cap - 3
    const most = isCoop ? COOP_MAX_CREDITS - 1 : cap
    const fits = (c: number) => load + c <= most && (isCoop ? load === 0 : tight ? load < share : load + c / 2 <= share)
    const urgent = (a: Attempt) => load + a.credits <= most && !(isCoop && load) && length.get(a.code)! >= ahead.length
    const ready = (a: Todo) => {
      if (inSeason && !a.slot && runs && !runs(a.code, term)) return false
      const rule = find(a.code)?.prereq
      return !rule || !short(evaluate(rule, { ...ctx, attempts: placed, term }))
    }

    for (let next; (next = left.find((a) => (urgent(a) || fits(a.credits)) && ready(a)));) {
      const pick = next
      placed.push({ ...pick, term })
      left = left.filter((a) => a !== pick)
      load += pick.credits
    }
  }

  const standIns = placed.filter((a) => a.slot)
  const out: Record<TermId, Slot[]> = {}
  const slot = (a: Todo): Slot => ({ area: a.slot!, credits: a.credits, code: a.code, from: a.from ?? '' })
  for (const a of standIns) (out[a.term!] ??= []).push(slot(a))
  return {
    ok: !left.length, slots: out, standIns, gaps,
    attempts: [...placed, ...left].filter((a) => !a.slot), slotsLeft: credits(left.filter((a) => a.slot)), unplaced: left.filter((a) => a.slot).map(slot),
  }
}
