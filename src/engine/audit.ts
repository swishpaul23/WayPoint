import { beats, failed, levelOf, matches } from './grades'
import { credited } from './credit'
import { place, type Goal, type Item } from './place'
import { attemptsOf, evaluate, minGradeIn, rank, statusOf, type Context } from './rules'
import type { Attempt, Filter, Grade, Mark, Reason, Rule, Status } from './types'

export type Area = {
  id: string
  name: string
  /** Set on a leaf area. Parents add up their children. */
  credits?: number
  filter?: Filter
  /** Accepts whatever the other areas in its program do not. */
  takesRest?: boolean
  /** Only looks at courses, so they can count somewhere else too. Writing and quantitative credit, for example. */
  shared?: boolean
  minGrade?: Grade
  /** Courses the student must take, shown even when missing. */
  required?: string[]
  /** Checks beyond the credit count. The area isn't done until this is met too. */
  rule?: Rule
  children?: Area[]
}

export type Program = {
  id: string; name: string; short: string; calendarTerm: string; areas: Area[]
  /** University-wide rules, which don't compete with a major or minor for courses. */
  overlay?: boolean
  /** Set when the student's own calendar is older than any we have. Nothing here can be called done, and this says why. */
  tooOld?: string
  /** Later versions that could be the student's instead, when we don't know when they declared it. */
  maybe?: Program[]
}

export type AuditCourse = { code: string; title?: string; credits: number; status: Status; grade?: Grade | Mark
  /** What's wrong with it, when a rule says so. */
  note?: string }

export type AuditArea = {
  id: string
  name: string
  /** Units only. An area can have them all and still not be done, so check `status`. */
  need: number
  done: number
  status: Status
  courses: AuditCourse[]
  minGrade?: Grade
  reasons: Reason[]
  children: AuditArea[]
  /** Ids of the programs that meet it. Set when it's about declaring one, like a concentration, and not about courses. */
  declares?: string[]
}

export type AuditProgram = { id: string; name: string; calendarTerm: string; need: number; done: number; status: Status; areas: AuditArea[] }

export const leavesOf = (areas: Area[]): Area[] => areas.flatMap((a) => (a.children ? leavesOf(a.children) : [a]))

const ORDER: Status[] = ['met', 'in_progress', 'planned', 'low_grade', 'needs_advisor', 'missing']
const weakest = (all: Status[]) => all.reduce<Status>((w, s) => (rank(s) < rank(w) ? s : w), 'met')

export const audit = (program: Program, ctx: Context, overrides: Record<string, string> = {}): AuditProgram =>
  auditAll([program], ctx, overrides)[0]!

/** One attempt for each course: the finished one with the best grade, else the one under way. */
function latestOf(attempts: Attempt[]): Attempt[] {
  const latest = new Map<string, Attempt>()
  const weight = { completed: 2, enrolled: 1, draft: 0 }
  for (const a of attempts) {
    if (a.grade && failed(a.grade)) continue
    const seen = latest.get(a.code)
    const better = !seen || weight[a.state] > weight[seen.state] ||
      (a.grade && seen.grade && beats(a.grade, seen.grade) >= 0)
    if (better) latest.set(a.code, a)
  }
  return [...latest.values()]
}

const sameCourse = (a: string, b: string, { sameAs }: Context) => a === b || sameAs?.[a] === b || sameAs?.[b] === a

type Leaf = { program: Program; area: Area }

/**
 * Splits the student's courses between the areas of all their programs, finishing as many areas as it can.
 * `overrides` maps "programId:course" to the area the student chose instead.
 * A lower division course can count in every program. An upper division one counts in a single
 * major or minor, though it can still be an elective in the other (SFU Calendar, Credentials Offered).
 */
export function auditAll(programs: Program[], record: Context, overrides: Record<string, string> = {}): AuditProgram[] {
  const mine = auditOnce(programs, record, overrides)
  return mine.map((result, i) => (programs[i]!.maybe ?? []).reduce((r, other) =>
    differ(r, auditOnce(programs.map((p, k) => (k === i ? other : p)), record, overrides)[i]!), result))
}

const onTrack = (s: Status) => rank(s) >= rank('planned')

/** Where two versions of a program disagree about an area, neither answer is safe to show, so it says to ask. */
function differ(mine: AuditProgram, other: AuditProgram): AuditProgram {
  const theirs = new Map(other.areas.flatMap(function leaves(a): [string, Status][] { return a.children.length ? a.children.flatMap(leaves) : [[a.id, a.status]] }))
  const text = 'SFU changed this, and the answer depends on when you declared. Set the term in Profile, or ask an advisor'
  const read = (a: AuditArea): AuditArea => {
    if (a.children.length) {
      const children = a.children.map(read)
      return { ...a, children, status: weakest(children.map((c) => c.status)) }
    }
    const status = theirs.get(a.id)
    if (status === undefined || status === a.status || (onTrack(status) === onTrack(a.status) && !onTrack(status))) return a
    if (onTrack(status) && onTrack(a.status)) return rank(status) < rank(a.status) ? { ...a, status } : a
    return { ...a, status: 'needs_advisor', reasons: a.reasons.some((r) => r.text === text) ? a.reasons : [...a.reasons, { status: 'needs_advisor', text }] }
  }
  const areas = mine.areas.map(read)
  return { ...mine, areas, status: weakest(areas.map((a) => a.status)) }
}

function auditOnce(programs: Program[], record: Context, overrides: Record<string, string>): AuditProgram[] {
  const ctx = credited(record)
  const leaves: Leaf[] = programs.flatMap((program) => leavesOf(program.areas).map((area) => ({ program, area })))
  const holds: Attempt[][] = leaves.map(() => [])
  /** Where each course went, so another area can say why it doesn't have it. */
  const usedBy = new Map<string, Set<number>>()
  const requires = (l: Leaf, code: string) => l.area.required?.some((r) => sameCourse(r, code, ctx)) ?? false

  const items: Item[] = []
  /** `wanted` lists every program that could have used it. */
  const placing: { a: Attempt; pinned: boolean; wanted: Program[] }[] = []
  const add = (a: Attempt, options: number[], pinned: boolean, wanted: Program[] = []) => {
    placing.push({ a, pinned, wanted })
    items.push({
      options,
      gain: (i) => {
        const status = statusOf(a, leaves[i]!.area.minGrade)
        return { done: status === 'met' ? a.credits : 0, staged: ['met', 'in_progress', 'planned'].includes(status) ? a.credits : 0 }
      },
      key: options.some((i) => leaves[i]!.area.rule || leaves[i]!.area.required) ? a.code
        : [options, a.credits, options.map((i) => statusOf(a, leaves[i]!.area.minGrade))].join('|'),
    })
  }

  for (const a of latestOf(ctx.attempts)) {
    leaves.forEach((l, i) => { if (l.area.shared && l.area.filter && matches(a, l.area.filter)) holds[i]!.push(a) })
    const contested: { options: number[]; pinned: boolean }[] = []
    for (const program of programs) {
      const own = leaves.flatMap((l, i) => (l.program === program && !l.area.shared ? [i] : []))
      const pin = own.find((i) => leaves[i]!.area.id === overrides[`${program.id}:${a.code}`])
      const must = own.filter((i) => requires(leaves[i]!, a.code))
      const fits = own.filter((i) => leaves[i]!.area.filter && matches(a, leaves[i]!.area.filter))
      const rest = own.filter((i) => leaves[i]!.area.takesRest).slice(0, 1)
      const named = pin !== undefined ? [pin] : must.length ? must : fits
      const options = named.length ? named : rest
      if (!options.length) continue
      if (program.overlay || levelOf(a.code) < 300 || options.every((i) => leaves[i]!.area.takesRest)) add(a, options, pin !== undefined)
      else contested.push({ options, pinned: pin !== undefined })
    }
    if (contested.length) {
      const pinned = contested.find((c) => c.pinned)
      add(a, pinned?.options ?? contested.flatMap((c) => c.options), !!pinned, contested.map((c) => leaves[c.options[0]!]!.program))
    }
  }

  /** The record as one area may read it: without courses another area has used. */
  const seenBy = (i: number, mine: Attempt[], elsewhere: Set<string>): Context =>
    leaves[i]!.area.shared ? ctx : { ...ctx, attempts: ctx.attempts.filter((a) => !elsewhere.has(a.code) || mine.some((m) => m.code === a.code)) }

  const goals: Goal[] = leaves.map(({ area }, i) => {
    const mayUse = new Set(items.flatMap((item, k) => (item.options.includes(i) ? [placing[k]!.a.code] : [])))
    return {
      need: area.credits ?? 0,
      judge: (held) => {
        const mine = held.map((k) => placing[k]!.a)
        const elsewhere = new Set([...mayUse].filter((c) => !mine.some((m) => m.code === c)))
        const { status } = readLeaf(area, mine, seenBy(i, mine, elsewhere))
        return { met: status === 'met', onTrack: rank(status) >= rank('planned') }
      },
    }
  })

  const { chosen, unsure } = place(items, goals)
  chosen.forEach((i, k) => holds[i]!.push(placing[k]!.a))
  freeSpares()

  holds.forEach((as, i) => as.forEach((a) => {
    if (leaves[i]!.area.shared) return
    if (!usedBy.has(a.code)) usedBy.set(a.code, new Set())
    usedBy.get(a.code)!.add(i)
  }))

  /** Moves courses a finished area doesn't need to the program's electives. Upper division ones go there for the other program too. */
  function freeSpares() {
    placing.forEach(({ a, pinned }, k) => {
      const from = chosen[k]!
      const { area, program } = leaves[from]!
      if (pinned || area.takesRest || requires(leaves[from]!, a.code)) return
      const without = holds[from]!.filter((x) => x !== a)
      const to = leaves.findIndex((l) => l.program === program && l.area.takesRest)
      // Finished both with and without it, so dropping a low grade can't lift an area's GPA into passing.
      if (to < 0 || !goals[from]!.judge(indexes(from)).met || !goals[from]!.judge(indexes(from, k)).met) return
      holds[from] = without
      holds[to]!.push(a)
      chosen[k] = to
    })
    // The program that didn't get an upper division course can still count it as an elective.
    placing.forEach(({ a, wanted }, k) => {
      for (const program of wanted) {
        if (leaves[chosen[k]!]!.program === program) continue
        const rest = leaves.findIndex((l) => l.program === program && l.area.takesRest)
        if (rest >= 0) holds[rest]!.push(a)
      }
    })
  }
  function indexes(area: number, except?: number) {
    return chosen.flatMap((c, k) => (c === area && k !== except ? [k] : []))
  }

  /** Whether a course used in one area is spent as far as another is concerned. */
  const blocks = (user: number, other: number, code: string) => {
    const [u, o] = [leaves[user]!, leaves[other]!]
    if (u.program === o.program) return !u.area.shared
    return levelOf(code) >= 300 && !u.area.takesRest && !u.program.overlay && !o.program.overlay
  }

  /** A required course that counts somewhere else instead, and where. */
  const takenBy = (i: number, code: string): Leaf | undefined => {
    const other = [...usedBy].filter(([used]) => sameCourse(used, code, ctx)).flatMap(([, by]) => [...by])
      .find((u) => u !== i && blocks(u, i, code))
    return other === undefined ? undefined : leaves[other]
  }

  const results = leaves.map((l, i) => {
    const mine = holds[i]!
    const elsewhere = new Set([...usedBy].filter(([code, by]) => !by.has(i) && [...by].some((u) => blocks(u, i, code))).map(([code]) => code))
    const read = readLeaf(l.area, mine, seenBy(i, mine, elsewhere), (code) => {
      const other = takenBy(i, code)
      return other && (other.program === l.program ? other.area.name : `your ${other.program.name}`)
    })
    if (l.program.tooOld && read.status === 'met')
      return { ...read, status: 'needs_advisor' as Status, reasons: [...read.reasons, { status: 'needs_advisor' as Status, text: l.program.tooOld }] }
    return unsure.has(i) && read.status === 'missing'
      ? { ...read, status: 'needs_advisor' as Status, reasons: [...read.reasons, { status: 'needs_advisor' as Status, text: 'Your courses can be split in too many ways to check them all' }] }
      : read
  })

  return programs.map((program) => {
    const build = (area: Area): AuditArea => {
      if (!area.children) return results[leaves.findIndex((l) => l.program === program && l.area === area)]!
      const children = area.children.map(build)
      return {
        id: area.id, name: area.name, courses: [], reasons: [], children, status: weakest(children.map((c) => c.status)),
        need: sum(children.map((c) => c.need)), done: sum(children.map((c) => c.done)),
      }
    }
    const areas = program.areas.map(build)
    return {
      id: program.id, name: program.name, calendarTerm: program.calendarTerm, areas, status: weakest(areas.map((a) => a.status)),
      need: sum(areas.map((a) => a.need)), done: sum(areas.map((a) => a.done)),
    }
  })
}

/** What one area looks like with exactly these courses in it. */
function readLeaf(area: Area, mine: Attempt[], ctx: Context, takenBy?: (code: string) => string | undefined): AuditArea {
  const reasons: Reason[] = []
  const courses: AuditCourse[] = needed(area, mine, ctx).map((a) => ({
    code: a.code, title: a.title, credits: a.credits, grade: a.grade, status: statusOf(a, area.minGrade),
  }))
  for (const code of area.required ?? []) {
    if (courses.some((c) => sameCourse(c.code, code, ctx))) continue
    const other = takenBy?.(code)
    const tried = attemptsOf(code, ctx)
    const failedTry = tried.find((a) => a.grade && failed(a.grade))
    if (other) {
      courses.push({ code, credits: 0, status: 'needs_advisor' })
      reasons.push({ status: 'needs_advisor', course: code, text: `${code} already counts toward ${other}. Ask what can take its place here` })
    } else if (failedTry) courses.push({ code, title: failedTry.title, credits: 0, status: 'low_grade', grade: failedTry.grade })
    else courses.push({ code, credits: 0, status: 'missing' })
  }
  const rule = area.rule && evaluate(area.rule, ctx)
  if (area.shared && area.rule) named(area.rule, courses, ctx)
  courses.sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status))

  const need = area.credits ?? 0
  const have = (...as: Status[]) => sum(courses.filter((c) => as.includes(c.status)).map((c) => c.credits))
  const units: Status = have('met') >= need ? 'met'
    : have('met', 'in_progress') >= need ? 'in_progress'
      : have('met', 'in_progress', 'planned') >= need ? 'planned'
        : have('met', 'in_progress', 'planned', 'needs_advisor') >= need ? 'needs_advisor'
          : courses.some((c) => c.status === 'low_grade') ? 'low_grade' : 'missing'
  const required = courses.filter((c) => area.required?.some((r) => sameCourse(r, c.code, ctx))).map((c) => c.status)
  return {
    id: area.id, name: area.name, need, done: Math.min(need, have('met')), courses, children: [], minGrade: area.minGrade,
    ...(area.rule?.type === 'program' && area.rule.programs && { declares: area.rule.programs }),
    status: weakest([units, ...required, ...(rule ? [rule.status] : [])]),
    // A course's own row already says it's missing or what grade it needs.
    reasons: [...reasons, ...(rule?.reasons ?? [])].filter((r) => !area.shared || !r.course || !courses.some((c) => c.code === r.course)),
  }
}

/**
 * Leaves out courses a shared area would be just as done without. With BUS 232 finished, a planned STAT 270
 * isn't for the statistics requirement. Finished courses always stay, except one with a grade too low to count.
 */
function needed(area: Area, mine: Attempt[], ctx: Context): Attempt[] {
  const { rule } = area
  if (!area.shared || !rule) return mine
  const status = evaluate(rule, ctx).status
  if (!['met', 'in_progress', 'planned'].includes(status)) return mine
  const spare = (a: Attempt) => statusOf(a, minGradeIn(rule, a)) !== 'met' && statusOf(a, minGradeIn(rule, a)) !== 'needs_advisor'
  const order: Status[] = ['low_grade', 'planned', 'in_progress']
  let rest = ctx
  const gone = new Set<Attempt>()
  for (const a of mine.filter(spare).sort((x, y) => order.indexOf(statusOf(x, minGradeIn(rule, x))) - order.indexOf(statusOf(y, minGradeIn(rule, y))))) {
    const without = { ...rest, attempts: rest.attempts.filter((x) => x.code !== a.code) }
    if (evaluate(rule, without).status !== status) continue
    rest = without
    gone.add(a)
  }
  return mine.filter((a) => !gone.has(a))
}

/** Gives every course a rule insists on its own row, with that course's own minimum grade. */
function named(rule: Rule, courses: AuditCourse[], ctx: Context) {
  if (rule.type === 'all') return rule.of.forEach((r) => named(r, courses, ctx))
  if (rule.type !== 'course') return
  const { status, reasons } = evaluate(rule, ctx)
  const row = courses.find((c) => sameCourse(c.code, rule.course, ctx))
  const note = status === 'low_grade' || status === 'needs_advisor' ? reasons[0]?.text : undefined
  if (row) Object.assign(row, { status, ...(note && { note }) })
  else courses.push({ code: rule.course, credits: 0, status, ...(note && { note }) })
}

/** Areas done, out of all of them. Most real requirements aren't a number of credits. */
export function tally(areas: AuditArea[]): { done: number; total: number } {
  const all = areas.flatMap(function leaves(a): AuditArea[] { return a.children.length ? a.children.flatMap(leaves) : [a] })
  return { done: all.filter((a) => a.status === 'met').length, total: all.length }
}

/** Has all its credits, yet isn't done. Screens must say so, or the full count reads as finished. */
export const unfinished = (a: AuditArea) => a.need > 0 && a.done >= a.need && a.status !== 'met'

/** Credits in an area that no current, planned or required course covers yet. */
export const stillToChoose = (a: AuditArea, creditsOf: (code: string) => number) =>
  Math.max(0, a.need - sum(a.courses.filter((c) => c.status !== 'low_grade').map((c) => c.credits || creditsOf(c.code))))

const sum = (ns: number[]) => ns.reduce((a, b) => a + b, 0)
