import { useEffect, useId, useRef, useState } from 'react'
import { coopRoom } from '../engine/rules'
import { termName } from '../engine/terms'
import type { Course } from '../engine/types'
import { isAhead, isDraft, isEnrolledAhead, useStore } from '../state/store'
import { Icon } from './Icon'

export function AddMenu({ course, solid = false }: { course: Course; solid?: boolean }) {
  const { state, dispatch, derived } = useStore()
  const [open, setOpen] = useState(false)
  const [below, setBelow] = useState(false)
  const [pulse, setPulse] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  const id = useId()
  const draft = state.attempts.find((a) => isDraft(a) && a.code === course.code)
  const own = state.attempts.some((a) => isDraft(a) && a.code === course.code)

  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [open])

  const toggle = () => {
    // Opens upwards unless the page header would cover it.
    if (!open && !solid) setBelow(box.current!.getBoundingClientRect().top < 440)
    setOpen(!open)
  }

  const add = (term: string | null) => {
    dispatch({ type: 'addDraft', code: course.code, term })
    setOpen(false)
    setPulse((n) => n + 1)
    box.current?.querySelector('button')?.focus()
  }

  if (state.attempts.some((a) => isEnrolledAhead(a) && a.code === course.code)) return <span className="enrolled-tag"><Icon name="check" size={13} />Enrolled</span>
  return (
    <div
      className={`add-wrap ${solid ? 'wide' : ''}`}
      ref={box}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); setOpen(false); box.current?.querySelector('button')?.focus() }
      }}
    >
      <button type="button" className={solid ? 'pill-btn solid' : 'pill-btn'} aria-expanded={open} aria-controls={id} onClick={toggle}>
        {draft ? <><Icon name="check" size={13} />{draft.term ? termName(draft.term) : 'Unassigned'}</> : solid ? 'Add to plan' : <><Icon name="plus" size={13} />Add</>}
        {solid && <Icon name="chevron" size={13} />}
        <span className="sr-only">{course.code}</span>
      </button>
      {pulse > 0 && <i className="ring" key={pulse} />}
      {open && (
        <div className={`menu ${below ? 'below' : ''}`} id={id}>
          <div className="menu-title">{draft ? 'Move to' : 'Add to draft'}</div>
          <button type="button" onClick={() => add(null)}>Unassigned (place later)</button>
          {derived.upcoming.map((term) => {
            const inTerm = state.attempts.filter((a) => isAhead(a) && a.term === term && a.code !== course.code)
            const room = state.coop[term] ? coopRoom(inTerm, course) : { ok: true }
            return (
              <button type="button" key={term} disabled={!room.ok} onClick={() => add(term)}>
                {termName(term)}
                {state.coop[term] && <small>{room.ok ? 'Co-op term' : 'Co-op term, full'}</small>}
              </button>
            )
          })}
          {own && <button type="button" className="danger" onClick={() => { dispatch({ type: 'removeDraft', code: course.code }); setOpen(false) }}>Remove from plan</button>}
        </div>
      )}
    </div>
  )
}
