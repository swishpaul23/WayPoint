import { describe, expect, it } from 'vitest'
import type { AuditArea, AuditProgram } from '../engine/audit'
import { boxOf, layoutGraph } from './graphLayout'

const area = (id: string, courses: number, children: AuditArea[] = []) => ({
  id, name: `Area ${id}`, done: 3, need: courses * 3, children, reasons: [],
  courses: Array.from({ length: courses }, (_, i) => ({ code: `CMPT ${100 + i}`, status: 'met' })),
}) as unknown as AuditArea
const programs = [
  { id: 'major', name: 'Computer Science major', done: 3, need: 120, areas: [area('core', 0, [area('low', 7), area('up', 6)]), area('math', 7), area('gen', 13), area('free', 6)] },
  { id: 'minor', name: 'Business minor', done: 3, need: 15, areas: [area('b1', 3), area('b2', 2)] },
] as unknown as AuditProgram[]

describe('requirement graph layout', () => {
  for (const width of [680, 900, 1144, 1480]) for (const closed of [[], ['gen'], ['major'], ['major', 'minor']]) {
    it(`keeps labels apart and centred at ${width}px with ${closed.join(' and ') || 'nothing'} folded`, () => {
      const g = layoutGraph(programs, new Set(closed), width)
      const boxes = g.nodes.map((n) => { const b = boxOf(n); return { id: n.id, l: n.x - b.half, r: n.x + b.half, t: n.y - b.up, b: n.y + b.down } })
      const hits = boxes.flatMap((a, i) => boxes.slice(i + 1).filter((b) => a.r - b.l > 1 && b.r - a.l > 1 && a.b - b.t > 1 && b.b - a.t > 1).map((b) => `${a.id} on ${b.id}`))
      expect(hits).toEqual([])
      const left = Math.min(...boxes.map((b) => b.l)), right = Math.max(...boxes.map((b) => b.r))
      expect(left).toBeGreaterThanOrEqual(0)
      expect(right).toBeLessThanOrEqual(g.width)
      expect(left).toBeCloseTo(g.width - right, 3)
    })
  }
  it('draws the same picture every time', () => {
    expect(layoutGraph(programs, new Set(), 1144)).toEqual(layoutGraph(programs, new Set(), 1144))
  })
})
