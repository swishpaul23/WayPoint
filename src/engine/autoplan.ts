import { auditAll, leavesOf, type AuditArea, type Program } from './audit'
import { failed, levelOf } from './grades'
import { attemptsOf, COOP_MAX_CREDITS, coursesIn, evaluate, statusOf, type Context } from './rules'
import { termRange } from './terms'
import type { Attempt, Course, Grade, Rule, TermId } from './types'

export type AutoSettings = { on: boolean; summers: boolean; coops: number }
export const AUTO_OFF: AutoSettings = { on: false, summers: false, coops: 0 }
export const MAX_COOPS = 5

// SFU Calendar, Spring 2027: 15 units a term is recommended, 18 is the most, 9 is full time.
export const NORMAL_LOAD = 15
export const MAX_LOAD = 18
export const FULL_TIME = 9

/** Credits the student still has to choose a course for. */
export type Slot = { area: string; credits: number }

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
  degreeCredits: number
}

export type Plan = {
  /** Everything fits by the end term. */
  ok: boolean
  /** Some term needs more than the recommended load. */
  heavy: boolean
  /** The record with every draft placed. A draft without a term did not fit. */
  attempts: Attempt[]
  slots: Record<TermId, Slot[]>
  autoCoop: TermId[]
  /** Open credits that did not fit. */
  slotsLeft: number
  /** Terms with classes that aren't co-op. */
  study: TermId[]
}

export type Choice = { term: TermId; fit: 'ok' | 'heavy' | 'too_soon' }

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

/** Which terms the student could graduate in, given everything else they chose. */
export function graduationChoices(input: PlanInput, terms: TermId[]): Choice[] {
  return terms.filter((t) => input.summers || !isSummer(t)).map((term) => {
    const plan = autoPlan({ ...input, end: term })
    return { term, fit: !plan.ok ? 'too_soon' : plan.heavy ? 'heavy' : 'ok' }
  })
}

type Work = { base: Attempt[]; courses: Attempt[]; slots: Slot[] }

/** Splits the degree into what is settled, courses still to place, and credits still to choose. */
function workLeft({ programs, find, ctx, overrides, start, end, degreeCredits }: PlanInput): Work {
  const isPinned = (a: Attempt) => a.term !== null && a.term >= start && a.term <= end
  const base = ctx.attempts.filter((a) => a.state !== 'draft' || isPinned(a))
  const courses = ctx.attempts.filter((a) => a.state === 'draft' && !isPinned(a)).map((a) => ({ ...a, term: null }))
  const now = (): Context => ({ ...ctx, attempts: [...base, ...courses] })

  const add = (code: string, min: Grade = 'C-') => {
    if (attemptsOf(code, now()).some((a) => statusOf(a, min) !== 'low_grade')) return
    const course = find(code)
    courses.push({ code, title: course?.title ?? code, credits: course?.credits ?? 3, term: null, state: 'draft' })
    satisfy(course?.prereq)
  }
  const satisfy = (rule?: Rule) => {
    if (!rule || !short(evaluate(rule, now()))) return
    if (rule.type === 'course') add(rule.course, rule.min_grade ?? 'D')
    else if (rule.type === 'all') rule.of.forEach(satisfy)
    else if (rule.type === 'any' || rule.type === 'n_of') {
      const cost = (r: Rule) => (short(evaluate(r, now())) ? coursesIn(r).length || Infinity : 0)
      const picks = rule.of.map((r) => ({ r, cost: cost(r) })).sort((a, b) => a.cost - b.cost)
      picks.slice(0, rule.type === 'n_of' ? rule.n : 1).forEach((p) => satisfy(p.r))
    }
  }
  for (const a of [...courses, ...base.filter((b) => b.state === 'draft')]) satisfy(find(a.code)?.prereq)
  for (const area of programs.flatMap((p) => leavesOf(p.areas)))
    for (const code of area.required ?? []) add(code, area.minGrade ?? 'D')

  return { base, courses, slots: openSlots(programs, now(), overrides, degreeCredits) }
}

function openSlots(programs: Program[], ctx: Context, overrides: Record<string, string>, degreeCredits: number): Slot[] {
  const retaking = (code: string) => ctx.attempts.some((a) => a.code === code && a.state !== 'completed')
  const audited = auditAll(programs, ctx, overrides)
  const open = programs.flatMap((program, i) => {
    const rest = leavesOf(program.areas).find((l) => l.takesRest)?.id
    const read = (a: AuditArea, parent = ''): { area: string; credits: number; rest: boolean }[] => {
      if (a.children.length) return a.children.flatMap((c) => read(c, `${a.name}: `))
      const have = credits(a.courses.filter((c) => c.status !== 'low_grade' || retaking(c.code)))
      return [{ area: `${i ? `${program.name}: ` : ''}${parent}${a.name}`, credits: Math.max(0, a.need - have), rest: !i && a.id === rest }]
    }
    return audited[i]!.areas.flatMap((a) => read(a))
  })

  const kept = new Map(ctx.attempts.filter((a) => !a.grade || !failed(a.grade)).map((a) => [a.code, a.credits]))
  const transfer = ctx.transferCredits ?? 0
  const remaining = Math.max(0, degreeCredits - transfer - sum([...kept.values()]))
  const named = open.filter((o) => !o.rest && o.credits > 0)
  // Electives make up whatever the named areas don't. The transcript doesn't say which areas transfer
  // credits meet, so they come off electives first and then off the other open areas.
  let extra = Math.min(transfer, Math.max(0, credits(named) - remaining))
  for (const o of named) {
    const cut = Math.min(extra, o.credits)
    o.credits -= cut
    extra -= cut
  }
  const areas = [...named, { area: open.find((o) => o.rest)?.area ?? 'Electives', credits: Math.max(0, remaining - credits(named)) }]

  // Mix the areas, so one term doesn't end up as all electives.
  return areas
    .flatMap(({ area, credits: n }) => sizes(n).map((c, i, all) => ({ area, credits: c, at: (i + 0.5) / all.length })))
    .sort((a, b) => a.at - b.at)
    .map(({ area, credits: c }) => ({ area, credits: c }))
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
  const free = range.filter((t) => t > input.start && t < lastTaught && !pinned.includes(t) && !work.base.some((a) => a.state === 'draft' && a.term === t))
  const count = Math.min(wanted, free.length)
  const options = coopOptions(range, free, pinned, count, input.summers)

  const drafts = work.base.filter((a) => a.state === 'draft')
  const total = credits(work.courses) + credits(work.slots) + credits(drafts)
  let fallback: Plan | undefined
  for (const [cap, besideCoop] of [[NORMAL_LOAD, false], [NORMAL_LOAD, true], [MAX_LOAD, true]] as const) {
    for (const [i, autoCoop] of options.slice(0, TRIES).entries()) {
      // Too soon to fit: the best arrangement at the highest load shows as much as possible.
      const last = cap === MAX_LOAD && i === 0
      const coop = [...pinned, ...autoCoop]
      const study = taught.filter((t) => !autoCoop.includes(t))
      const room = study.length * cap + (besideCoop ? coop.length * (COOP_MAX_CREDITS - 1) : 0) + credits(drafts.filter((a) => !study.includes(a.term!)))
      if (total > room && !last) continue
      const plan = schedule(input, work, range, study, coop, cap, besideCoop)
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
  { find, ctx }: PlanInput, { base, courses, slots }: Work,
  range: TermId[], study: TermId[], coop: TermId[], cap: number, besideCoop: boolean,
): Omit<Plan, 'autoCoop' | 'study'> {
  const same = (a: string, b: string) => a === b || ctx.sameAs?.[a] === b || ctx.sameAs?.[b] === a
  const needs = new Map(courses.map((c) => [c.code, coursesIn(find(c.code)?.prereq)]))
  /** How many terms a course and everything waiting on it take, one after another. */
  const chain = (code: string, seen: string[] = []): number =>
    1 + Math.max(0, ...courses.filter((c) => !seen.includes(c.code) && c.code !== code && needs.get(c.code)!.some((n) => same(n, code))).map((c) => chain(c.code, [...seen, code])))
  const length = new Map(courses.map((c) => [c.code, chain(c.code)]))

  // Courses others wait on go first, then lower levels. That leaves time if a required course is full.
  let left = [...courses].sort((a, b) => length.get(b.code)! - length.get(a.code)! || levelOf(a.code) - levelOf(b.code))
  const open = [...slots]
  const placed: Attempt[] = [...base]
  const out: Record<TermId, Slot[]> = {}
  let heaviest = 0

  for (const term of range) {
    const isCoop = coop.includes(term)
    if (isCoop ? !besideCoop : !study.includes(term)) continue
    const mine = placed.filter((a) => a.state === 'draft' && a.term === term)
    if (isCoop && mine.length) continue
    let load = credits(mine)
    const ahead = study.filter((t) => t >= term)
    const later = placed.filter((a) => a.state === 'draft' && a.term && a.term > term && study.includes(a.term))
    const share = (credits(left) + credits(open) + credits(later) + load) / Math.max(1, ahead.length)
    const tight = share > cap - 3
    const most = isCoop ? COOP_MAX_CREDITS - 1 : cap
    const wants = (c: number) => load + c <= most && (isCoop ? load === 0 : tight ? load < share : load + c / 2 <= share)
    const urgent = (a: Attempt) => load + a.credits <= most && !(isCoop && load) && length.get(a.code)! >= ahead.length
    const ready = (a: Attempt) => {
      const rule = find(a.code)?.prereq
      return !rule || !short(evaluate(rule, { ...ctx, attempts: placed, term }))
    }

    for (let next; (next = left.find((a) => (urgent(a) || wants(a.credits)) && ready(a)));) {
      const pick = next
      placed.push({ ...pick, term })
      left = left.filter((a) => a !== pick)
      load += pick.credits
    }
    for (let i; (i = open.findIndex((s) => wants(s.credits))) >= 0;) {
      const [slot] = open.splice(i, 1)
      ;(out[term] ??= []).push(slot!)
      load += slot!.credits
    }
    if (!isCoop) heaviest = Math.max(heaviest, load)
  }

  return {
    ok: !left.length && !open.length, heavy: heaviest > NORMAL_LOAD,
    attempts: [...placed, ...left], slots: out, slotsLeft: credits(open),
  }
}
