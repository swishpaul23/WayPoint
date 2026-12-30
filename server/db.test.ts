import { readFileSync } from 'node:fs'
import postgres from 'postgres'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { connect, load, remove, save, Stale, type Sql } from './db'
import type { StudentRecord } from './record'

// Needs an empty Postgres 15+ and an admin login. Skipped when TEST_DATABASE_URL isn't set.
const url = process.env.TEST_DATABASE_URL

const A = '00000000-0000-4000-8000-00000000000a'
const B = '00000000-0000-4000-8000-00000000000b'
const GMAIL = '00000000-0000-4000-8000-00000000000c'
const PASSWORD = '00000000-0000-4000-8000-00000000000d'
const UNVERIFIED = '00000000-0000-4000-8000-00000000000e'
const ADVISOR = '00000000-0000-4000-8000-00000000000f'

const record: StudentRecord = {
  profile: { name: 'Ana', preferred: 'An', studentNumber: '301000001', admitted: '2024-7', graduation: '', transferCredits: 15.5 },
  attempts: [
    { code: 'CMPT 120', title: 'Intro', credits: 3, term: '2024-7', state: 'completed', grade: 'D' },
    { code: 'CMPT 120', title: 'Intro', credits: 3, term: '2025-1', state: 'completed', grade: 'B+' },
    { code: 'BUS 203', title: 'Launch', credits: 1, term: '2025-1', state: 'completed', grade: 'P' },
    { code: 'BUS 312', title: 'Finance', credits: 4, term: '2026-7', state: 'enrolled' },
    { code: 'BUS 315', title: 'Investments', credits: 4, term: null, state: 'draft' },
  ],
  coop: { '2027-4': { course: null }, '2027-7': { course: 'CO-OP 1 · Practicum I' } },
  overrides: { 'cs-major:BUS 312': 'electives' },
  auto: { on: true, summers: false, coops: 2 },
}

describe.skipIf(!url)('database', () => {
  let admin: Sql
  let api: Sql
  const asUser = <T>(id: string, work: (tx: postgres.TransactionSql) => Promise<T>) =>
    api.begin(async (tx) => { await tx`SELECT set_config('app.user_id', ${id}, true)`; return work(tx) })

  beforeAll(async () => {
    admin = postgres(url!, { max: 1, onnotice: () => {} })
    // The parts of Supabase's auth schema that the migrations use.
    await admin.unsafe(`CREATE SCHEMA auth;
      CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, email_confirmed_at timestamptz, raw_user_meta_data jsonb);
      CREATE TABLE auth.identities (user_id uuid REFERENCES auth.users ON DELETE CASCADE, provider text, identity_data jsonb);`)
    for (const f of ['001_schema', '002_access', '003_supabase_accounts', '004_transfer_units', '005_auto_plan'])
      await admin.unsafe(readFileSync(`db/migrations/${f}.sql`, 'utf8'))
    await admin.unsafe(`CREATE ROLE waypoint_api LOGIN PASSWORD 'test' IN ROLE api_rw`)
    const person = async (id: string, email: string, provider = 'google', confirmed = true) => {
      await admin`INSERT INTO auth.users VALUES (${id}, ${email}, ${confirmed ? new Date() : null}, '{"full_name":"From Google"}')`
      await admin`INSERT INTO auth.identities VALUES (${id}, ${provider}, jsonb_build_object('email', ${email}::text))`
    }
    await person(A, 'a@sfu.ca')
    await person(B, 'B@SFU.ca')
    await person(GMAIL, 'c@gmail.com')
    await person(PASSWORD, 'p@sfu.ca', 'email')
    await person(UNVERIFIED, 'u@sfu.ca', 'google', false)
    await person(ADVISOR, 'adv@sfu.ca')
    const u = new URL(url!)
    u.username = 'waypoint_api'; u.password = 'test'
    api = connect(u.href)
  })
  afterAll(async () => { await api?.end(); await admin?.end() })

  it('starts a new student empty, with the name from Google', async () => {
    expect(await load(api, A)).toMatchObject({ name: 'From Google', version: 0, record: null })
  })
  it('signs the same person into the same account, even twice at once', async () => {
    const [x, y] = await Promise.all([load(api, B), load(api, B)])
    expect(x.id).toBe(y.id)
  })
  it('takes any Google account', async () => {
    expect(await load(api, GMAIL)).toMatchObject({ version: 0, record: null })
  })
  it.each([['a password account', PASSWORD], ['an unverified email', UNVERIFIED], ['an unknown id', '00000000-0000-4000-8000-000000000099']])(
    'turns away %s', async (_, sub) => { await expect(load(api, sub)).rejects.toMatchObject({ code: 'WP001' }) })

  it('gives back exactly what was saved', async () => {
    expect(await save(api, A, 0, record)).toBe(1)
    expect((await load(api, A)).record).toEqual(record)
  })
  it('refuses a save from an old copy and changes nothing', async () => {
    await expect(save(api, A, 0, { ...record, attempts: [] })).rejects.toBeInstanceOf(Stale)
    expect((await load(api, A)).record?.attempts).toHaveLength(5)
  })
  it('moves, removes and re-grades courses', async () => {
    const attempts = record.attempts.slice(1).map((a) => (a.state === 'draft' ? { ...a, term: '2027-1' } : a.grade ? { ...a, grade: 'A' as const } : a))
    await save(api, A, 1, { ...record, attempts, coop: {}, overrides: {} })
    const got = (await load(api, A)).record!
    expect(got.attempts).toHaveLength(4)
    expect(got.attempts).toEqual(expect.arrayContaining(attempts))
    expect(got.coop).toEqual({})
  })
  it('stops calling a grade a transcript grade once it is edited', async () => {
    await admin`UPDATE student.course_attempt SET source = 'transcript' WHERE raw_code IN ('CMPT 120', 'BUS 312')`
    const { version, record: now } = await load(api, A)
    await save(api, A, version, { ...now!, attempts: now!.attempts.map((a) => (a.grade ? { ...a, grade: 'A+' as const } : a)) })
    const rows = await admin`SELECT raw_code, source FROM student.course_attempt WHERE raw_code IN ('CMPT 120', 'BUS 312') ORDER BY 1`
    expect(rows.map((r) => r.source)).toEqual(['transcript', 'manual'])
  })

  it('keeps students out of each other’s data', async () => {
    const a = (await load(api, A)).id
    const b = (await load(api, B)).id
    await asUser(b, async (tx) => {
      expect(await tx`SELECT 1 FROM student.course_attempt`).toHaveLength(0)
      expect(await tx`SELECT 1 FROM student.student WHERE user_id = ${a}`).toHaveLength(0)
      expect(await tx`SELECT 1 FROM student.app_user WHERE id = ${a}`).toHaveLength(0)
      expect((await tx`UPDATE student.course_attempt SET grade = 'F' WHERE student_id = ${a}`).count).toBe(0)
      expect((await tx`UPDATE student.app_user SET name = 'x' WHERE id = ${a}`).count).toBe(0)
    })
    await expect(asUser(b, (tx) => tx`INSERT INTO student.course_attempt (student_id, raw_code, units, status, source) VALUES (${a}, 'X 100', 3, 'planned', 'manual')`)).rejects.toMatchObject({ code: '42501' })
  })
  it('shows nothing when no student is set', async () => {
    await load(api, A)
    expect(await api`SELECT 1 FROM student.student`).toHaveLength(0)
  })
  it('does not let a student raise their own role or change the catalog', async () => {
    const b = (await load(api, B)).id
    await expect(asUser(b, (tx) => tx`UPDATE student.app_user SET role = 'admin' WHERE id = ${b}`)).rejects.toMatchObject({ code: '42501' })
    await expect(asUser(b, (tx) => tx`INSERT INTO catalog.course (subject, number, title, units) VALUES ('X', '100', 'x', 3)`)).rejects.toMatchObject({ code: '42501' })
    await expect(asUser(b, (tx) => tx`SELECT 1 FROM auth.users`)).rejects.toMatchObject({ code: '42501' })
  })
  it('lets an assigned advisor read but not write', async () => {
    const a = (await load(api, A)).id
    const adv = (await load(api, ADVISOR)).id
    await admin`UPDATE student.app_user SET role = 'advisor' WHERE id = ${adv}`
    await admin`INSERT INTO student.advisor_assignment VALUES (${adv}, ${a})`
    await asUser(adv, async (tx) => {
      expect((await tx`SELECT 1 FROM student.course_attempt`).length).toBeGreaterThan(0)
      expect((await tx`UPDATE student.course_attempt SET grade = 'F' WHERE student_id = ${a}`).count).toBe(0)
    })
    await expect(remove(api, ADVISOR)).rejects.toMatchObject({ code: 'WP002' })
  })

  it('deletes everything, and the old sign-in stops working', async () => {
    const a = (await load(api, A)).id
    await remove(api, A)
    for (const t of ['course_attempt', 'student_term'])
      expect(await admin`SELECT 1 FROM ${admin(`student.${t}`)} WHERE student_id = ${a}`).toHaveLength(0)
    expect(await admin`SELECT 1 FROM auth.users WHERE id = ${A}`).toHaveLength(0)
    await expect(load(api, A)).rejects.toMatchObject({ code: 'WP001' })
    expect((await load(api, B)).name).toBe('From Google')
  })
})
