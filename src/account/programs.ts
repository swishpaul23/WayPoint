import type { TermId } from '../engine/types'

export type Choice = { programs: string[]; admittedTo: Record<string, TermId> }

/** Being in any business program means the student was admitted to Beedie. */
const inBeedie = (programs: string[]) => programs.some((p) => p.startsWith('bus-') && p !== 'bus-minor')

/** What the rules need to know about where a student is enrolled, and since when. */
export function standing({ programs, admittedTo }: Choice, admitted: TermId): { programs: string[]; admitted: Record<string, TermId> } {
  if (!inBeedie(programs)) return { programs, admitted: { sfu: admitted, ...admittedTo } }
  const { beedie } = admittedTo
  // SFU writes "business majors admitted before Fall 2022", which is the same date as getting into Beedie.
  return { programs: [...programs, 'beedie'], admitted: { sfu: admitted, ...admittedTo, ...(beedie && { 'bus-major': beedie }) } }
}
export const asksBeedie = inBeedie
