import type { AutoSettings } from '../src/engine/autoplan'
import type { Attempt } from '../src/engine/types'

// What the browser and the API send each other. Imports in server/ and api/ need the
// .js ending, because Vercel runs these files as plain ES modules.

/** The part of the app's state that is saved. */
export type StudentRecord = {
  profile: { name: string; preferred: string; studentNumber: string; admitted: string; graduation: string; transferCredits: number }
  attempts: Attempt[]
  coop: Record<string, { course: string | null }>
  overrides: Record<string, string>
  /** Auto plan's settings, the choices it left open, and how terms are ordered. Its courses are drafts in `attempts`. */
  auto: AutoSettings
  /** Codes of the student's programs, like bus-major. Missing leaves the saved ones alone. */
  programs?: string[]
  /** When they got into a faculty or program, if that isn't when they got into SFU. */
  admittedTo?: Record<string, string>
}
export type Me = {
  /** Our own user id, never the sign-in service's. */
  id: string
  name: string
  version: number
  /** null until the student finishes setting up. */
  record: StudentRecord | null
}

export class BadRecord extends Error {}

const GRADES = ['A+', 'A', 'A-', 'B+', 'B', 'B-', 'C+', 'C', 'C-', 'D', 'F', 'P', 'CR', 'CC', 'TR', 'FD', 'N'] as const satisfies Attempt['grade'][]
const TERM = /^20([0-3]\d|4[0-5])-[147]$/
/** Transfer credit can be for a level instead of a course, like BISC 1XX, and more than once. */
const CODE = /^[A-Z]{2,5} (\d{3}[A-Z]?|\d[\dX]X( \(\d\))?)$/
const LABELS = ['W', 'Q', 'B-Hum', 'B-Soc', 'B-Sci']
const PROGRAM = /^[a-z][a-z0-9-]{1,39}$/
const MAX_PROGRAMS = 8
const MAX_ITEMS = 300
const MAX_COOPS = 5

type Fields = Record<string, unknown>
const isObject = (v: unknown): v is Fields => typeof v === 'object' && v !== null && !Array.isArray(v)

// Messages name the field, never its value, so they are safe to log.
function object(v: unknown, field: string): Fields {
  if (!isObject(v)) throw new BadRecord(`${field} must be an object`)
  return v
}
function text(v: unknown, field: string, max = 200): string {
  if (typeof v !== 'string' || v.trim().length > max || v.includes('\0')) throw new BadRecord(`${field} must be text up to ${max} characters`)
  return v.trim()
}
function units(v: unknown, field: string, max: number): number {
  const n = typeof v === 'number' ? Math.round(v * 10) / 10 : NaN
  if (!(n >= 0 && n <= max)) throw new BadRecord(`${field} must be between 0 and ${max}`)
  return n
}
function term(v: unknown, field: string): string {
  if (typeof v !== 'string' || !TERM.test(v)) throw new BadRecord(`${field} must be a term`)
  return v
}
function entries(v: unknown, field: string): [string, unknown][] {
  const list = Object.entries(object(v, field))
  if (list.length > MAX_ITEMS) throw new BadRecord(`${field} has too many entries`)
  return list
}

/** Missing when a tab opened before auto plan existed saves. */
function autoPlan(v: unknown): StudentRecord['auto'] {
  const { on = false, summers = false, coops = 0, load = 15, slots = [], added = [], coopTerms = [], order = [] } = v === undefined ? {} : object(v, 'auto plan')
  if (typeof on !== 'boolean' || typeof summers !== 'boolean') throw new BadRecord('auto plan choices must be true or false')
  if (typeof coops !== 'number' || !Number.isInteger(coops) || coops < 0 || coops > MAX_COOPS) throw new BadRecord(`auto plan co-op terms must be between 0 and ${MAX_COOPS}`)
  if (typeof load !== 'number' || ![9, 12, 15, 18].includes(load)) throw new BadRecord('auto plan course load is unknown')
  const list = (x: unknown, field: string, max: number): unknown[] => {
    if (!Array.isArray(x) || x.length > max) throw new BadRecord(`${field} must be a list of up to ${max}`)
    return x
  }
  return {
    on, summers, coops, load,
    slots: list(slots, 'open choices', 100).flatMap((x) => {
      const s = object(x, 'open choice')
      // Saved by a version that let choices wait outside a term.
      if (s.term === null) return []
      return [{ code: text(s.code, 'open choice code', 40), area: text(s.area, 'open choice area'), from: text(s.from, 'open choice requirement', 120), credits: units(s.credits, 'open choice credits', 15), term: term(s.term, 'open choice term') }]
    }),
    added: list(added, 'planned courses', MAX_ITEMS).map((x) => text(x, 'planned course', 40)),
    coopTerms: list(coopTerms, 'planned co-op terms', 60).map((x) => term(x, 'planned co-op term')),
    order: list(order, 'course order', MAX_ITEMS * 2).map((x) => text(x, 'course order', 40)),
  }
}

function programs(v: unknown): string[] | undefined {
  if (v === undefined) return undefined
  if (!Array.isArray(v) || v.length > MAX_PROGRAMS || !v.every((p) => typeof p === 'string' && PROGRAM.test(p)) || new Set(v).size !== v.length)
    throw new BadRecord(`programs must be a list of up to ${MAX_PROGRAMS} program codes`)
  return v
}

function admissions(v: unknown): Record<string, string> {
  const list = entries(v, 'program admission')
  if (list.length > MAX_PROGRAMS || !list.every(([k]) => PROGRAM.test(k))) throw new BadRecord('program admission has unknown programs')
  return Object.fromEntries(list.map(([k, t]) => [k, term(t, 'program admission term')]))
}

function attempt(v: unknown): Attempt {
  const a = object(v, 'course')
  if (typeof a.code !== 'string' || !CODE.test(a.code)) throw new BadRecord('course code must look like CMPT 225')
  if (a.state !== 'completed' && a.state !== 'enrolled' && a.state !== 'draft') throw new BadRecord('course state is unknown')
  const credits = units(a.credits, 'course credits', 15)
  const base = { code: a.code, title: text(a.title, 'course title'), credits, state: a.state as Attempt['state'] }
  if (a.state === 'draft') return { ...base, term: a.term === null ? null : term(a.term, 'course term') }
  if (a.state === 'enrolled') return { ...base, term: term(a.term, 'course term') }
  const grade = GRADES.find((g) => g === a.grade)
  if (!grade) throw new BadRecord('completed course needs a grade')
  if (a.atSfu !== undefined && typeof a.atSfu !== 'boolean') throw new BadRecord('where a course was taken must be true or false')
  if (grade === 'TR' && a.atSfu !== false) throw new BadRecord('test credit can’t be a course taken at SFU')
  const taken = { ...base, term: term(a.term, 'course term'), grade, ...(a.atSfu !== undefined && { atSfu: a.atSfu }) }
  // Labels for SFU courses come from the catalog, so a request can't make them up.
  if (a.atSfu !== false || a.designations === undefined) return taken
  if (!Array.isArray(a.designations) || !a.designations.every((d) => LABELS.includes(d as string))) throw new BadRecord('course labels are unknown')
  return { ...taken, designations: [...new Set(a.designations as string[])] }
}

/** Copies only known fields, so a request can't set things like where a grade came from. */
export function parseRecord(v: unknown): StudentRecord {
  const r = object(v, 'record')
  const p = object(r.profile, 'profile')
  const name = text(p.name, 'name')
  if (!name) throw new BadRecord('name is required')
  const studentNumber = text(p.studentNumber, 'student number').replace(/\s/g, '')
  if (studentNumber && !/^\d{9}$/.test(studentNumber)) throw new BadRecord('student number must have 9 digits')
  if (!Array.isArray(r.attempts) || r.attempts.length > MAX_ITEMS) throw new BadRecord('courses must be a list')
  const attempts = r.attempts.map(attempt)
  if (new Set(attempts.map((a) => `${a.code}|${a.term}`)).size !== attempts.length)
    throw new BadRecord('the same course is listed twice in one term')
  return {
    profile: {
      name, studentNumber,
      preferred: text(p.preferred, 'preferred name'),
      admitted: term(p.admitted, 'admission term'),
      graduation: p.graduation === '' ? '' : term(p.graduation, 'graduation term'),
      transferCredits: units(p.transferCredits ?? 0, 'transfer credits', 200),
    },
    attempts,
    coop: Object.fromEntries(entries(r.coop, 'co-op terms').map(([t, c]) => {
      const course = object(c, 'co-op term').course
      return [term(t, 'co-op term'), { course: course === null ? null : text(course, 'co-op course', 80) }]
    })),
    overrides: Object.fromEntries(entries(r.overrides, 'moved courses').map(([k, area]) => [text(k, 'moved course', 80), text(area, 'area', 80)])),
    auto: autoPlan(r.auto),
    ...(r.programs !== undefined && { programs: programs(r.programs) }),
    ...(r.admittedTo !== undefined && { admittedTo: admissions(r.admittedTo) }),
  }
}
