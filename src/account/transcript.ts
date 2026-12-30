import { ALL_GRADES } from '../engine/grades'
import { termName } from '../engine/terms'
import type { Attempt, TermId } from '../engine/types'

/** What POST /api/upload sends back. See ingestion/transcript/parse.py. */
export type Transcript = {
  issued: string | null
  first_term: TermId
  program: string | null
  transfer_units: number
  test_units: number
  attempts: { code: string; title: string; term: TermId; state: 'completed' | 'enrolled'; units_attempted: number; grade: string | null }[]
  issues: { code: string; term?: TermId; course?: string; page?: number }[]
}

export type ReadResult = {
  attempts: Attempt[]
  admitted: TermId
  transferCredits: number
  program: string
  /** Things for the student to check, in plain words. */
  checks: string[]
}

/** Turns a transcript into the app's courses. Anything it can't place is listed in `checks`, never dropped silently. */
export function fromTranscript(t: Transcript, current: TermId): ReadResult {
  const checks: string[] = []
  const attempts: Attempt[] = []
  for (const a of t.attempts) {
    // Units attempted, not earned: an F earns none but still counts in the GPA.
    const base = { code: a.code, title: a.title, credits: a.units_attempted, term: a.term }
    if (a.state === 'enrolled') {
      // Registered for a later term, so it belongs in the plan.
      attempts.push({ ...base, state: a.term > current ? 'draft' : 'enrolled' })
      if (a.term < current) checks.push(`${a.code} from ${termName(a.term)} has no grade yet, so it shows as in progress.`)
      continue
    }
    const grade = ALL_GRADES.find((g) => g === a.grade)
    if (grade) attempts.push({ ...base, state: 'completed', grade })
    else checks.push(`${a.code} from ${termName(a.term)} is marked ${a.grade}, so we left it out.`)
  }
  for (const i of t.issues) {
    if (i.code === 'check_grade') continue // covered above
    const where = i.term ? termName(i.term) : ''
    const text = i.code === 'grade_points_mismatch' ? `The grade for ${i.course} in ${where} may be wrong.`
      : i.code === 'unread_line' ? `We couldn’t read a line on page ${i.page}.`
      : `The courses for ${where} don’t add up to the totals on your transcript.`
    if (!checks.includes(text)) checks.push(text)
  }
  return { attempts, admitted: t.first_term, transferCredits: t.transfer_units + t.test_units, program: t.program ?? '', checks }
}

/** A newer transcript replaces past and current courses. Planned ones stay unless it now lists them. */
export function mergePlan(read: Attempt[], existing: Attempt[]): Attempt[] {
  const settled = new Set(read.filter((a) => a.state !== 'completed').map((a) => a.code))
  const placed = new Set(read.map((a) => `${a.code}|${a.term}`))
  return [...read, ...existing.filter((a) => a.state === 'draft' && !settled.has(a.code) && !placed.has(`${a.code}|${a.term}`))]
}
