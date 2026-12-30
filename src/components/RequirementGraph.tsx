import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { creditsOf } from '../data/catalog'
import { stillToChoose, type AuditArea, type AuditProgram } from '../engine/audit'
import type { Status } from '../engine/types'
import { STATUS } from './status'
import { useCourse } from './useCourse'

type Node = {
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

const COLUMN = 158
const ROW = 46
const WIDE = 38
const RETURN_MS = 360

/** Places programs, areas and courses top to bottom, one column per leaf area. */
function layout(programs: AuditProgram[], closed: Set<string>) {
  const nodes: Node[] = []
  let column = 0
  let bottom = 0
  const add = (n: Node) => { nodes.push(n); bottom = Math.max(bottom, n.y) }

  const leaf = (a: AuditArea, parent: string, y: number, kind: 'area' | 'group') => {
    const x = COLUMN * (column++ + 0.5)
    add({ id: a.id, parent, x, y, r: kind === 'area' ? 13 : 10, kind, label: a.name, count: `${a.done}/${a.need}` })
    if (closed.has(a.id)) return x
    const rows: Omit<Node, 'x' | 'y' | 'parent' | 'r' | 'kind'>[] = a.courses.map((c) => ({
      id: `${a.id}:${c.code}`, label: c.code, code: c.code, status: c.status, tone: STATUS[c.status].tone,
    }))
    const left = stillToChoose(a, creditsOf)
    if (left > 0) rows.push({ id: `${a.id}:left`, label: `${left} cr to choose`, status: 'missing', tone: 'none' })
    rows.forEach((r, i) => add({ ...r, parent: a.id, kind: 'course', r: 8, x: x + (rows.length === 1 ? 0 : i % 2 ? WIDE : -WIDE), y: y + 86 + i * ROW }))
    return x
  }

  for (const p of programs) {
    const root: Node = { id: p.id, x: 0, y: 26, r: 17, kind: 'root', label: p.name, count: `${p.done}/${p.need}` }
    nodes.push(root)
    if (closed.has(p.id)) { root.x = COLUMN * (column++ + 0.5); continue }
    const xs = p.areas.map((a) => {
      if (!a.children.length) return leaf(a, p.id, 146, 'area')
      const area: Node = { id: a.id, parent: p.id, x: 0, y: 146, r: 13, kind: 'area', label: a.name, count: `${a.done}/${a.need}` }
      nodes.push(area)
      if (closed.has(a.id)) area.x = COLUMN * (column++ + 0.5)
      else { const inner = a.children.map((c) => leaf(c, a.id, 250, 'group')); area.x = (inner[0]! + inner.at(-1)!) / 2 }
      return area.x
    })
    root.x = (xs[0]! + xs.at(-1)!) / 2
  }
  return { nodes, width: Math.max(column, 4) * COLUMN, height: Math.max(bottom, 300) + 50 }
}

/** How far a node follows the one being pulled, by steps between them. */
const PULL = [1, 0.32, 0.1]

export function RequirementGraph({ programs }: { programs: AuditProgram[] }) {
  const { open } = useCourse()
  const [closed, setClosed] = useState<Set<string>>(new Set())
  const { nodes, width, height } = useMemo(() => layout(programs, closed), [programs, closed])
  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes])
  const svg = useRef<SVGSVGElement>(null)
  const pull = useRef<{ id: string; x: number; y: number; moved: boolean } | null>(null)
  const frame = useRef(0)
  const [drag, setDrag] = useState<{ id: string; dx: number; dy: number } | null>(null)

  useEffect(() => () => cancelAnimationFrame(frame.current), [])

  const steps = useMemo(() => {
    const seen = new Map<string, number>()
    if (!drag?.id) return seen
    let layer = [drag.id]
    for (let d = 0; d < PULL.length; d++) {
      layer.forEach((id) => seen.set(id, d))
      layer = nodes.filter((n) => !seen.has(n.id) && layer.some((id) => n.parent === id || byId.get(id)?.parent === n.id)).map((n) => n.id)
    }
    return seen
  }, [drag?.id, nodes, byId])

  const at = (n: Node) => {
    const share = drag ? PULL[steps.get(n.id) ?? -1] ?? 0 : 0
    return { x: n.x + (drag?.dx ?? 0) * share, y: n.y + (drag?.dy ?? 0) * share }
  }

  const toGraph = (e: React.PointerEvent) => {
    const m = svg.current!.getScreenCTM()!.inverse()
    return new DOMPoint(e.clientX, e.clientY).matrixTransform(m)
  }

  const release = () => {
    const from = drag
    if (!from) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return setDrag(null)
    const start = performance.now()
    const settle = (now: number) => {
      const t = Math.min(1, (now - start) / RETURN_MS)
      // Eases home with one small overshoot, like a spring.
      const k = (1 - t) ** 3 * Math.cos(t * Math.PI * 1.4)
      if (t >= 1) return setDrag(null)
      setDrag({ id: from.id, dx: from.dx * k, dy: from.dy * k })
      frame.current = requestAnimationFrame(settle)
    }
    frame.current = requestAnimationFrame(settle)
  }

  const activate = (n: Node) => {
    if (n.code) return open(n.code)
    if (n.kind === 'course') return
    setClosed((s) => { const next = new Set(s); if (!next.delete(n.id)) next.add(n.id); return next })
  }

  return (
    <>
      <p className="small graph-help">Click a program or area to fold it. Pull a node to see what it’s tied to.</p>
      <div className="graph-scroll">
        <svg ref={svg} className="graph" viewBox={`0 0 ${width} ${height}`} style={{ minWidth: Math.min(width, 1000), maxHeight: height * 1.15 }} role="group" aria-label="Requirement graph. The checklist view has the same information as text.">
          {nodes.map((n) => {
            const parent = n.parent && byId.get(n.parent)
            if (!parent) return null
            const a = at(parent)
            const b = at(n)
            return <line key={n.id} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className={n.tone ?? ''} />
          })}
          {nodes.map((n) => {
            const p = at(n)
            const folds = n.kind !== 'course'
            const still = n.kind === 'course' && !n.code
            return (
              <g
                key={n.id} className={`node ${n.kind} ${n.tone ?? ''}`} style={{ '--x': `${p.x}px`, '--y': `${p.y}px` } as CSSProperties}
                data-live={!!drag}
                role={still ? undefined : 'button'} tabIndex={still ? undefined : 0} aria-expanded={folds ? !closed.has(n.id) : undefined}
                aria-label={`${n.label}${n.count ? `, ${n.count.replace('/', ' of ')} credits` : ''}${n.status ? `, ${STATUS[n.status].label}` : ''}`}
                onPointerDown={(e) => {
                  cancelAnimationFrame(frame.current)
                  e.currentTarget.setPointerCapture(e.pointerId)
                  const q = toGraph(e)
                  pull.current = { id: n.id, x: q.x, y: q.y, moved: false }
                }}
                onPointerMove={(e) => {
                  const s = pull.current
                  if (!s) return
                  const q = toGraph(e)
                  if (!s.moved && Math.hypot(q.x - s.x, q.y - s.y) < 4) return
                  s.moved = true
                  setDrag({ id: s.id, dx: q.x - s.x, dy: q.y - s.y })
                }}
                onPointerUp={() => { const s = pull.current; pull.current = null; if (s?.moved) release(); else if (s) activate(n) }}
                onPointerCancel={() => { pull.current = null; release() }}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activate(n) } }}
              >
                <circle r={Math.max(n.r + 6, 16)} className="hit" />
                <circle r={n.r} className="ball" />
                <text y={n.r + 15}>{n.label}{folds && <tspan className="sign"> {closed.has(n.id) ? '+' : '−'}</tspan>}</text>
                {n.count && <text y={n.r + 30} className="count">{n.count}</text>}
              </g>
            )
          })}
        </svg>
      </div>
      <div className="legend"><span className="done">Completed</span><span className="now">In progress</span><span className="plan">Planned</span><span className="low">Low grade</span><span className="none">Not taken</span></div>
    </>
  )
}
