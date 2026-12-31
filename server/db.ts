import postgres from 'postgres'
import type { Attempt } from '../src/engine/types'
import { BadRecord, type Me, type StudentRecord } from './record.js'

export type Sql = postgres.Sql

/** The transaction pooler doesn't support prepared statements, hence prepare: false. */
export const connect = (url: string): Sql =>
  postgres(url, { prepare: false, fetch_types: false, max: 1, idle_timeout: 20, connect_timeout: 10, ssl: /@(localhost|127\.0\.0\.1)[:/]/.test(url) ? false : 'require' })

/** Someone saved from another tab or device since this copy was loaded. */
export class Stale extends Error {}

// SFU term codes: 1271 is Spring 2027, which the app writes as 2027-1.
const toCode = (t: string) => (Number(t.slice(0, 4)) - 1900) * 10 + Number(t.slice(5))
export const toTerm = (code: number) => `${1900 + Math.floor(code / 10)}-${code % 10}`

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
  admitted_to: Record<string, string>
  version: number
  onboarded: boolean
  attempts: { code: string; title: string; credits: number; term: number | null; status: keyof typeof STATE; grade: Attempt['grade'] | null; transfer: boolean | null; labels: string[] | null }[]
  programs: string[]
  coop: { term: number; course: string | null }[]
}

export const load = (sql: Sql, sub: string): Promise<Me> =>
  as(sql, sub, async (tx, id) => {
    const [found] = await tx<{ data: Row }[]>`
      SELECT jsonb_build_object(
        'name', u.name, 'preferred', s.preferred_name, 'sfu_id', s.sfu_id,
        'admitted', s.admission_term, 'graduation', s.graduation_term, 'transfer', s.transfer_units,
        'overrides', s.area_overrides, 'auto', s.auto_plan, 'admitted_to', s.program_admission, 'version', s.version, 'onboarded', s.onboarded_at IS NOT NULL,
        'attempts', (SELECT coalesce(jsonb_agg(jsonb_build_object('code', raw_code, 'title', title, 'credits', units,
                       'term', term, 'status', status, 'grade', grade, 'transfer', is_transfer,
                       -- SFU changes these labels, so an SFU course keeps the ones from the term it was taken.
                       'labels', CASE WHEN is_transfer THEN designations ELSE (
                         SELECT t.designations FROM catalog.course_term t JOIN catalog.course c ON c.id = t.course_id
                         WHERE c.subject || ' ' || c.number = raw_code AND t.term = a.term) END) ORDER BY id), '[]')
                     FROM student.course_attempt a WHERE student_id = u.id),
        'programs', (SELECT coalesce(jsonb_agg(p.code ORDER BY p.code), '[]') FROM student.student_program sp
                     JOIN catalog.program p ON p.id = sp.program_id WHERE sp.student_id = u.id),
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
          ...(a.transfer !== null && { atSfu: !a.transfer }), ...(a.labels && { designations: a.labels }),
        })),
        coop: Object.fromEntries(r.coop.map((c) => [toTerm(c.term), { course: c.course }])),
        overrides: r.overrides,
        auto: r.auto,
        programs: r.programs,
        admittedTo: r.admitted_to,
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
        auto_plan = ${tx.json(r.auto)}::jsonb,
        program_admission = coalesce(${r.admittedTo ? tx.json(r.admittedTo) : null}::jsonb, program_admission)
      WHERE user_id = ${id}::uuid AND version = ${version}::int
      RETURNING version`
    if (!saved) throw new Stale()
    await tx`UPDATE student.app_user SET name = ${r.profile.name} WHERE id = ${id}::uuid`

    const rows = tx.json(r.attempts.map((a) => ({
      raw_code: a.code, title: a.title, units: a.credits, status: STATUS[a.state],
      term: a.term ? toCode(a.term) : null, grade: a.grade ?? null,
      is_transfer: a.atSfu === undefined ? null : !a.atSfu, designations: a.atSfu === false ? (a.designations ?? null) : null,
    })))
    await tx`
      DELETE FROM student.course_attempt a
      WHERE a.student_id = ${id}::uuid AND NOT EXISTS (
        SELECT 1 FROM jsonb_to_recordset(${rows}::jsonb) AS n(raw_code text, term int)
        WHERE n.raw_code = a.raw_code AND n.term IS NOT DISTINCT FROM a.term)`
    // A grade read from a transcript stops counting as one once the student changes it.
    await tx`
      INSERT INTO student.course_attempt AS a (student_id, raw_code, title, term, units, status, grade, is_transfer, designations, source)
      SELECT ${id}::uuid, n.raw_code, n.title, n.term, n.units, n.status, n.grade, n.is_transfer, n.designations, 'manual'
      FROM jsonb_to_recordset(${rows}::jsonb) AS n(raw_code text, title text, term int, units numeric, status text, grade text, is_transfer boolean, designations text[])
      ON CONFLICT (student_id, raw_code, term) DO UPDATE SET
        title = excluded.title, units = excluded.units, status = excluded.status, grade = excluded.grade,
        is_transfer = excluded.is_transfer, designations = excluded.designations, source = 'manual'
      WHERE (a.title, a.units, a.status, a.grade, a.is_transfer, a.designations)
        IS DISTINCT FROM (excluded.title, excluded.units, excluded.status, excluded.grade, excluded.is_transfer, excluded.designations)`

    const coop = tx.json(Object.entries(r.coop).map(([t, c]) => ({ term: toCode(t), course: c.course })))
    await tx`DELETE FROM student.student_term WHERE student_id = ${id}::uuid`
    await tx`
      INSERT INTO student.student_term (student_id, term, is_coop, coop_course)
      SELECT ${id}::uuid, n.term, true, n.course FROM jsonb_to_recordset(${coop}::jsonb) AS n(term int, course text)`

    if (r.programs) await setPrograms(tx, id, r.programs, toCode(r.profile.admitted), startOf(r))
    return saved.version
  })

/** By program code, the first term its rules could be from. The same as declaredIn in src/account/programs.ts, which the app uses. */
function startOf({ programs = [], admittedTo = {} }: StudentRecord): Record<string, number> {
  const inBeedie = (code: string) => code.startsWith('bus-') && code !== 'bus-minor'
  return Object.fromEntries(programs.flatMap((code) => {
    const major = Object.keys(admittedTo).find((k) => code.startsWith(`${k}-`))
    const term = admittedTo[code] ?? (major && admittedTo[major]) ?? (inBeedie(code) ? admittedTo.beedie : undefined)
    return term ? [[code, toCode(term)]] : []
  }))
}

/**
 * Links each program to the calendar nearest to when the student declared it, or was admitted if they haven't said:
 * that one or the last before it, else the first after. The app says so when it isn't the student's own calendar.
 */
async function setPrograms(tx: postgres.TransactionSql, id: string, codes: string[], admitted: number, declared: Record<string, number>) {
  await tx`DELETE FROM student.student_program sp USING catalog.program p
    WHERE sp.student_id = ${id}::uuid AND p.id = sp.program_id AND p.code NOT IN (SELECT jsonb_array_elements_text(${tx.json(codes)}::jsonb))`
  const chosen = await tx`
    INSERT INTO student.student_program AS sp (student_id, program_id, program_version_id)
    SELECT DISTINCT ON (p.id) ${id}::uuid, p.id, v.id
    FROM catalog.program p JOIN catalog.program_version v ON v.program_id = p.id AND v.status = 'published'
    CROSS JOIN LATERAL (SELECT coalesce((${tx.json(declared)}::jsonb ->> p.code)::int, ${admitted}::int) AS term) since
    WHERE p.code IN (SELECT jsonb_array_elements_text(${tx.json(codes)}::jsonb))
    ORDER BY p.id, v.calendar_term <= since.term DESC, abs(v.calendar_term - since.term)
    -- A new version is a new choice, so an advisor's confirmation of the old one no longer stands.
    ON CONFLICT (student_id, program_id) DO UPDATE SET program_version_id = excluded.program_version_id,
      confirmed_by = CASE WHEN sp.program_version_id = excluded.program_version_id THEN sp.confirmed_by END,
      confirmed_at = CASE WHEN sp.program_version_id = excluded.program_version_id THEN sp.confirmed_at END
    RETURNING program_id`
  if (chosen.length !== codes.length) throw new BadRecord('a program isn’t available')
}

export const remove = (sql: Sql, sub: string): Promise<void> =>
  as(sql, sub, async (tx) => { await tx`SELECT student.delete_account()` })
