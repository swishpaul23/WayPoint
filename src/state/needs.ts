import { creditsOf, programList } from '../data/catalog'
import { leavesOf, type Area, type Program } from '../engine/audit'
import { AUTO_OFF, stillNeeded, type Todo } from '../engine/autoplan'
import { credited } from '../engine/credit'
import { earnedCredits, levelOf, subjectOf } from '../engine/grades'
import { coursesIn } from '../engine/rules'
import type { Rule } from '../engine/types'
import { planInput, rulesOf, type Planned } from './planning'

export type Part = { name: string; need: number; done: number; /** Courses it stands for, when they're fixed. */ codes?: string[]; /** A few that would count, while it's unfinished. */ like?: string[] }
export type Needs = {
  /** A major or minor, in its own subject. */
  programs: (Part & { id: string })[]
  /** Everything else the degree needs, and what it's made of. */
  others: Part & { groups: { name: string; parts: Part[] }[] }
  need: number
  done: number
  /** Credits earned that nothing in the degree still asks for, like electives past the limit, or a course to retake. */
  extra: number
}

const ANY = 'Any courses you like'
const FREE = 'Free electives'
const PREREQUISITES = 'Prerequisites'

/**
 * What a degree takes, from one list: the plan for someone starting from nothing. The same list for this student's
 * finished courses says what's left, and the difference is what's done. So every row is counted the same way,
 * and a credit that fills nothing never makes the degree look bigger. Courses under way count once they're finished.
 */
export function needsOf(s: Planned): Needs | null {
  const kinds = new Map(programList().map((p) => [p.code, p]))
  const input = (attempts: Planned['attempts'], transferCredits: number) =>
    planInput({ ...s, attempts, coop: {}, overrides: {}, auto: AUTO_OFF, profile: { ...s.profile, transferCredits } })
  const finished = s.attempts.filter((a) => a.state === 'completed')
  const start = input([], 0)
  const mine = start.programs.filter((p) => ['major', 'minor'].includes(kinds.get(p.id)?.kind ?? ''))
  if (!mine.length) return null

  const owners = mine.map((p) => ({ id: p.id, name: p.name, owns: ownedBy(p, start.programs.filter((c) => kinds.get(c.id)?.parent === p.id)) }))
  const leaf = new Map<string, { program: Program; area: Area }>(start.programs.flatMap((p) => leavesOf(p.areas).map((a) => [`${p.id}/${a.id}`, { program: p, area: a }] as const)))
  const least = Math.max(0, ...[...leaf.values()].map(({ area: { rule } }) => (rule?.type === 'units' && !rule.filter ? (rule.min ?? 0) : 0)))
  const totals = (todo: Todo[], earned: number) => {
    /** Credits lost by counting a requirement as a smaller course than the one the list picked. */
    let lost = 0
    const own = new Map<string, number>()
    const rest = new Map<string, { group: string; name: string; credits: number; codes: string[]; like: string[] }>()
    for (const t of todo) {
      const at = leaf.get(t.from ?? '')
      // "BUS 232, ECON 233 or STAT 270" is a business requirement, whichever of them the list happened to pick.
      const instead = t.slot && at ? options(at.area.rule).filter((c) => levelOf(c) < 300).map((code) => ({ ...t, code, credits: creditsOf(code) })) : []
      const match = [t, ...instead].flatMap((x) => { const o = owners.find((o) => o.owns(x)); return o ? [{ o, credits: x.credits }] : [] })[0]
      if (match) {
        own.set(match.o.id, (own.get(match.o.id) ?? 0) + match.credits)
        lost += t.credits - match.credits
        continue
      }
      const free = at && at.area.rule?.type === 'units'
      const group = !at ? PREREQUISITES : free ? ANY : at.program.name
      const name = !at ? PREREQUISITES : free ? (at.area.rule?.type === 'units' && at.area.rule.filter?.level_min ? 'Upper division electives' : FREE) : at.area.name
      const key = `${group}/${name}`
      const row = rest.get(key) ?? { group, name, credits: 0, codes: [], like: at && !free ? options(at.area.rule) : [] }
      row.credits += t.credits
      if (!at) row.codes.push(t.slot ?? t.code)
      rest.set(key, row)
    }
    // Electives make up for them, unless the degree is already past its minimum.
    const short = Math.min(lost, least - earned - todo.reduce((n, t) => n + t.credits, -lost))
    if (short > 0) {
      const free = rest.get(`${ANY}/${FREE}`) ?? { group: ANY, name: FREE, credits: 0, codes: [], like: [] }
      rest.set(`${ANY}/${FREE}`, { ...free, credits: free.credits + short })
    }
    return { own, rest }
  }
  const earned = earnedCredits(credited(rulesOf({ ...s, attempts: finished })).attempts) + (s.profile.transferCredits ?? 0)
  const all = totals(stillNeeded(start), 0)
  const left = totals(stillNeeded(input(finished, s.profile.transferCredits ?? 0)), earned)
  const part = (name: string, whole = 0, open = 0): Part => ({ name, need: Math.max(whole, open), done: Math.max(0, whole - open) })

  const programs = owners.map((o) => ({ id: o.id, ...part(o.name, all.own.get(o.id), left.own.get(o.id)) }))
  const have = new Set(finished.map((a) => a.code))
  const groups = new Map<string, Part[]>()
  for (const key of new Set([...all.rest.keys(), ...left.rest.keys()])) {
    const [whole, open] = [all.rest.get(key), left.rest.get(key)]
    const { group, name } = (whole ?? open)!
    const codes = [...new Set([...(whole?.codes ?? []), ...(open?.codes ?? [])])].sort()
    groups.set(group, [...(groups.get(group) ?? []), { ...part(name, whole?.credits, open?.credits), ...(codes.length && { codes }), ...(open?.like.length && { like: open.like.filter((c) => !have.has(c)).slice(0, 3) }) }])
  }
  const order = (g: string) => (g === ANY ? 2 : g === PREREQUISITES ? 1 : 0)
  const listed = [...groups].map(([name, parts]) => ({ name, parts })).sort((a, b) => order(a.name) - order(b.name))
  const add = (ps: Part[]) => ps.reduce((n, p) => ({ need: n.need + p.need, done: n.done + p.done }), { need: 0, done: 0 })
  const others = { name: 'Electives and others', ...add(listed.flatMap((g) => g.parts)), groups: listed }
  const { need, done } = add([...programs, others])
  return { programs, others, need, done, extra: Math.max(0, earned - done) }
}

/** Courses a rule lists by name. */
const options = (rule?: Rule): string[] =>
  !rule ? [] : 'of' in rule ? rule.of.flatMap(options) : rule.type === 'course' ? [rule.course] : rule.type === 'courses_from' ? (rule.filter.courses ?? []) : []

/**
 * Whether something a degree takes belongs to a program's own subject: upper division in it, or a lower division course it names.
 * A program that mixes many subjects, like Biology, owns everything its rules ask for instead.
 */
function ownedBy(program: Program, inside: Program[]): (t: Todo) => boolean {
  const leaves = leavesOf(program.areas)
  const subjects = new Set(leaves.filter((a) => !a.shared && a.credits).flatMap((a) => a.filter?.subjects ?? (a.filter?.courses ?? []).map(subjectOf)))
  const ids = [program, ...inside].map((p) => `${p.id}/`)
  const from = (t: Todo) => ids.some((id) => t.from?.startsWith(id))
  if (!subjects.size) return from
  const named = new Set(leaves.flatMap((a) => coursesIn(a.rule)))
  return (t) => subjects.has(subjectOf(t.code)) && (levelOf(t.code) >= 300 || named.has(t.code) || from(t))
}
