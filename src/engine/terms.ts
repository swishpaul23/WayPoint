import type { TermId } from './types'

const SEASON: Record<string, string> = { '1': 'Spring', '4': 'Summer', '7': 'Fall' }

export function termName(id: TermId): string {
  const [year, season = ''] = id.split('-')
  return `${SEASON[season]} ${year}`
}

const STEP: Record<string, string> = { '1': '4', '4': '7', '7': '1' }

export function nextTerm(id: TermId): TermId {
  const [year, season = ''] = id.split('-')
  return `${season === '7' ? Number(year) + 1 : year}-${STEP[season]}`
}

/** Every term from start to end, both included. */
export function termRange(start: TermId, end: TermId): TermId[] {
  const out: TermId[] = []
  for (let t = start; t <= end; t = nextTerm(t)) out.push(t)
  return out
}
