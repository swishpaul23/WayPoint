import { readFileSync } from 'node:fs'
import postgres from 'postgres'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createCatalogHandler, loadCatalog } from './catalog'
import { createCourseHandler, loadCourse } from './course'
import { connect, load, remove, save, Stale, type Sql } from './db'
import { createFeedbackHandler } from './feedback'
import { BadRecord, type StudentRecord } from './record'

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
    { code: 'ECON 103', title: 'Microeconomics', credits: 3, term: '2024-7', state: 'completed', grade: 'TR', atSfu: false, designations: ['B-Soc', 'Q'] },
    { code: 'BISC 1XX', title: 'Biology', credits: 3, term: '2024-7', state: 'completed', grade: 'A', atSfu: false, designations: [] },
    { code: 'BUS 315', title: 'Investments', credits: 4, term: null, state: 'draft' },
  ],
  coop: { '2027-4': { course: null }, '2027-7': { course: 'CO-OP 1 · Practicum I' } },
  overrides: { 'cs-major:BUS 312': 'electives' },
  auto: { on: true, summers: false, coops: 2, load: 12, slots: [{ code: 'BUS 4XX (1)', area: 'Three 400 division business courses', from: 'bus-major/ud-400', credits: 3, term: '2028-1' }], added: ['BUS 312'], coopTerms: ['2027-4'], order: ['BUS 312', '#BUS 4XX (1)'] },
  programs: [],
  admittedTo: { beedie: '2025-7' },
}

describe.skipIf(!url)('database', () => {
  let admin: Sql
  let api: Sql
  let ingest: Sql
  const asUser = <T>(id: string, work: (tx: postgres.TransactionSql) => Promise<T>) =>
    api.begin(async (tx) => { await tx`SELECT set_config('app.user_id', ${id}, true)`; return work(tx) })

  beforeAll(async () => {
    admin = postgres(url!, { max: 1, onnotice: () => {} })
    // The parts of Supabase's auth schema that the migrations use.
    await admin.unsafe(`CREATE SCHEMA auth;
      CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, email_confirmed_at timestamptz, raw_user_meta_data jsonb);
      CREATE TABLE auth.identities (user_id uuid REFERENCES auth.users ON DELETE CASCADE, provider text, identity_data jsonb);`)
    for (const f of ['001_schema', '002_access', '003_supabase_accounts', '004_transfer_units', '005_auto_plan', '006_program_catalog', '007_course_loading', '008_no_further_credit', '009_degree_units', '010_student_programs', '011_program_admission', '012_feedback', '013_course_card'])
      await admin.unsafe(readFileSync(`db/migrations/${f}.sql`, 'utf8'))
    await admin.unsafe(`CREATE ROLE waypoint_api LOGIN PASSWORD 'test' IN ROLE api_rw`)
    await admin.unsafe(`CREATE ROLE waypoint_ingest LOGIN PASSWORD 'test' IN ROLE ingest_rw`)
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
    u.username = 'waypoint_ingest'
    ingest = connect(u.href)
  })
  afterAll(async () => { await api?.end(); await ingest?.end(); await admin?.end() })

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
    expect((await load(api, A)).record?.attempts).toHaveLength(7)
  })
  it('moves, removes and re-grades courses', async () => {
    const attempts = record.attempts.slice(1).map((a) => (a.state === 'draft' ? { ...a, term: '2027-1' } : a.grade ? { ...a, grade: 'A' as const } : a))
    await save(api, A, 1, { ...record, attempts, coop: {}, overrides: {} })
    const got = (await load(api, A)).record!
    expect(got.attempts).toHaveLength(6)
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

  describe('catalog', () => {
    let reviewer: string
    let student: string
    let version: number
    const rule = { type: 'units', min: 3 }
    const programs = (tx: Sql | postgres.TransactionSql) => tx`SELECT status FROM catalog.program_version WHERE id = ${version}`
    const add = (tx: Sql | postgres.TransactionSql, key: string, extra: Record<string, unknown> = {}) =>
      tx`INSERT INTO catalog.requirement ${tx({ program_version_id: version, key, label: key, kind: 'courses', rule: tx.json(rule), source_text: 'text', ...extra } as never)} RETURNING id`

    beforeAll(async () => {
      reviewer = (await load(api, GMAIL)).id
      student = (await load(api, B)).id
      await admin`UPDATE student.app_user SET role = 'admin' WHERE id = ${reviewer}`
      const [p] = await ingest`INSERT INTO catalog.program (code, name, kind) VALUES ('sfu', 'University requirements', 'university') RETURNING id`
      const [v] = await ingest`INSERT INTO catalog.program_version (program_id, calendar_term) VALUES (${p!.id}, 1271) RETURNING id`
      version = v!.id
    })

    it('nests requirements, but only within one program version', async () => {
      const [section] = await add(ingest, 'wqb', { kind: 'section', rule: null })
      await add(ingest, 'writing', { kind: 'wqb', parent_id: section!.id, uses_courses: false })
      const [p] = await ingest`INSERT INTO catalog.program (code, name, kind) VALUES ('other', 'Other', 'extended_minor') RETURNING id`
      const [v] = await ingest`INSERT INTO catalog.program_version (program_id, calendar_term) VALUES (${p!.id}, 1271) RETURNING id`
      await expect(add(ingest, 'x', { program_version_id: v!.id, parent_id: section!.id })).rejects.toMatchObject({ code: '23503' })
      await expect(add(ingest, 'y', { rule: null })).rejects.toMatchObject({ code: '23514' })
      await expect(add(ingest, 'z', { kind: 'gpa' })).rejects.toMatchObject({ code: '23514' })
    })
    it('lets ingestion redo a draft, but never approve one', async () => {
      await add(ingest, 'spare')
      expect((await ingest`DELETE FROM catalog.requirement WHERE key = 'spare'`).count).toBe(1)
      await expect(ingest`UPDATE catalog.program_version SET status = 'published', reviewed_by = ${reviewer}, reviewed_at = now()`).rejects.toMatchObject({ code: '42501' })
    })
    it('hides drafts and source pages from students', async () => {
      await ingest`INSERT INTO catalog.source_page (url, calendar_term, sha256, content) VALUES ('https://example.com', 1271, ${'a'.repeat(64)}, 'page')`
      await asUser(student, async (tx) => {
        expect(await programs(tx)).toHaveLength(0)
        expect(await tx`SELECT 1 FROM catalog.requirement`).toHaveLength(0)
        expect(await tx`SELECT 1 FROM catalog.source_page`).toHaveLength(0)
        expect((await tx`UPDATE catalog.program_version SET status = 'published'`).count).toBe(0)
      })
      expect(await asUser(reviewer, (tx) => tx`SELECT 1 FROM catalog.source_page`)).toHaveLength(1)
    })
    it('names the person who approved, whoever the request claims', async () => {
      await asUser(reviewer, (tx) => tx`UPDATE catalog.program_version SET status = 'published', reviewed_by = ${student} WHERE id = ${version}`)
      const [v] = await admin`SELECT reviewed_by, reviewed_at FROM catalog.program_version WHERE id = ${version}`
      expect(v!.reviewed_by).toBe(reviewer)
      expect(v!.reviewed_at).toBeInstanceOf(Date)
      expect(await asUser(student, (tx) => programs(tx))).toHaveLength(1)
      expect(await asUser(student, (tx) => tx`SELECT 1 FROM catalog.requirement`)).toHaveLength(2)
    })
    it('refuses to publish with no reviewer', async () => {
      await expect(admin`UPDATE catalog.program_version SET status = 'published' WHERE status = 'draft'`).rejects.toMatchObject({ code: '23514' })
    })
    it('keeps ingestion away from approved rules', async () => {
      expect(await programs(ingest)).toEqual([{ status: 'published' }])
      expect((await ingest`UPDATE catalog.program_version SET status = 'draft' WHERE id = ${version}`).count).toBe(0)
      expect((await ingest`DELETE FROM catalog.requirement WHERE program_version_id = ${version}`).count).toBe(0)
    })
    it('freezes an approved program until it goes back to draft', async () => {
      const edit = (tx: postgres.TransactionSql) => tx`UPDATE catalog.requirement SET label = 'Writing credit' WHERE key = 'writing'`
      await expect(asUser(reviewer, edit)).rejects.toMatchObject({ code: 'WP003' })
      await asUser(reviewer, async (tx) => {
        await tx`UPDATE catalog.program_version SET status = 'draft' WHERE id = ${version}`
        expect((await edit(tx)).count).toBe(1)
        await tx`UPDATE catalog.program_version SET status = 'published' WHERE id = ${version}`
      })
      expect((await asUser(reviewer, (tx) => tx`DELETE FROM catalog.program_version WHERE id = ${version}`)).count).toBe(1)
    })
    it('keeps what a course was in each term', async () => {
      const [c] = await ingest`INSERT INTO catalog.course (subject, number, title, units) VALUES ('BUS', '360W', 'Business Communication', 4) RETURNING id`
      await ingest`INSERT INTO catalog.course_term (course_id, term, title, units, designations, prerequisites, corequisites, sections) VALUES
        (${c!.id}, 1267, 'Business Communication', 4, '{W}', '', '', 6), (${c!.id}, 1271, 'Business Communication', 3, '{W}', '', '', 5)`
      expect(await asUser(student, (tx) => tx`SELECT units::float FROM catalog.course_term ORDER BY term`)).toEqual([{ units: 4 }, { units: 3 }])
      expect((await asUser(student, (tx) => tx`UPDATE catalog.course_term SET units = 9`)).count).toBe(0)
    })
    it('does not claim to know where a typed-in course was taken', async () => {
      await save(api, B, 0, { ...record, profile: { ...record.profile, name: 'From Google' } })
      expect(await admin`SELECT DISTINCT is_transfer FROM student.course_attempt WHERE student_id = ${student} AND raw_code = 'CMPT 120'`).toEqual([{ is_transfer: null }])
    })
  })

  describe('the real rules', () => {
    const publish = async (code: string, term: number, label: string) => {
      const [p] = await admin`INSERT INTO catalog.program (code, name, kind) VALUES (${code}, ${code}, 'major') ON CONFLICT (code) DO UPDATE SET name = excluded.name RETURNING id`
      const [v] = await admin`INSERT INTO catalog.program_version (program_id, calendar_term) VALUES (${p!.id}, ${term}) RETURNING id`
      const [s] = await admin`INSERT INTO catalog.requirement (program_version_id, key, label, kind, source_text, sort) VALUES (${v!.id}, 'core', 'Core', 'section', 'SFU wording', 0) RETURNING id`
      await admin`INSERT INTO catalog.requirement (program_version_id, key, label, kind, rule, uses_courses, parent_id, source_text, sort) VALUES (${v!.id}, 'all', ${label}, 'courses', '{"type":"course","course":"BUS 360W"}', false, ${s!.id}, 'SFU wording', 1)`
      return v!.id as number
    }
    const approve = (v: number, by: string) => admin`UPDATE catalog.program_version SET status = 'published', reviewed_by = ${by} WHERE id = ${v}`
    let by: string
    const mine = async () => (await admin`SELECT p.code, v.calendar_term FROM student.student_program sp JOIN catalog.program p ON p.id = sp.program_id JOIN catalog.program_version v ON v.id = sp.program_version_id ORDER BY 1`).map((r) => [r.code, r.calendar_term])
    const saveB = async (change: Partial<StudentRecord>, admitted = '2024-7') => {
      const { version, record: now } = await load(api, B)
      return save(api, B, version, { ...now!, ...change, profile: { ...now!.profile, admitted } })
    }

    beforeAll(async () => {
      by = (await load(api, GMAIL)).id
      await approve(await publish('fin', 1257, 'Old'), by)
      await approve(await publish('fin', 1271, 'New'), by)
      await publish('secret', 1271, 'Draft')
      const [c] = await admin`SELECT id FROM catalog.course WHERE number = '360W'`
      await admin`INSERT INTO catalog.course_rule (course_id, effective_term, rule, source_text, status, reviewed_by) VALUES (${c!.id}, 1271, '{"type":"units","min":15}', 'SFU wording', 'published', ${by})`
      await admin`INSERT INTO catalog.course_exclusion (course_id, effective_term, blocked_by, only_if, source_text, status, reviewed_by) VALUES (${c!.id}, 1271, '{"courses":["CMNS 1"]}', NULL, 'SFU wording', 'published', ${by}), (${c!.id}, 1271, '{"courses":["DRAFT 1"]}', NULL, 'SFU wording', 'draft', NULL)`
      await admin`INSERT INTO catalog.course (subject, number, title, units, degree_units) VALUES ('BUS', '425', 'Co-op', 3, false)`
      const [h] = await admin`INSERT INTO catalog.course (subject, number, title, units) VALUES ('HIST', '300', 'History', 4) RETURNING id`
      await admin`INSERT INTO catalog.course_term (course_id, term, title, units, designations, prerequisites, corequisites) VALUES (${h!.id}, 1271, 'History', 4, '{}', '45 units', '')`
    })

    it('follow when the student declared, when they say so', async () => {
      await saveB({ programs: ['fin'], admittedTo: {} }, '2025-7')
      expect(await mine()).toEqual([['fin', 1257]])
      await saveB({ programs: ['fin'], admittedTo: { fin: '2027-1' } }, '2025-7')
      expect(await mine()).toEqual([['fin', 1271]])
      await saveB({ programs: ['fin'], admittedTo: { other: '2027-1' } }, '2025-7')
      expect(await mine()).toEqual([['fin', 1257]])
      await saveB({ programs: [], admittedTo: { beedie: '2025-7' } })
    })

    it('give a business concentration its own date, or the one for Beedie', async () => {
      const versions = async (admittedTo: Record<string, string>) => {
        await saveB({ programs: ['bus-major', 'bus-finance'], admittedTo }, '2024-7')
        return Object.fromEntries(await mine())
      }
      for (const code of ['bus-major', 'bus-finance']) for (const term of [1247, 1257, 1271]) await approve(await publish(code, term, 'Any'), by)
      expect(await versions({})).toEqual({ 'bus-major': 1247, 'bus-finance': 1247 })
      expect(await versions({ beedie: '2025-7' })).toEqual({ 'bus-major': 1257, 'bus-finance': 1257 })
      expect(await versions({ beedie: '2025-7', 'bus-finance': '2027-1' })).toEqual({ 'bus-major': 1257, 'bus-finance': 1271 })
      await saveB({ programs: [], admittedTo: { beedie: '2025-7' } })
      await admin`DELETE FROM catalog.program_version v USING catalog.program p WHERE p.id = v.program_id AND p.code LIKE 'bus-%'`
      await admin`DELETE FROM catalog.program WHERE code LIKE 'bus-%'`
    })

    it('are the same for everyone, with no drafts and none of SFU’s wording', async () => {
      const c = await loadCatalog(api)
      expect(c.programs.map((p) => [p.code, p.calendar_term, p.requirements.map((r) => [r.key, r.parent, r.rule?.type])])).toEqual([
        ['fin', '2025-7', [['core', undefined, undefined], ['all', 'core', 'course']]], ['fin', '2027-1', [['core', undefined, undefined], ['all', 'core', 'course']]]])
      expect(c.courses.find((x) => x.code === 'BUS 360W')).toEqual({ code: 'BUS 360W', title: 'Business Communication', credits: 4, designations: [], terms: ['2027-1', '2026-7'], prereq: { type: 'units', min: 15 } })
      expect(c.courses.find((x) => x.code === 'HIST 300')).toMatchObject({ unchecked: true })
      expect(c.courses.find((x) => x.code === 'BUS 425')).not.toHaveProperty('unchecked')
      expect(c.noCredit).toEqual({ 'BUS 360W': [{ blocked_by: { courses: ['CMNS 1'] } }] })
      expect(c.noDegreeUnits).toEqual(['BUS 425'])
      expect(JSON.stringify(c)).not.toContain('SFU wording')
      expect(JSON.stringify(c)).not.toMatch(/secret|DRAFT/)
    })
    it('give a course card the newest description and components SFU has published', async () => {
      const of = (code: string) => createCourseHandler(api)(new Request(`http://x/api/course?${new URLSearchParams({ code })}`))
      await admin`UPDATE catalog.course_term t SET description = CASE term WHEN 1267 THEN 'Fall words' ELSE '' END, components = CASE term WHEN 1267 THEN '{LAB,LEC}'::text[] END
        FROM catalog.course c WHERE c.id = t.course_id AND c.number = '360W'`
      expect(await (await of('BUS 360W')).json()).toEqual({ description: 'Fall words', components: ['LAB', 'LEC'] })
      await admin`UPDATE catalog.course_term SET description = 'Spring words' WHERE term = 1271`
      expect((await loadCourse(api, 'BUS', '360W')).description).toBe('Spring words')
      expect(await (await of('BUS 999')).json()).toEqual({ description: null, components: [] })
      expect((await of("BUS 1' OR 1=1")).status).toBe(400)
    })
    it('can be cached, but an error never is', async () => {
      expect((await createCatalogHandler(api)()).headers.get('cache-control')).toContain('s-maxage')
      const broken = connect('postgres://nobody:x@127.0.0.1:1/x')
      const res = await createCatalogHandler(broken)()
      await broken.end()
      expect([res.status, res.headers.get('cache-control')]).toEqual([500, 'no-store'])
    })
    it('link a student to the calendar nearest when they started', async () => {
      await saveB({ programs: ['fin'] }, '2026-7')
      expect(await mine()).toEqual([['fin', 1257]])
      await saveB({ programs: ['fin'] }, '2027-4')
      expect(await mine()).toEqual([['fin', 1271]])
      await saveB({ programs: ['fin'] }, '2024-7')
      expect(await mine()).toEqual([['fin', 1257]])
      expect((await load(api, B)).record!.programs).toEqual(['fin'])
    })
    it('stay put when an older tab saves without them', async () => {
      await saveB({ programs: undefined })
      expect(await mine()).toEqual([['fin', 1257]])
      await saveB({ admittedTo: undefined })
      expect((await load(api, B)).record!.admittedTo).toEqual({ beedie: '2025-7' })
    })
    it.each([['a draft', 'secret'], ['a made-up program', 'nope']])('refuse %s, and save nothing', async (_, code) => {
      const before = (await load(api, B)).version
      await expect(saveB({ programs: ['fin', code] })).rejects.toBeInstanceOf(BadRecord)
      expect((await load(api, B)).version).toBe(before)
      expect(await mine()).toEqual([['fin', 1257]])
    })
    it('can be cleared', async () => {
      await saveB({ programs: [] })
      expect(await mine()).toEqual([])
    })
    it('label an SFU course by the term it was taken', async () => {
      await admin`UPDATE catalog.course_term SET designations = '{}' WHERE term = 1271`
      const took = (term: string) => ({ code: 'BUS 360W', title: 'x', credits: 4, term, state: 'completed' as const, grade: 'B' as const, atSfu: true })
      await saveB({ attempts: [took('2026-7'), took('2027-1'), took('2020-1')] })
      const got = (await load(api, B)).record!.attempts
      expect(got.map((a) => [a.term, a.designations])).toEqual([['2026-7', ['W']], ['2027-1', []], ['2020-1', undefined]])
      expect(await admin`SELECT 1 FROM student.course_attempt WHERE designations IS NOT NULL`.then((r) => r.length)).toBeLessThan(3)
    })
  })

  it('takes feedback without a sign-in, keeps it unreadable, and stops a flood', async () => {
    const send = () => createFeedbackHandler(api)(new Request('http://x', { method: 'POST', body: '{"message":"Hi","email":"a@b.ca"}' })).then((r) => r.status)
    expect(await send()).toBe(201)
    expect(await admin`SELECT message, email FROM student.feedback`).toEqual([{ message: 'Hi', email: 'a@b.ca' }])
    await expect(api`SELECT 1 FROM student.feedback`).rejects.toMatchObject({ code: '42501' })
    await expect(ingest`SELECT student.send_feedback('x', NULL)`).rejects.toMatchObject({ code: '42501' })
    await admin`INSERT INTO student.feedback (message) SELECT 'x' FROM generate_series(1, 59)`
    expect(await send()).toBe(429)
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
