import type { Filter, Rule } from '../src/engine/types'
import type { StoredProgram } from '../src/engine/requirements'
import { toTerm, type Sql } from './db.js'

/** Everything the rules need, for every student alike. SFU's own wording stays in the database. */
export type Catalog = {
  programs: (StoredProgram & { parent?: string })[]
  /** `unchecked` means SFU lists prerequisites that haven't been turned into a rule yet. */
  courses: { code: string; title: string; credits: number; designations: string[]; prereq?: Rule; unchecked?: true;
    /** Terms SFU has listed it in, newest first. */ terms: string[] }[]
  noCredit: Record<string, { blocked_by: Filter & { any_order?: true }; only_if?: string }[]>
  noDegreeUnits: string[]
}

/** Row-level security leaves out drafts, but an admin's session could see them, so each part also asks for published. */
export async function loadCatalog(sql: Sql): Promise<Catalog> {
  const [found] = await sql<{ data: Omit<Catalog, 'programs' | 'courses'> & { courses: (Omit<Catalog['courses'][number], 'terms'> & { terms: number[] })[]; programs: (Omit<Catalog['programs'][number], 'calendar_term'> & { calendar_term: number })[] } }[]>`
    SELECT jsonb_build_object(
      'programs', (
        SELECT coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
          'code', p.code, 'name', p.name, 'kind', p.kind, 'parent', (SELECT code FROM catalog.program WHERE id = p.parent_id), 'calendar_term', v.calendar_term))
          || jsonb_build_object('requirements', (
            SELECT coalesce(jsonb_agg(jsonb_build_object('key', r.key, 'label', r.label, 'kind', r.kind, 'uses_courses', r.uses_courses, 'rule', r.rule)
              || CASE WHEN q.key IS NULL THEN '{}' ELSE jsonb_build_object('parent', q.key) END ORDER BY r.sort), '[]')
            FROM catalog.requirement r LEFT JOIN catalog.requirement q ON q.id = r.parent_id WHERE r.program_version_id = v.id))
          ORDER BY p.code, v.calendar_term), '[]')
        FROM catalog.program_version v JOIN catalog.program p ON p.id = v.program_id WHERE v.status = 'published'),
      'courses', (
        SELECT coalesce(jsonb_agg(jsonb_build_object('code', c.subject || ' ' || c.number, 'title', c.title, 'credits', c.units, 'designations', c.designations,
            'terms', (SELECT coalesce(jsonb_agg(term ORDER BY term DESC), '[]') FROM catalog.course_term WHERE course_id = c.id))
          || CASE WHEN r.rule IS NULL THEN '{}' ELSE jsonb_build_object('prereq', r.rule) END
          || CASE WHEN r.rule IS NULL AND w.prerequisites || w.corequisites <> '' THEN '{"unchecked": true}'::jsonb ELSE '{}' END ORDER BY c.subject, c.number), '[]')
        FROM catalog.course c LEFT JOIN LATERAL (
          SELECT rule FROM catalog.course_rule WHERE course_id = c.id AND status = 'published' ORDER BY effective_term DESC LIMIT 1) r ON true
        LEFT JOIN LATERAL (
          SELECT prerequisites, corequisites FROM catalog.course_term WHERE course_id = c.id AND prerequisites IS NOT NULL ORDER BY term DESC LIMIT 1) w ON true),
      'noCredit', (
        SELECT coalesce(jsonb_object_agg(code, rules), '{}') FROM (
          SELECT c.subject || ' ' || c.number AS code, jsonb_agg(jsonb_strip_nulls(jsonb_build_object('blocked_by', e.blocked_by, 'only_if', e.only_if)) ORDER BY e.id) AS rules
          FROM catalog.course_exclusion e JOIN catalog.course c ON c.id = e.course_id WHERE e.status = 'published' GROUP BY 1) x),
      'noDegreeUnits', (SELECT coalesce(jsonb_agg(subject || ' ' || number ORDER BY subject, number), '[]') FROM catalog.course WHERE NOT degree_units)) AS data`
  const { programs, courses, ...rest } = found!.data
  return { ...rest, courses: courses.map((c) => ({ ...c, terms: c.terms.map(toTerm) })), programs: programs.map((p) => ({ ...p, calendar_term: toTerm(p.calendar_term) })) }
}

/** Builds GET /api/catalog. The same for everyone, so it needs no sign-in and can be cached. */
export const createCatalogHandler = (sql: Sql) => async (): Promise<Response> => {
  try {
    return Response.json(await loadCatalog(sql), { headers: { 'Cache-Control': 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400' } })
  } catch (e) {
    const code = (e as { code?: unknown }).code
    console.error('api/catalog failed', typeof code === 'string' ? code : (e as Error).name)
    return Response.json({ error: 'server' }, { status: 500, headers: { 'Cache-Control': 'no-store' } })
  }
}
