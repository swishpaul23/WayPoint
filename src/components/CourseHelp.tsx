import { useRef, useState } from 'react'
import { useStore } from '../state/store'
import { Icon } from './Icon'

const FAQ = [
  ['How do I add a course?', 'Select Add on a course and pick a term. It shows up in that term on your Degree plan, or under Unassigned courses if you place it later.'],
  ['Does adding it register me?', 'No. It only saves a draft. You still need to register through goSFU.'],
  ['How do I remove a draft?', 'Open Degree plan and select ✕ to move it to Unassigned courses, then ✕ again to remove it.'],
  ['How do I know when a course runs?', 'Use Filter in Course explorer. For the next term we use SFU’s own list. For other terms we go by past years, so check with SFU before you count on one.'],
] as const

/** Fixed answers for now. The search-backed chatbot is a separate feature. */
export function CourseHelp() {
  const { state } = useStore()
  const [open, setOpen] = useState(false)
  const [asked, setAsked] = useState<number[]>([])
  const fab = useRef<HTMLButtonElement>(null)
  const close = () => { setOpen(false); requestAnimationFrame(() => fab.current?.focus()) }
  if (!open) return <button type="button" ref={fab} className="help-fab" aria-label="Course help" onClick={() => setOpen(true)}><Icon name="chat" size={24} /></button>
  return (
    <section className="help" aria-label="Course help" onKeyDown={(e) => { if (e.key === 'Escape') close() }}>
      <div className="help-head"><div>Course help<small>Answers to common questions</small></div><button type="button" autoFocus aria-label="Close help" onClick={close}><Icon name="close" size={14} /></button></div>
      <div className="help-body" aria-live="polite">
        <div className="bubble them">Hi{state.profile.preferred && ` ${state.profile.preferred}`}, what can I help with?</div>
        {asked.map((i, n) => <div key={n} className="help-pair"><div className="bubble me">{FAQ[i]![0]}</div><div className="bubble them">{FAQ[i]![1]}</div></div>)}
      </div>
      <div className="help-list">{FAQ.map(([q], i) => !asked.includes(i) && <button type="button" key={q} onClick={() => setAsked([...asked, i])}>{q}</button>)}</div>
    </section>
  )
}
