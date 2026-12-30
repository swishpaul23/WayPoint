import { creditsOf } from '../data/catalog'
import { stillToChoose, tally, unfinished, type AuditArea, type AuditProgram } from '../engine/audit'
import type { Status } from '../engine/types'
import { AREA_STATUS, STATUS } from './status'

export type GraphNode = {
  id: string
  parent?: string
  x: number
  y: number
  r: number
  kind: 'root' | 'area' | 'group' | 'course'
  label: string
  count?: string
  tone?: string
  status?: Status
  code?: string
}

/** Below this the labels no longer fit side by side, so small screens scroll instead. */
export const MIN_WIDTH = 680
/** From here up, programs sit next to each other. */
const SIDE_BY_SIDE = 1000
const MARGIN = 16
const GAP = 24
const STEPS = 420
/** Resting distance from a node to its parent. */
const REACH = { root: 0, area: 180, group: 142, course: 118 }

/** Space a node takes up, with its label. `up` and `down` are measured from the ball's centre. */
export function boxOf(n: GraphNode) {
  const letter = n.kind === 'course' ? 7.4 : 8.4
  const text = (n.label.length + (n.kind === 'course' ? 0 : 2)) * letter
  return { half: Math.max(n.r * 2, text) / 2 + GAP / 2, up: n.r + GAP / 2, down: n.r + (n.count ? 38 : 21) + GAP / 2 }
}

/** Lays out each program on its own, side by side, or stacked when there isn't room. Same input, same picture. */
export function layoutGraph(programs: AuditProgram[], closed: Set<string>, available: number) {
  const width = Math.max(MIN_WIDTH, available)
  const slots = slotsWith(closed)
  const sizes = programs.map((p) => (closed.has(p.id) ? 4 : p.areas.reduce((s, a) => s + slots(a), 0)) + 5)
  const total = sizes.reduce((s, n) => s + n, 0)
  const beside = width >= SIDE_BY_SIDE
  // A small minor still gets enough width for its labels.
  const least = Math.min(300, width / programs.length)
  const spare = width - least * programs.length
  const parts = programs.map((p, i) => layoutProgram(p, closed, beside ? least + (spare * sizes[i]!) / total : width))
  const height = beside ? Math.max(...parts.map((p) => p.height)) : parts.reduce((s, p) => s + p.height, 0)

  let x = 0
  let y = 0
  const nodes = parts.flatMap((part) => {
    const dx = x, dy = beside ? (height - part.height) / 2 : y
    if (beside) x += part.width; else y += part.height
    return part.nodes.map((n) => ({ ...n, x: n.x + dx, y: n.y + dy }))
  })
  // Each part is centred in its own space, so centre the whole picture too.
  const left = Math.min(...nodes.map((n) => n.x - boxOf(n).half)), right = Math.max(...nodes.map((n) => n.x + boxOf(n).half))
  for (const n of nodes) n.x += (width - left - right) / 2
  return { nodes, width, height }
}

/** How much of the circle an area needs. */
function slotsWith(closed: Set<string>) {
  const slots = (a: AuditArea): number => closed.has(a.id) ? 1.5
    : a.children.length ? a.children.reduce((s, c) => s + slots(c), 0) : Math.max(1.5, rowsOf(a).length)
  return slots
}

/** Fans one program out around its centre, then lets the nodes push apart until no labels touch. */
function layoutProgram(p: AuditProgram, closed: Set<string>, width: number) {
  const nodes: GraphNode[] = []
  const middle = width / 2
  const slots = slotsWith(closed)
  const add = (n: Omit<GraphNode, 'x' | 'y'>, angle: number, distance: number) =>
    nodes.push({ ...n, x: middle + Math.cos(angle) * distance * 1.35, y: Math.sin(angle) * distance })

  add({ id: p.id, r: 20, kind: 'root', label: p.name, count: `${tally(p.areas).done} of ${tally(p.areas).total} done` }, 0, 0)
  if (!closed.has(p.id)) {
    const turn = (Math.PI * 2) / p.areas.reduce((s, a) => s + slots(a), 0)
    let angle = Math.PI * 0.75
    const place = (a: AuditArea, parent: string, kind: 'area' | 'group', distance: number) => {
      const span = slots(a) * turn
      add({ id: a.id, parent, r: kind === 'area' ? 15 : 12, kind, label: a.name, count: countOf(a), ...(a.status === 'met' && { tone: 'done' }) }, angle + span / 2, distance)
      if (!closed.has(a.id) && a.children.length) return a.children.forEach((c) => place(c, a.id, 'group', distance + REACH.group))
      if (!closed.has(a.id)) rowsOf(a).forEach((r, k) => add({ ...r, parent: a.id, kind: 'course', r: 9 }, angle + (k + 0.5) * turn, distance + REACH.course))
      angle += span
    }
    p.areas.forEach((a) => place(a, p.id, 'area', REACH.area))
  }

  const boxes = nodes.map(boxOf)
  const at = new Map(nodes.map((n, i) => [n.id, i]))
  const keepInside = () => nodes.forEach((n, i) => { n.x = Math.min(width - MARGIN - boxes[i]!.half, Math.max(MARGIN + boxes[i]!.half, n.x)) })
  /** Moves overlapping labels apart along whichever way is shorter. */
  const separate = (downOnly = false) => {
    let touching = false
    for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i]!, b = nodes[j]!, p = boxes[i]!, q = boxes[j]!
      const right = b.x >= a.x, below = b.y >= a.y
      const ox = p.half + q.half - Math.abs(b.x - a.x)
      const oy = below ? a.y + p.down - (b.y - q.up) : b.y + q.down - (a.y - p.up)
      if (ox <= 0.01 || oy <= 0.01) continue
      touching = true
      if (ox < oy && !downOnly) { const s = (right ? ox : -ox) / 2; a.x -= s; b.x += s } else { const s = (below ? oy : -oy) / 2; a.y -= s; b.y += s }
    }
    return touching
  }

  for (let step = 0; step < STEPS; step++) {
    const heat = 1 - step / STEPS
    for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i]!, b = nodes[j]!
      const dx = b.x - a.x, dy = b.y - a.y
      const d2 = Math.max(400, dx * dx + dy * dy)
      const push = (9000 * heat) / d2 / Math.sqrt(d2)
      a.x -= dx * push; a.y -= dy * push; b.x += dx * push; b.y += dy * push
    }
    nodes.forEach((n) => {
      const parent = n.parent && nodes[at.get(n.parent)!]
      if (parent) {
        const dx = n.x - parent.x, dy = n.y - parent.y
        const d = Math.hypot(dx, dy) || 1
        const pull = ((d - REACH[n.kind]) / d) * 0.12
        n.x -= dx * pull; n.y -= dy * pull; parent.x += dx * pull * 0.3; parent.y += dy * pull * 0.3
      }
      n.x += (middle - n.x) * 0.004
      n.y -= n.y * 0.014
    })
    separate()
    keepInside()
  }
  // When a narrow screen leaves no room sideways, the rest spreads down the page.
  for (let i = 0; i < 1500 && separate(i > 150); i++) keepInside()

  // Centre whatever shape came out.
  const left = Math.min(...nodes.map((n, i) => n.x - boxes[i]!.half)), right = Math.max(...nodes.map((n, i) => n.x + boxes[i]!.half))
  const top = Math.min(...nodes.map((n, i) => n.y - boxes[i]!.up)), bottom = Math.max(...nodes.map((n, i) => n.y + boxes[i]!.down))
  const shift = (width - left - right) / 2
  for (const n of nodes) { n.x += shift; n.y += MARGIN - top }
  return { nodes, width, height: bottom - top + MARGIN * 2 }
}

/** Credits where the area is a number of credits, else how it stands. */
const countOf = (a: AuditArea) => a.children.length ? `${tally(a.children).done} of ${tally(a.children).total} done`
  : a.need ? `${a.done}/${a.need}${unfinished(a) ? ', rules left' : ''}` : AREA_STATUS[a.status]

function rowsOf(a: AuditArea): Pick<GraphNode, 'id' | 'label' | 'code' | 'status' | 'tone'>[] {
  const rows: Pick<GraphNode, 'id' | 'label' | 'code' | 'status' | 'tone'>[] = a.courses.map((c) => ({
    id: `${a.id}:${c.code}`, label: c.code, code: c.code, status: c.status, tone: STATUS[c.status].tone,
  }))
  const left = stillToChoose(a, creditsOf)
  if (left > 0) rows.push({ id: `${a.id}:left`, label: `${left} cr to choose`, status: 'missing', tone: 'none' })
  return rows
}
