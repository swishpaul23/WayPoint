import postgres from 'postgres'
import type { Attempt } from '../src/engine/types'
import type { Me, StudentRecord } from './record.js'

export type Sql = postgres.Sql

/** The transaction pooler doesn't support prepared statements, hence prepare: false. */
export const connect = (url: string): Sql =>
  postgres(url, { prepare: false, fetch_types: false, max: 1, idle_timeout: 20, connect_timeout: 10, ssl: /@(localhost|127\.0\.0\.1)[:/]/.test(url) ? false : 'require' })

/** Someone saved from another tab or device since this copy was loaded. */
export class Stale extends Error {}

// SFU term codes: 1271 is Spring 2027, which the app writes as 2027-1.
const toCode = (t: string) => (Number(t.slice(0, 4)) - 1900) * 10 + Number(t.slice(5))
const toTerm = (code: number) => `${1900 + Math.floor(code / 10)}-${code % 10}`

const STATUS = { completed: 'completed', enrolled: 'in_progress', draft: 'planned' } as const
const STATE = { completed: 'completed', in_progress: 'enrolled', planned: 'draft' } as const

/**
 * Runs work as the signed-in student. Row-level security reads app.user_id, which is set for
 * this transaction only, so a pooled connection never carries one student over to the next.
 */
function as<T>(sql: Sql, sub: string, work: (tx: postgres.TransactionSql, id: string) => Promise<T>) {
  return sql.begin(async (tx) => {
    const [user] = await tx<{ id: string }[]>`SELECT student.login(${sub}::uuid) AS id`
    await tx`SELECT set_config('app.user_id', ${user!.id}, true)`
    return work(tx, user!.id)
  }) as Promise<T>
}

type Row = {
  name: string
  preferred: string
  sfu_id: string | null
  admitted: number | null
  graduation: number | null
  transfer: number
  overrides: Record<string, string>
  auto: StudentRecord['auto']
  version: number
  onboarded: boolean
  attempts: { code: string; title: string; credits: number; term: number | null; status: keyof typeof STATE; grade: Attempt['grade'] | null }[]
  coop: { term: number; course: string | null }[]
}

export const load = (sql: Sql, sub: string): Promise<Me> =>
  as(sql, sub, async (tx, id) => {
    const [found] = await tx<{ data: Row }[]>`
      SELECT jsonb_build_object(
        'name', u.name, 'preferred', s.preferred_name, 'sfu_id', s.sfu_id,
        'admitted', s.admission_term, 'graduation', s.graduation_term, 'transfer', s.transfer_units,
        'overrides', s.area_overrides, 'auto', s.auto_plan, 'version', s.version, 'onboarded', s.onboarded_at IS NOT NULL,
        'attempts', (SELECT coalesce(jsonb_agg(jsonb_build_object('code', raw_code, 'title', title, 'credits', units,
                       'term', term, 'status', status, 'grade', grade) ORDER BY id), '[]')
                     FROM student.course_attempt WHERE student_id = u.id),
        'coop', (SELECT coalesce(jsonb_agg(jsonb_build_object('term', term, 'course', coop_course)), '[]')
                 FROM student.student_term WHERE student_id = u.id AND is_coop)) AS data
      FROM student.app_user u JOIN student.student s ON s.user_id = u.id
      WHERE u.id = ${id}::uuid`
    const r = found!.data
    return {
      id, name: r.name, version: r.version,
      record: !r.onboarded ? null : {
        profile: {
          name: r.name, preferred: r.preferred, studentNumber: r.sfu_id ?? '',
          admitted: toTerm(r.admitted!), graduation: r.graduation ? toTerm(r.graduation) : '', transferCredits: r.transfer,
        },
        attempts: r.attempts.map((a): Attempt => ({
          code: a.code, title: a.title, credits: a.credits, term: a.term ? toTerm(a.term) : null,
          state: STATE[a.status], ...(a.grade && { grade: a.grade }),
        })),
        coop: Object.fromEntries(r.coop.map((c) => [toTerm(c.term), { course: c.course }])),
        overrides: r.overrides,
        auto: r.auto,
      },
    }
  })

/** Saves the whole record and returns its new version. All of it lands, or none of it does. */
export const save = (sql: Sql, sub: string, version: number, r: StudentRecord): Promise<number> =>
  as(sql, sub, async (tx, id) => {
    const [saved] = await tx<{ version: number }[]>`
      UPDATE student.student SET
        version = version + 1, onboarded_at = coalesce(onboarded_at, now()),
        preferred_name = ${r.profile.preferred}, sfu_id = ${r.profile.studentNumber || null},
        admission_term = ${toCode(r.profile.admitted)}::int,
        graduation_term = ${r.profile.graduation ? toCode(r.profile.graduation) : null}::int,
        transfer_units = ${r.profile.transferCredits}::numeric,
        area_overrides = ${tx.json(r.overrides)}::jsonb,
        auto_plan = ${tx.json(r.auto)}::jsonb
      WHERE user_id = ${id}::uuid AND version = ${version}::int
      RETURNING version`
    if (!saved) throw new Stale()
    await tx`UPDATE student.app_user SET name = ${r.profile.name} WHERE id = ${id}::uuid`

    const rows = tx.json(r.attempts.map((a) => ({
      raw_code: a.code, title: a.title, units: a.credits, status: STATUS[a.state],
      term: a.term ? toCode(a.term) : null, grade: a.grade ?? null,
    })))
    await tx`
      DELETE FROM student.course_attempt a
      WHERE a.student_id = ${id}::uuid AND NOT EXISTS (
        SELECT 1 FROM jsonb_to_recordset(${rows}::jsonb) AS n(raw_code text, term int)
        WHERE n.raw_code = a.raw_code AND n.term IS NOT DISTINCT FROM a.term)`
    // A grade read from a transcript stops counting as one once the student changes it.
    await tx`
      INSERT INTO student.course_attempt AS a (student_id, raw_code, title, term, units, status, grade, source)
      SELECT ${id}::uuid, n.raw_code, n.title, n.term, n.units, n.status, n.grade, 'manual'
      FROM jsonb_to_recordset(${rows}::jsonb) AS n(raw_code text, title text, term int, units numeric, status text, grade text)
      ON CONFLICT (student_id, raw_code, term) DO UPDATE SET
        title = excluded.title, units = excluded.units, status = excluded.status, grade = excluded.grade, source = 'manual'
      WHERE (a.title, a.units, a.status, a.grade) IS DISTINCT FROM (excluded.title, excluded.units, excluded.status, excluded.grade)`

    const coop = tx.json(Object.entries(r.coop).map(([t, c]) => ({ term: toCode(t), course: c.course })))
    await tx`DELETE FROM student.student_term WHERE student_id = ${id}::uuid`
    await tx`
      INSERT INTO student.student_term (student_id, term, is_coop, coop_course)
      SELECT ${id}::uuid, n.term, true, n.course FROM jsonb_to_recordset(${coop}::jsonb) AS n(term int, course text)`
    return saved.version
  })

export const remove = (sql: Sql, sub: string): Promise<void> =>
  as(sql, sub, async (tx) => { await tx`SELECT student.delete_account()` })
