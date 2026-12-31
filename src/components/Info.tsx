import { useId, useState } from 'react'

/** The fine print, one tap or hover away. */
export function Info({ label, lines }: { label: string; lines: (string | false)[] }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  return (
    <span className="info" data-open={open} onKeyDown={(e) => { if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); setOpen(false) } }} onBlur={() => setOpen(false)}>
      <button type="button" aria-label={label} aria-expanded={open} aria-describedby={id} onClick={(e) => { e.currentTarget.focus(); setOpen(!open) }}>i</button>
      <span className="tip" role="tooltip" id={id}>{lines.filter(Boolean).map((line) => <span key={String(line)}>{line}</span>)}</span>
    </span>
  )
}
