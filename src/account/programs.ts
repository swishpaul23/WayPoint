import type { TermId } from '../engine/types'

/** `admittedTo` holds when a student got into Beedie, or declared a major or concentration, by its code. */
export type Choice = { programs: string[]; admittedTo: Record<string, TermId> }

/** Being in any business program means the student was admitted to Beedie. */
const inBeedie = (programs: string[]) => programs.some((p) => p.startsWith('bus-') && p !== 'bus-minor')
/** The computing major a student is in, BSc or BA. */
export const computingMajor = (programs: string[]) => programs.find((p) => p === 'cmpt-bsc' || p === 'cmpt-ba')

/** What SFU's course rules call a major, where that isn't its code here. They say "computing science major", whichever degree. */
const SFU_NAME: Record<string, string> = { 'cmpt-bsc': 'computing-science-major', 'cmpt-ba': 'computing-science-major', 'crim-ba': 'criminology-major',
  'bphy-bsc': 'bpk-major', 'kin-bsc': 'bpk-major', 'bisc-bsc': 'biology-major' }

/** What the rules need to know about where a student is enrolled, and since when. */
export function standing({ programs, admittedTo }: Choice, admitted: TermId): { programs: string[]; admitted: Record<string, TermId> } {
  const named = programs.filter((p) => SFU_NAME[p])
  const mine = {
    programs: [...programs, ...named.map((p) => SFU_NAME[p]!)],
    admitted: { sfu: admitted, ...admittedTo, ...Object.fromEntries(named.flatMap((p) => (admittedTo[p] ? [[SFU_NAME[p]!, admittedTo[p]]] : []))) },
  }
  if (!inBeedie(programs)) return mine
  const { beedie } = admittedTo
  // SFU writes "business majors admitted before Fall 2022", which is the same date as getting into Beedie.
  return { programs: [...mine.programs, 'beedie'], admitted: { ...mine.admitted, ...(beedie && { 'bus-major': beedie }) } }
}
export const asksBeedie = inBeedie

/**
 * When the student's own rules for a program were set. `exact` is what they told us. `earliest` is the first term it could have been:
 * nobody declares a concentration before its major, a business one before getting into Beedie, or anything before getting into SFU.
 * server/db.ts picks the same calendar.
 */
export function declaredIn(code: string, admittedTo: Record<string, TermId>, admitted: TermId): { exact?: TermId; earliest: TermId } {
  const exact = admittedTo[code] ?? (code === 'bus-major' ? admittedTo.beedie : undefined)
  const major = Object.keys(admittedTo).find((k) => code.startsWith(`${k}-`))
  const earliest = exact ?? (major && admittedTo[major]) ?? (code.startsWith('bus-') && code !== 'bus-minor' ? admittedTo.beedie : undefined) ?? admitted
  return { ...(exact && { exact }), earliest }
}

/** Economics (BSc) and Economics (BA) are the same subject, so switching keeps the date. */
export const sameSubject = (a?: string, b?: string) => !!a && !!b && a.replace(/-(bsc|ba)$/, '') === b.replace(/-(bsc|ba)$/, '')

/** SFU's computing minor is for students whose major is outside computing. */
export const minorFits = (minor: string, programs: string[]) => !(minor === 'cmpt-minor' && computingMajor(programs))
