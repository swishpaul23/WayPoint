import { useId, useState } from 'react'
import type { Needs, Part } from '../state/needs'

/** "Electives and others", with everything it's made of a hover, tap or key press away. */
export function Breakdown({ needs }: { needs: Needs }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const { others, extra } = needs
  return (
    <div className="breakdown" data-open={open} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false) }} onKeyDown={(e) => { if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false) } }}>
      <dt><button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>{others.name}</button></dt>
      <dd><b>{others.done}</b> / {others.need}</dd>
      <div className="breakdown-tip" id={id} role="region" aria-label={`What ${others.name.toLowerCase()} is made of`} tabIndex={-1}>
        {others.groups.map((g) => (
          <section key={g.name}>
            <h3>{g.name.endsWith(' major') || g.name.endsWith(' minor') ? `${g.name}, other subjects` : g.name}</h3>
            <ul>{g.parts.map((p) => <Line key={p.name} part={p} only={g.parts.length === 1 && p.name === g.name} />)}</ul>
          </section>
        ))}
        {extra > 0 && <p><b>{extra} extra credits.</b> You’ve earned these, but nothing left in your degree needs them. They still count toward SFU’s 120 minimum.</p>}
      </div>
    </div>
  )
}

const Line = ({ part: { name, need, done, codes, like }, only }: { part: Part; only: boolean }) => (
  <li data-done={done >= need}><span>{only && codes ? codes.join(', ') : name}{!only && codes && <small>{codes.join(', ')}</small>}{!!like?.length && <small>Like {like.join(', ')}</small>}</span><span>{done} / {need}</span></li>
)
