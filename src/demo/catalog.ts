import type { Catalog } from '../../server/catalog'
import type { StoredProgram } from '../engine/requirements'
import type { Rule } from '../engine/types'
import COURSES from './courses.json'

// The same rules as the live database, straight from the drafts in this repo, for running without an account.
// Real students get theirs from /api/catalog.
type Draft = Omit<StoredProgram, 'calendar_term'> & { parent?: string }
/** `same_as` points to another term's draft, for a program SFU didn't change. */
const files = import.meta.glob<Draft | { code: string; same_as: string }>('../../ingestion/programs/drafts/*/*.json', { eager: true, import: 'default' })
const SEASON: Record<string, string> = { spring: '1', summer: '4', fall: '7' }
const drafts = Object.entries(files).map(([path, d]) => {
  const folder = path.split('/').at(-2)!
  const [year, season] = folder.split('-')
  const same = 'same_as' in d ? files[path.replace(folder, d.same_as.replace('/', '-'))] : d
  return { ...(same as Draft), calendar_term: `${year}-${SEASON[season!]}` }
})
const rules = import.meta.glob<Record<string, { rule: Rule | null }>>('../../ingestion/rules/drafts/2027-spring/*.json', { eager: true, import: 'default' })
const prereqs = Object.assign({}, ...Object.values(rules)) as Record<string, { rule: Rule | null }>

export const DEMO_CATALOG: Catalog = {
  programs: drafts.map(({ code, name, kind, parent, calendar_term, requirements }) => ({
    code, name, kind, ...(parent && { parent }), calendar_term,
    requirements: requirements.map((r) => ({ key: r.key, label: r.label, kind: r.kind, uses_courses: r.uses_courses, rule: r.rule, ...(r.parent && { parent: r.parent }) })),
  })),
  courses: Object.entries(COURSES as unknown as Record<string, [string, number, string, string?]>).map(([code, [title, credits, labels, terms]]) => {
    const prereq = prereqs[code]?.rule
    return { code, title, credits, designations: labels.split(' ').filter(Boolean), terms: (terms ?? '').split(' ').filter(Boolean).map((t) => `${1900 + Math.floor(Number(t) / 10)}-${t.at(-1)}`), ...(prereq ? { prereq } : !/^(BUS|CMPT) |^(PSYC|CRIM|ECON|CMNS|BPK|HSCI) 1/.test(code) && { unchecked: true as const }) }
  }),
  noCredit: {},
  noDegreeUnits: ['BUS 225', 'BUS 325', 'BUS 326', 'BUS 327', 'BUS 390', 'BUS 425', 'MATH 336', 'MATH 337', 'MATH 436', 'MATH 437', 'MATH 486', 'STAT 336', 'STAT 337', 'STAT 436', 'STAT 437', 'STAT 438', 'CMPT 426', 'CMPT 427', 'CMPT 428', 'CMPT 429', 'CMPT 430', 'CMNS 395', 'CMNS 396', 'CMNS 494', 'CMNS 495', 'CMNS 496',
    'BPK 351', 'BPK 352', 'BPK 451', 'BPK 452', 'BPK 453', 'BISC 341', 'BISC 342', 'BISC 443', 'BISC 444', 'BISC 446', 'HSCI 350', 'HSCI 351', 'HSCI 390', 'HSCI 450', 'HSCI 451', 'HSCI 452'],
}
