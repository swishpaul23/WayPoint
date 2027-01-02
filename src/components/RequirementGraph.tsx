import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { AuditArea, AuditProgram } from '../engine/audit'
import { AreaTile, hasTile } from './AreaTile'
import { layoutGraph, type GraphNode } from './graphLayout'
import { STATUS } from './status'
import { useCourse } from './useCourse'

/** How far a node follows the one being pulled, by steps between them. */
const PULL = [1, 0.32, 0.1]
const SETTLE_MS = 360
const DRIFT = 3.5

type Point = { x: number; y: number }

export function RequirementGraph({ programs }: { programs: AuditProgram[] }) {
  const { open } = useCourse()
  const stage = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState(0)
  const [closed, setClosed] = useState<Set<string>>(new Set())
  const tiles = useMemo(() => new Map(programs.flatMap((p) => p.areas.flatMap(function flat(a): AuditArea[] { return [a, ...a.children.flatMap(flat)] })).filter(hasTile).map((a) => [a.id, a])), [programs])
  const [shown, setShown] = useState<string | null>(null)
  const graph = useMemo(() => (room ? layoutGraph(programs, closed, room) : null), [programs, closed, room])

  const balls = useRef(new Map<string, SVGGElement>())
  const lines = useRef(new Map<string, SVGLineElement>())
  // Where each node rests now, so folding and resizing glide from there.
  const rest = useRef(new Map<string, Point>())
  const press = useRef<{ id: string; x: number; y: number; moved: boolean } | null>(null)
  const pull = useRef<{ dx: number; dy: number; share: Map<string, number>; released?: number } | null>(null)

  useLayoutEffect(() => {
    const el = stage.current!
    const measure = () => setRoom(Math.min(1480, Math.floor(el.clientWidth)))
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    return () => watch.disconnect()
  }, [])

  // Small screens scroll sideways, so start in the middle.
  const sized = !!graph
  useLayoutEffect(() => { const el = stage.current!; el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2 }, [sized])

  useLayoutEffect(() => {
    if (!graph) return
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const first = rest.current.size === 0
    const from = new Map<string, Point>()
    for (const n of graph.nodes) from.set(n.id, rest.current.get(n.id) ?? ((!first && n.parent && from.get(n.parent)) || n))
    rest.current = new Map()
    const start = performance.now()
    let frame = 0

    const draw = (now: number) => {
      const t = still ? 1 : Math.min(1, Math.max(0, now - start) / SETTLE_MS)
      const eased = 1 - (1 - t) ** 3
      let k = 1
      const p = pull.current
      if (p?.released !== undefined) {
        const back = still ? 1 : Math.min(1, Math.max(0, now - p.released) / SETTLE_MS)
        // Eases home with one small overshoot, like a spring.
        k = (1 - back) ** 3 * Math.cos(back * Math.PI * 1.4)
        if (back >= 1) pull.current = null
      }
      const spots = new Map<string, Point>()
      graph.nodes.forEach((n, i) => {
        const a = from.get(n.id)!
        const x = a.x + (n.x - a.x) * eased
        const y = a.y + (n.y - a.y) * eased
        rest.current.set(n.id, { x, y })
        const share = (p?.share.get(n.id) ?? 0) * k
        // Each node drifts at its own pace. The one in your hand holds still.
        const drift = still ? 0 : DRIFT * (1 - Math.min(1, Math.abs(share)))
        const spot = {
          x: x + (p?.dx ?? 0) * share + Math.sin(now / (1700 + (i % 7) * 190) + i * 2.4) * drift,
          y: y + (p?.dy ?? 0) * share + Math.cos(now / (1500 + (i % 5) * 230) + i * 1.7) * drift * 1.3,
        }
        spots.set(n.id, spot)
        balls.current.get(n.id)?.setAttribute('transform', `translate(${spot.x.toFixed(2)} ${spot.y.toFixed(2)})`)
        const line = lines.current.get(n.id)
        const to = n.parent && spots.get(n.parent)
        if (line && to) {
          line.setAttribute('x1', to.x.toFixed(2)); line.setAttribute('y1', to.y.toFixed(2))
          line.setAttribute('x2', spot.x.toFixed(2)); line.setAttribute('y2', spot.y.toFixed(2))
        }
      })
      frame = requestAnimationFrame(draw)
    }
    draw(start)
    return () => cancelAnimationFrame(frame)
  }, [graph])

  // A press that ends outside the window still lets go.
  useEffect(() => {
    const drop = () => letGo()
    window.addEventListener('blur', drop)
    return () => window.removeEventListener('blur', drop)
  }, [])

  const letGo = () => {
    press.current = null
    if (pull.current && pull.current.released === undefined) pull.current.released = performance.now()
  }

  const sharesFrom = (id: string) => {
    const share = new Map<string, number>()
    const parentOf = new Map(graph!.nodes.map((n) => [n.id, n.parent]))
    let layer = [id]
    for (const s of PULL) {
      layer.forEach((x) => share.set(x, s))
      layer = graph!.nodes.filter((n) => !share.has(n.id) && layer.some((x) => n.parent === x || parentOf.get(x) === n.id)).map((n) => n.id)
    }
    return share
  }

  const activate = (n: GraphNode) => {
    if (n.code) return open(n.code)
    if (n.kind === 'course') return
    if (tiles.has(n.id)) return setShown(n.id)
    setClosed((s) => { const next = new Set(s); if (!next.delete(n.id)) next.add(n.id); return next })
  }

  return (
    <>
      <p className="small graph-help">Click a program or area to fold it, or one with › to read more. Pull a node to see what it’s tied to.</p>
      <div className="graph-stage" ref={stage}>
        {graph && (
          <svg className="graph" width={graph.width} height={graph.height} role="group" aria-label="Requirement graph. The checklist view has the same information as text.">
            <defs><radialGradient id="lift"><stop offset="0.35" stopOpacity="0.2" /><stop offset="1" stopOpacity="0" /></radialGradient></defs>
            {graph.nodes.map((n) => n.parent && <line key={n.id} ref={(el) => { if (el) lines.current.set(n.id, el); else lines.current.delete(n.id) }} className={n.tone ?? ''} />)}
            {graph.nodes.map((n) => {
              const opens = tiles.has(n.id)
              const folds = n.kind !== 'course' && !opens
              const plain = n.kind === 'course' && !n.code
              return (
                <g
                  key={n.id} ref={(el) => { if (el) balls.current.set(n.id, el); else balls.current.delete(n.id) }} className={`node ${n.kind} ${n.tone ?? ''}`}
                  role={plain ? undefined : 'button'} tabIndex={plain ? undefined : 0} aria-expanded={folds ? !closed.has(n.id) : undefined} aria-haspopup={opens ? 'dialog' : undefined}
                  aria-label={`${n.label}${n.count ? `, ${n.count.replace('/', ' of ')}` : ''}${n.code && n.status ? `, ${STATUS[n.status].label}` : ''}`}
                  onPointerDown={(e) => {
                    if (e.button !== 0) return
                    e.currentTarget.setPointerCapture(e.pointerId)
                    press.current = { id: n.id, x: e.clientX, y: e.clientY, moved: false }
                  }}
                  onPointerMove={(e) => {
                    const s = press.current
                    if (!s) return
                    const dx = e.clientX - s.x, dy = e.clientY - s.y
                    if (!s.moved && Math.hypot(dx, dy) < 4) return
                    if (!s.moved) { s.moved = true; pull.current = { dx, dy, share: sharesFrom(s.id) } }
                    if (pull.current) Object.assign(pull.current, { dx, dy })
                  }}
                  onPointerUp={() => { const tapped = press.current && !press.current.moved; letGo(); if (tapped) activate(n) }}
                  onPointerCancel={letGo}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activate(n) } }}
                >
                  <circle r={n.r * 1.7} cy={n.r * 0.55} fill="url(#lift)" className="lift" />
                  <circle r={Math.max(n.r + 6, 18)} className="hit" />
                  <circle r={n.r} className="ball" />
                  <text y={n.r + 18}>{n.label}{folds && <tspan className="sign"> {closed.has(n.id) ? '+' : '−'}</tspan>}{opens && <tspan className="sign"> ›</tspan>}</text>
                  {n.count && <text y={n.r + 35} className="count">{n.count}</text>}
                </g>
              )
            })}
          </svg>
        )}
      </div>
      <div className="legend graph-legend"><span className="done">Completed</span><span className="now">In progress</span><span className="plan">Planned</span><span className="low">Low grade</span><span className="none">Not taken</span></div>
      {shown && tiles.has(shown) && <AreaTile area={tiles.get(shown)!} onClose={() => setShown(null)} />}
    </>
  )
}
