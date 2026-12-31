import type { Area, Program } from './audit'
import type { Filter, Rule } from './types'

/** One row of `catalog.requirement`, as stored. */
export type Requirement = {
  key: string
  label: string
  kind: 'section' | 'courses' | 'units' | 'gpa' | 'residency' | 'wqb' | 'manual'
  parent?: string
  /** true means a course is used up here. false only looks, so the course can count elsewhere too. */
  uses_courses: boolean
  rule: Rule | null
}

export type StoredProgram = { code: string; name: string; kind: string; calendar_term: string; requirements: Requirement[] }

/**
 * What the audit reads. WQB comes back as a program of its own: it overlaps majors and minors,
 * so an upper division breadth course must not be taken away from a minor.
 */
export function toPrograms(stored: StoredProgram): Program[] {
  const build = (parent: string | undefined, wqb: boolean): Area[] =>
    stored.requirements.filter((r) => r.parent === parent).flatMap((r): Area[] => {
      if (r.kind !== 'section') return (r.kind === 'wqb') === wqb ? [leaf(r)] : []
      const children = build(r.key, wqb)
      return children.length ? [{ id: r.key, name: r.label, children }] : []
    })
  const program = (id: string, name: string, wqb: boolean): Program =>
    ({ id, name, short: name, calendarTerm: stored.calendar_term, areas: build(undefined, wqb), ...(wqb || stored.kind === 'university' ? { overlay: true } : {}) })
  return [program(stored.code, stored.name, false), program(`${stored.code}:wqb`, 'Writing, Quantitative and Breadth', true)].filter((p) => p.areas.length)
}

function leaf(r: Requirement): Area {
  const rule = r.rule!
  if (!r.uses_courses) return { id: r.key, name: r.label, shared: true, filter: { courses: named(rule) }, rule }
  // SFU states some of these as a number of courses, which are 3 units or more.
  const units = rule.type === 'courses_from' ? (rule.min_units ?? (rule.min_courses && rule.min_courses * 3)) : undefined
  if (rule.type !== 'courses_from' || units === undefined) throw new Error(`${r.key} uses courses up, so it needs a number of units or courses`)
  return { id: r.key, name: r.label, credits: units, filter: rule.filter, ...(rule.min_grade ? { minGrade: rule.min_grade } : {}), rule }
}

function named(rule: Rule): string[] {
  if ('of' in rule) return rule.of.flatMap(named)
  if (rule.type === 'course') return [rule.course]
  return rule.type === 'courses_from' ? ((rule.filter as Filter).courses ?? []) : []
}
