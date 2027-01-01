import type { Attempt, Filter, Grade, Mark } from './types'

export const POINTS: Record<Grade, number> = {
  'A+': 4.33, A: 4, 'A-': 3.67,
  'B+': 3.33, B: 3, 'B-': 2.67,
  'C+': 2.33, C: 2, 'C-': 1.67,
  D: 1, F: 0,
}

/** Best to worst. */
export const GRADES = Object.keys(POINTS) as Grade[]

/** Marks without a letter. null means it gives credit but stays out of the GPA. */
const MARKS: Record<Mark, number | null> = { P: null, CR: null, CC: null, TR: null, FD: 0, N: 0 }
export const ALL_GRADES = [...GRADES, ...(Object.keys(MARKS) as Mark[])]

export const pointsOf = (g: Grade | Mark): number | null => (g in POINTS ? POINTS[g as Grade] : MARKS[g as Mark])
export const failed = (g: Grade | Mark) => pointsOf(g) === 0
/** For choosing between attempts only: a pass without a letter ranks with the lowest pass. */
const worth = (g: Grade | Mark) => pointsOf(g) ?? POINTS.D
export const beats = (a: Grade | Mark, b: Grade | Mark) => worth(a) - worth(b)

/** null when it can't be told: a pass mark doesn't say whether it reaches a grade above D. */
export function meetsGrade(grade: Grade | Mark, min: Grade): boolean | null {
  const points = pointsOf(grade)
  if (points === null) return POINTS[min] <= POINTS.D ? true : null
  return points >= POINTS[min]
}

/**
 * As above, for one course on a record. Some marks do say which grade they stand for:
 * for Fall 2023 only, SFU let students swap a letter for P (C- or higher) or CR (D), and P met minimum grades,
 * program requirements and WQB. SFU's own Progress Report counts exam credit (TR) where a C- is needed.
 */
export function attemptMeets({ grade, term, atSfu }: Pick<Attempt, 'grade' | 'term' | 'atSfu'>, min: Grade): boolean | null {
  const swapped = term === '2023-7' && atSfu !== false
  if (swapped && grade === 'CR') return meetsGrade('D', min)
  if (grade === 'TR' || (swapped && grade === 'P')) return meetsGrade('C-', min) || null
  return meetsGrade(grade!, min)
}

export const subjectOf = (code: string) => code.split(' ')[0] ?? ''
/** "BISC 1XX" is transfer credit at the 100 level. */
export const levelOf = (code: string) => Number(code.match(/\d[\dX]*/)?.[0].replaceAll('X', '0') ?? 0)

export function matches({ code, designations, credits }: Pick<Attempt, 'code' | 'designations' | 'credits'>, f: Filter = {}): boolean {
  if (f.units_min !== undefined && credits < f.units_min) return false
  if (f.exclude?.includes(code)) return false
  if (f.plus?.includes(code)) return true
  if (f.courses && !f.courses.includes(code)) return false
  if (f.subjects && !f.subjects.includes(subjectOf(code))) return false
  if (f.exclude_subjects?.includes(subjectOf(code))) return false
  if (f.designations && !f.designations.some((d) => designations?.includes(d))) return false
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
    const diff = seen?.grade ? beats(a.grade, seen.grade) : 1
    if (diff > 0 || (diff === 0 && (a.term ?? '') > (seen?.term ?? ''))) best.set(a.code, a)
  }
  return [...best.values()]
}

/** Grades from another school stay out of an SFU GPA. */
const inGpa = (a: Attempt, filter?: Filter) => a.atSfu !== false && matches(a, filter) && pointsOf(a.grade!) !== null

/** Unrounded. null when nothing graded matches. */
export function gpa(attempts: Attempt[], filter?: Filter): number | null {
  const graded = countedAttempts(attempts).filter((a) => inGpa(a, filter))
  const units = graded.reduce((n, a) => n + a.credits, 0)
  if (!units) return null
  return graded.reduce((n, a) => n + pointsOf(a.grade!)! * a.credits, 0) / units
}

export const earnedCredits = (attempts: Attempt[]) =>
  countedAttempts(attempts).filter((a) => !failed(a.grade!)).reduce((n, a) => n + a.credits, 0)

/**
 * Lowest letter which, earned in every remaining course, brings the GPA to the target.
 * Returns null when even A+ is not enough.
 */
export function gradeNeeded(attempts: Attempt[], remainingCredits: number, target: number, filter?: Filter): Grade | null {
  const graded = countedAttempts(attempts).filter((a) => inGpa(a, filter))
  const units = graded.reduce((n, a) => n + a.credits, 0)
  const points = graded.reduce((n, a) => n + pointsOf(a.grade!)! * a.credits, 0)
  const reaches = (g: Grade) =>
    (points + POINTS[g] * remainingCredits) / (units + remainingCredits) >= target - 1e-9
  return [...GRADES].reverse().find(reaches) ?? null
}
