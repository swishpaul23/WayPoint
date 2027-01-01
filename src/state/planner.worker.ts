import type { Catalog } from '../../server/catalog'
import { setCatalog } from '../data/catalog'
import { checkPlan, type Wanted } from './createPlan'
import { needsOf } from './needs'
import type { Planned } from './planning'

export type Ask = { kind: 'check'; student: Planned; want: Wanted } | { kind: 'needs'; student: Planned }
export type ToWorker = { catalog: Catalog } | { id: number; ask: Ask }

export const answer = (ask: Ask) => (ask.kind === 'check' ? checkPlan(ask.student, ask.want) : needsOf(ask.student))

// Planning a degree can take a second. Here it can't freeze the page.
self.onmessage = ({ data }: MessageEvent<ToWorker>) => {
  if ('catalog' in data) return setCatalog(data.catalog)
  try {
    self.postMessage({ id: data.id, result: answer(data.ask) })
  } catch (e) {
    self.postMessage({ id: data.id, error: (e as Error).message })
  }
}
