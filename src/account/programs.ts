import type { TermId } from '../engine/types'

/** `admittedTo` holds when a student got into Beedie, or declared a major or concentration, by its code. */
export type Choice = { programs: string[]; admittedTo: Record<string, TermId> }

/** Being in any business program means the student was admitted to Beedie. */
const inBeedie = (programs: string[]) => programs.some((p) => p.startsWith('bus-') && p !== 'bus-minor')
/** The computing major a student is in, BSc or BA. */
export const computingMajor = (programs: string[]) => programs.find((p) => p === 'cmpt-bsc' || p === 'cmpt-ba')

/** What the rules need to know about where a student is enrolled, and since when. */
export function standing({ programs, admittedTo }: Choice, admitted: TermId): { programs: string[]; admitted: Record<string, TermId> } {
  const computing = computingMajor(programs)
  const mine = {
    // SFU's course rules just say "computing science major", whichever degree.
    programs: computing ? [...programs, 'computing-science-major'] : programs,
    admitted: { sfu: admitted, ...admittedTo, ...(computing && admittedTo[computing] && { 'computing-science-major': admittedTo[computing] }) },
  }
  if (!inBeedie(programs)) return mine
  const { beedie } = admittedTo
  // SFU writes "business majors admitted before Fall 2022", which is the same date as getting into Beedie.
  return { programs: [...mine.programs, 'beedie'], admitted: { ...mine.admitted, ...(beedie && { 'bus-major': beedie }) } }
}
export const asksBeedie = inBeedie

/**
 * When the student's own rules for a program were set. `exact` is what they told us. `earliest` is the first term it could have been:
 * nobody declares a business concentration before getting into Beedie, or anything before getting into SFU.
 * server/db.ts picks the same calendar.
 */
export function declaredIn(code: string, admittedTo: Record<string, TermId>, admitted: TermId): { exact?: TermId; earliest: TermId } {
  const exact = admittedTo[code] ?? (code === 'bus-major' ? admittedTo.beedie : undefined)
  const earliest = exact ?? (code.startsWith('bus-') && code !== 'bus-minor' ? admittedTo.beedie : undefined) ?? admitted
  return { ...(exact && { exact }), earliest }
}

/** SFU's computing minor is for students whose major is outside computing. */
export const minorFits = (minor: string, programs: string[]) => !(minor === 'cmpt-minor' && computingMajor(programs))
