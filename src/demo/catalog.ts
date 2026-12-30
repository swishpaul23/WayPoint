import type { Catalog } from '../../server/catalog'
import type { StoredProgram } from '../engine/requirements'
import type { Rule } from '../engine/types'
import COURSES from './courses.json'

// The same rules as the live database, straight from the drafts in this repo, for running without an account.
// Real students get theirs from /api/catalog.
type Draft = Omit<StoredProgram, 'calendar_term'> & { parent?: string }
const programs = import.meta.glob<Draft>('../../ingestion/programs/drafts/2027-spring/*.json', { eager: true, import: 'default' })
const rules = import.meta.glob<Record<string, { rule: Rule | null }>>('../../ingestion/rules/drafts/2027-spring/*.json', { eager: true, import: 'default' })
const prereqs = Object.assign({}, ...Object.values(rules)) as Record<string, { rule: Rule | null }>

export const DEMO_CATALOG: Catalog = {
  programs: Object.values(programs).map(({ code, name, kind, parent, requirements }) => ({
    code, name, kind, ...(parent && { parent }), calendar_term: '2027-1',
    requirements: requirements.map((r) => ({ key: r.key, label: r.label, kind: r.kind, uses_courses: r.uses_courses, rule: r.rule, ...(r.parent && { parent: r.parent }) })),
  })),
  courses: Object.entries(COURSES as unknown as Record<string, [string, number, string?]>).map(([code, [title, credits, labels]]) => {
    const prereq = prereqs[code]?.rule
    return { code, title, credits, designations: labels?.split(' ') ?? [], ...(prereq ? { prereq } : !/^(BUS|CMPT) /.test(code) && { unchecked: true as const }) }
  }),
  noCredit: {},
  noDegreeUnits: ['BUS 225', 'BUS 325', 'BUS 326', 'BUS 327', 'BUS 390', 'BUS 425', 'CMPT 426', 'CMPT 427', 'CMPT 428', 'CMPT 429', 'CMPT 430'],
}
