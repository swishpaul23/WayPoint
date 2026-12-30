import type { Attempt, Filter, Grade } from './types'

export const POINTS: Record<Grade, number> = {
  'A+': 4.33, A: 4, 'A-': 3.67,
  'B+': 3.33, B: 3, 'B-': 2.67,
  'C+': 2.33, C: 2, 'C-': 1.67,
  D: 1, F: 0,
}

/** Best to worst. */
export const GRADES = Object.keys(POINTS) as Grade[]

export const meetsGrade = (grade: Grade, min: Grade) => POINTS[grade] >= POINTS[min]

export const subjectOf = (code: string) => code.split(' ')[0] ?? ''
export const levelOf = (code: string) => Number(code.match(/\d+/)?.[0] ?? 0)

export function matches(code: string, f: Filter = {}): boolean {
  if (f.exclude?.includes(code)) return false
  if (f.courses && !f.courses.includes(code)) return false
  if (f.subjects && !f.subjects.includes(subjectOf(code))) return false
  if (f.level_min !== undefined && levelOf(code) < f.level_min) return false
  if (f.level_max !== undefined && levelOf(code) > f.level_max) return false
  return true
}

/** For repeated courses keep the higher grade; on a tie, the latest attempt. */
export function countedAttempts(attempts: Attempt[]): Attempt[] {
  const best = new Map<string, Attempt>()
  for (const a of attempts) {
    if (a.state !== 'completed' || !a.grade) continue
    const seen = best.get(a.code)
    const diff = seen?.grade ? POINTS[a.grade] - POINTS[seen.grade] : 1
    if (diff > 0 || (diff === 0 && (a.term ?? '') > (seen?.term ?? ''))) best.set(a.code, a)
  }
  return [...best.values()]
}

/** Unrounded. null when nothing graded matches. */
export function gpa(attempts: Attempt[], filter?: Filter): number | null {
  const graded = countedAttempts(attempts).filter((a) => matches(a.code, filter))
  const units = graded.reduce((n, a) => n + a.credits, 0)
  if (!units) return null
  return graded.reduce((n, a) => n + POINTS[a.grade!] * a.credits, 0) / units
}

export const earnedCredits = (attempts: Attempt[]) =>
  countedAttempts(attempts).filter((a) => a.grade !== 'F').reduce((n, a) => n + a.credits, 0)

/**
 * Lowest letter which, earned in every remaining course, brings the GPA to the target.
 * Returns null when even A+ is not enough.
 */
export function gradeNeeded(attempts: Attempt[], remainingCredits: number, target: number, filter?: Filter): Grade | null {
  const graded = countedAttempts(attempts).filter((a) => matches(a.code, filter))
  const units = graded.reduce((n, a) => n + a.credits, 0)
  const points = graded.reduce((n, a) => n + POINTS[a.grade!] * a.credits, 0)
  const reaches = (g: Grade) =>
    (points + POINTS[g] * remainingCredits) / (units + remainingCredits) >= target - 1e-9
  return [...GRADES].reverse().find(reaches) ?? null
}
