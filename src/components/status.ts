import type { Status } from '../engine/types'

export const STATUS: Record<Status, { label: string; tone: 'done' | 'now' | 'plan' | 'low' | 'none' }> = {
  met: { label: 'Completed', tone: 'done' },
  in_progress: { label: 'In progress', tone: 'now' },
  planned: { label: 'Planned', tone: 'plan' },
  low_grade: { label: 'Low grade', tone: 'low' },
  needs_advisor: { label: 'Ask an advisor', tone: 'now' },
  missing: { label: 'Not taken', tone: 'none' },
}

/** For a whole requirement, which often isn't a course. */
export const AREA_STATUS: Record<Status, string> = {
  met: 'Done', in_progress: 'In progress', planned: 'Planned', low_grade: 'Grade too low', needs_advisor: 'Ask an advisor', missing: 'Not done',
}
