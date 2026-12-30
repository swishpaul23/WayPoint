import { matches, meetsGrade } from './grades'
import { attemptsOf, evaluate, type Context } from './rules'
import type { Attempt, Filter, Grade, Reason, Rule, Status } from './types'

export type Area = {
  id: string
  name: string
  /** Set on a leaf area. Parents add up their children. */
  credits?: number
  filter?: Filter
  /** Accepts whatever the other areas in its program do not. */
  takesRest?: boolean
  minGrade?: Grade
  /** Courses the student must take, shown even when missing. */
  required?: string[]
  /** Checks beyond the credit count. */
  rule?: Rule
  children?: Area[]
}

export type Program = { id: string; name: string; short: string; calendarTerm: string; areas: Area[] }

export type AuditCourse = { code: string; title?: string; credits: number; status: Status; grade?: Grade }

export type AuditArea = {
  id: string
  name: string
  need: number
  done: number
  courses: AuditCourse[]
  minGrade?: Grade
  reasons: Reason[]
  children: AuditArea[]
}

export type AuditProgram = { id: string; name: string; calendarTerm: string; need: number; done: number; areas: AuditArea[] }

export const leavesOf = (areas: Area[]): Area[] => areas.flatMap((a) => (a.children ? leavesOf(a.children) : [a]))

const ORDER: Status[] = ['met', 'in_progress', 'planned', 'low_grade', 'needs_advisor', 'missing']

/**
 * Puts each course in the first area of the program that accepts it.
 * `overrides` maps "programId:course" to the area the student chose instead.
 * Programs are checked separately, so one course can count in both a major and a minor.
 */
export function audit(program: Program, ctx: Context, overrides: Record<string, string> = {}): AuditProgram {
  const leaves = leavesOf(program.areas)
  const byArea = new Map<string, Attempt[]>(leaves.map((l) => [l.id, []]))

  const latest = new Map<string, Attempt>()
  const weight = { completed: 2, enrolled: 1, draft: 0 }
  for (const a of ctx.attempts) {
    if (a.grade === 'F') continue
    const seen = latest.get(a.code)
    const better = !seen || weight[a.state] > weight[seen.state] ||
      (a.grade && seen.grade && meetsGrade(a.grade, seen.grade))
    if (better) latest.set(a.code, a)
  }

  for (const a of latest.values()) {
    const chosen = overrides[`${program.id}:${a.code}`]
    const area = leaves.find((l) => l.id === chosen)
      ?? leaves.find((l) => l.required?.includes(a.code) || (l.filter && matches(a.code, l.filter)))
      ?? leaves.find((l) => l.takesRest)
    if (area) byArea.get(area.id)!.push(a)
  }

  const read = (area: Area): AuditArea => {
    if (area.children) {
      const children = area.children.map(read)
      return {
        id: area.id, name: area.name, courses: [], reasons: [], children,
        need: sum(children.map((c) => c.need)), done: sum(children.map((c) => c.done)),
      }
    }
    const min = area.minGrade ?? 'D'
    const courses: AuditCourse[] = byArea.get(area.id)!.map((a) => ({
      code: a.code, title: a.title, credits: a.credits, grade: a.grade,
      status: a.state === 'enrolled' ? 'in_progress' : a.state === 'draft' ? 'planned'
        : a.grade && !meetsGrade(a.grade, min) ? 'low_grade' : 'met',
    }))
    for (const code of area.required ?? [])
      if (!attemptsOf(code, ctx).length) courses.push({ code, credits: 0, status: 'missing' })
    courses.sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status))
    const need = area.credits ?? 0
    const done = Math.min(need, sum(courses.filter((c) => c.status === 'met').map((c) => c.credits)))
    return {
      id: area.id, name: area.name, need, done, courses, children: [], minGrade: area.minGrade,
      reasons: area.rule ? evaluate(area.rule, ctx).reasons : [],
    }
  }

  const areas = program.areas.map(read)
  return {
    id: program.id, name: program.name, calendarTerm: program.calendarTerm, areas,
    need: sum(areas.map((a) => a.need)), done: sum(areas.map((a) => a.done)),
  }
}

/** Credits in an area that no current, planned or required course covers yet. */
export const stillToChoose = (a: AuditArea, creditsOf: (code: string) => number) =>
  Math.max(0, a.need - sum(a.courses.filter((c) => c.status !== 'low_grade').map((c) => c.credits || creditsOf(c.code))))

const sum = (ns: number[]) => ns.reduce((a, b) => a + b, 0)
