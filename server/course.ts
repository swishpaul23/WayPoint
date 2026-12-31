import type { Sql } from './db.js'

/** What a course card shows beyond the catalog. Empty means SFU hasn't said, or it isn't loaded yet. */
export type CourseInfo = { /** SFU's calendar wording. */ description: string | null; /** SFU's codes, such as LEC and LAB. */ components: string[] }

/** The newest term that has each, because SFU lists courses before it publishes everything about them. */
export async function loadCourse(sql: Sql, subject: string, number: string): Promise<CourseInfo> {
  const [row] = await sql<CourseInfo[]>`
    SELECT (array_agg(t.description ORDER BY t.term DESC) FILTER (WHERE t.description <> ''))[1] AS description,
      (SELECT to_jsonb(components) FROM catalog.course_term WHERE course_id = c.id AND components IS NOT NULL ORDER BY term DESC LIMIT 1) AS components
    FROM catalog.course c JOIN catalog.course_term t ON t.course_id = c.id
    WHERE c.subject = ${subject} AND c.number = ${number} GROUP BY c.id`
  return { description: row?.description ?? null, components: row?.components ?? [] }
}

/** Builds GET /api/course?code=CMPT+225. Asked for one course at a time, so the catalog every visitor downloads stays small. */
export const createCourseHandler = (sql: Sql) => async (request: Request): Promise<Response> => {
  const [, subject, number] = new URL(request.url).searchParams.get('code')?.match(/^([A-Z]{2,5}) ([0-9A-Z]{1,6})$/) ?? []
  if (!subject || !number) return Response.json({ error: 'code' }, { status: 400, headers: { 'Cache-Control': 'no-store' } })
  try {
    return Response.json(await loadCourse(sql, subject, number), { headers: { 'Cache-Control': 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400' } })
  } catch (e) {
    const code = (e as { code?: unknown }).code
    console.error('api/course failed', typeof code === 'string' ? code : (e as Error).name)
    return Response.json({ error: 'server' }, { status: 500, headers: { 'Cache-Control': 'no-store' } })
  }
}
