import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { AutoPlan } from '../components/AutoPlan'
import { dropZone, liftable } from '../components/dragCourse'
import { Icon } from '../components/Icon'
import { useToast } from '../components/Toast'
import { usePlanReveal } from '../components/usePlanReveal'
import { useCourse } from '../components/useCourse'
import { creditsOf, findCourse, programList } from '../data/catalog'
import { COOP_COURSES, CURRENT_TERM, DEGREE_CREDITS } from '../data/sample'
import { tally } from '../engine/audit'
import type { Slot } from '../engine/autoplan'
import { programCredits } from '../engine/programCredits'
import { checkPlacement, COOP_MAX_CREDITS, coopRoom } from '../engine/rules'
import { termName } from '../engine/terms'
import type { Attempt, TermId } from '../engine/types'
import { isDraft, useStore } from '../state/store'

const DRAG_TYPE = 'text/x-course'
const sum = (as: { credits: number }[]) => as.reduce((n, a) => n + a.credits, 0)
const count = (n: number) => `${n} ${n === 1 ? 'course' : 'courses'}`

export function DegreePlan() {
  const { state, dispatch, derived } = useStore()
  const toast = useToast()
  const [picked, setPicked] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  // Dragging a course isn't in here: it should land at once.
  const total = derived.upcoming.length
  const ready = usePlanReveal(JSON.stringify([state.auto, state.profile.graduation]), total, derived.plan !== null)
  const { plan, coop } = derived
  const drafts = derived.attempts.filter(isDraft)
  const slotsIn = (term: TermId) => plan?.slots[term] ?? []
  const isOwn = (code: string) => state.attempts.some((a) => isDraft(a) && a.code === code)
  const unassigned = drafts.filter((a) => !a.term)
  const current = state.attempts.filter((a) => a.state === 'enrolled')
  const past = [...new Set(state.attempts.filter((a) => a.state === 'completed').map((a) => a.term!))].sort().reverse()
  const next = derived.nextTerm
  const nextDrafts = drafts.filter((a) => a.term === next)
  const { done, total: all } = tally(derived.programs.flatMap((p) => p.areas))

  // A concentration's courses are already part of its major.
  const mine = useMemo(() => {
    const kinds = new Map(programList().map((p) => [p.code, p.kind]))
    return derived.sources.flatMap((p, i) => (['major', 'minor'].includes(kinds.get(p.id) ?? '') ? [programCredits(p, derived.programs[i]!, derived.rules, creditsOf)] : []))
      .filter((p) => p.need > 0)
  }, [derived])
  /** Courses whose prerequisites won't be done by the term they're in. */
  const stuck = plan ? drafts.filter((a) => {
    const known = a.term && findCourse(a.code)
    return known && checkPlacement(known, a.term!, derived.planRules).light === 'red'
  }).map((a) => a.code) : []
  const left = unassigned.length > 0 || (plan?.slotsLeft ?? 0) > 0

  const roomFor = (term: TermId, code: string) => {
    if (!coop[term]) return { ok: true as boolean, reason: undefined }
    const others = (plan ? state.attempts.filter(isDraft) : drafts).filter((a) => a.term === term && a.code !== code)
    const draft = drafts.find((a) => a.code === code)
    return coopRoom(others, { code, title: '', credits: draft?.credits ?? creditsOf(code) })
  }
  const place = (code: string, term: TermId | null) => {
    if (term) {
      const room = roomFor(term, code)
      if (!room.ok) return toast(room.reason ?? 'That course doesn’t fit there')
    }
    dispatch({ type: 'moveDraft', code, term })
    setPicked(null)
  }
  const drag = { picked, setPicked, dragging, setDragging, place, roomFor }

  return (
    <>
      <h1>Degree plan</h1>
      <p className="sub">Map out next term and track what still counts toward graduation.</p>

      <div className="stats">
        {mine.length ? (
          <div className="by-program" title="Our count from SFU’s rules: the upper division units each program asks for, plus the lower division courses it names in its own subject.">
            <span>Credits completed</span>
            <dl>{mine.map((p) => <div key={p.id}><dt>{p.name}</dt><dd><b>{p.done}</b> / {p.need}</dd></div>)}</dl>
            <small>{derived.credits} of {DEGREE_CREDITS} total · our count, not SFU’s</small>
          </div>
        ) : <div><span>Completed credits</span><b>{derived.credits} / {DEGREE_CREDITS}</b><small>SFU’s minimum to graduate</small></div>}
        <div><span>Upcoming semester: {termName(next)}</span>
          {coop[next] ? <><b>Co-op term</b><small>Up to {COOP_MAX_CREDITS} credits</small></> : <><b>{sum(nextDrafts) + sum(slotsIn(next))} credits</b><small>{count(nextDrafts.length + slotsIn(next).length)} planned</small></>}
        </div>
        <div><span>Target graduation</span><b>{state.profile.graduation ? termName(state.profile.graduation) : 'Not set'}</b><small>{state.profile.graduation ? `${derived.upcoming.length} terms left, summers included` : <Link to="/app/profile">Choose a term</Link>}</small></div>
        <Link to="/app/requirements"><span>Requirements done</span><b>{all ? `${done} of ${all}` : '–'}</b><small className="row between">{all - done} left<em>View<Icon name="arrow" size={13} /></em></small></Link>
      </div>

      <AutoPlan progress={ready < total ? { ready, total } : null} stuck={stuck} />

      <div className="split plan">
        <div className="grow">
          <h2 className="label">Current</h2>
          <Term name={termName(CURRENT_TERM)} note={`${sum(current)} credits · In progress`} open>
            {current.map((a) => <Row key={a.code} a={a} tag="Enrolled" />)}
            {!current.length && <p className="empty">No courses in progress.</p>}
          </Term>
          <div className="row between"><h2 className="label">Upcoming</h2>{!left && <Link className="link" to="/app/courses">Explore courses</Link>}</div>
          {derived.upcoming.map((term, i) => <Upcoming key={plan ? `${term} ${drafts.some((a) => a.term === term) || slotsIn(term).length > 0}` : term} term={term} first={i === 0} drafts={drafts.filter((a) => a.term === term)} slots={slotsIn(term)} loading={i >= ready} drag={drag} />)}
          {past.length > 0 && <h2 className="label">Past</h2>}
          {past.map((term) => {
            const rows = state.attempts.filter((a) => a.term === term && a.state === 'completed')
            return <Term key={term} name={termName(term)} note={`${sum(rows)} credits · Completed`}>{rows.map((a) => <Row key={a.code} a={a} tag={a.grade ?? 'Completed'} />)}</Term>
          })}
        </div>

        {left && <section
          className="card tray"
          ref={dropZone((code) => place(code, null))}
          onDragOver={(e) => { if (e.dataTransfer.types.includes(DRAG_TYPE)) e.preventDefault() }}
          onDrop={(e) => { const code = e.dataTransfer.getData(DRAG_TYPE); setDragging(false); if (code) place(code, null) }}
        >
          <h2>{plan ? 'Didn’t fit' : 'Unassigned courses'}</h2>
          <p className="small">{plan ? 'These have no room before you graduate. Pick a later date, or drag one in yourself.' : 'Drag a course to a term, or click it and then “Drop here”.'}</p>
          <div className="tray-list">
            {unassigned.map((a) => (
              <div className="tray-row" key={a.code} data-picked={picked === a.code} {...draggable(a.code, setDragging)} {...liftable(a.code)}>
                <button type="button" aria-pressed={picked === a.code} onClick={() => setPicked(picked === a.code ? null : a.code)}>{a.code}<small>{a.title} · {a.credits} credits</small></button>
                {picked === a.code && <span className="code">Picked</span>}
                {isOwn(a.code) && <button type="button" className="x" aria-label={`Remove ${a.code}`} onClick={() => { dispatch({ type: 'removeDraft', code: a.code }); setPicked(null) }}><Icon name="close" size={13} /></button>}
              </div>
            ))}
            {plan && plan.slotsLeft > 0 && <p className="small">Plus {plan.slotsLeft} credits you still choose.</p>}
          </div>
          <Link className="btn block" to="/app/courses">Explore courses</Link>
        </section>}
      </div>
    </>
  )
}

const draggable = (code: string, setDragging: (on: boolean) => void) => ({
  draggable: true,
  onDragStart: (e: React.DragEvent) => { e.dataTransfer.setData(DRAG_TYPE, code); e.dataTransfer.effectAllowed = 'move'; setDragging(true) },
  onDragEnd: () => setDragging(false),
})

function Term({ name, note, open: initial = false, children }: { name: string; note: string; open?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(initial)
  return (
    <section className="term">
      <button type="button" className="term-head" aria-expanded={open} onClick={() => setOpen(!open)}><span className="term-name">{name}</span><span className="small">{note}</span><span className={`chev ${open ? 'flip' : ''}`}><Icon name="chevron" /></span></button>
      <Fold open={open}>{children}</Fold>
    </section>
  )
}

const Fold = ({ open, children }: { open: boolean; children: React.ReactNode }) => (
  <div className="fold" data-open={open} inert={!open}><div>{children}</div></div>
)

function Row({ a, tag }: { a: Attempt; tag: string }) {
  const { open } = useCourse()
  return (
    <button type="button" className="course-row" onClick={() => open(a.code)}>
      <span className="code">{a.code}</span><span className="grow">{a.title}</span><span className="small">{a.credits} cr</span><span className="small end">{tag}</span>
    </button>
  )
}

type Drag = {
  picked: string | null
  setPicked: (code: string | null) => void
  dragging: boolean
  setDragging: (on: boolean) => void
  place: (code: string, term: TermId | null) => void
  roomFor: (term: TermId, code: string) => { ok: boolean; reason?: string }
}

function Upcoming({ term, first, drafts, slots, loading, drag }: { term: TermId; first: boolean; drafts: Attempt[]; slots: Slot[]; loading: boolean; drag: Drag }) {
  const { state, dispatch, derived } = useStore()
  const toast = useToast()
  const course = useCourse()
  const [open, setOpen] = useState(first || drafts.length > 0 || slots.length > 0)
  const [over, setOver] = useState(false)
  const { plan } = derived
  const coop = derived.coop[term]
  /** Auto plan chose this co-op term, so it can still move. */
  const autoCoop = coop && !state.coop[term]
  const credits = sum(drafts) + sum(slots) + (coop?.course ? 1 : 0)
  const needsPracticum = coop && !autoCoop && !coop.course
  const empty = !drafts.length && !slots.length
  const own = (a: Attempt) => state.attempts.find((x) => isDraft(x) && x.code === a.code)
  const room = drag.picked ? drag.roomFor(term, drag.picked) : null
  const checks = drafts.map((a) => {
    const known = findCourse(a.code)
    return { a, unchecked: known?.unchecked ?? !known, ...(known ? checkPlacement(known, term, derived.planRules) : { light: 'green' as const, reasons: [] }) }
  })
  const problems = checks.filter((c) => c.light !== 'green').length

  const start = () => {
    dispatch({ type: 'startCoop', term })
    if (!plan && drafts.length) toast(`${count(drafts.length)} moved to Unassigned. A co-op term fits one beside co-op.`)
  }

  return (
    <section
      className="term"
      ref={dropZone((code) => { drag.place(code, term); setOpen(true) })}
      data-empty={empty && !coop && !!plan}
      data-coop={!!coop}
      data-loading={loading}
      aria-busy={loading}
      inert={loading}
      data-over={over}
      data-guide={first ? 'next-term' : undefined}
      onDragOver={(e) => { if (e.dataTransfer.types.includes(DRAG_TYPE)) { e.preventDefault(); setOver(true) } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false) }}
      onDrop={(e) => { const code = e.dataTransfer.getData(DRAG_TYPE); setOver(false); drag.setDragging(false); if (code) { drag.place(code, term); setOpen(true) } }}
    >
      <div className="term-line">
        <button type="button" className="term-head" data-action={!coop && !drag.picked} aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className="term-name">{termName(term)}</span>
          {!open && (needsPracticum || problems > 0) && <span className="warn-dot" title="Something needs a look"><Icon name="warn" size={13} /></span>}
          {coop && <span className="coop-badge"><Icon name="star" size={12} />Co-op term</span>}
          <span className="small">{coop ? `${credits} of ${COOP_MAX_CREDITS} credits` : !empty ? `${credits} credits · Not registered` : plan ? 'No classes' : 'Draft'}</span>
          <span className={`chev ${open ? 'flip' : ''}`}><Icon name="chevron" /></span>
        </button>
        {!coop && !drag.picked && <button type="button" className="coop-btn" data-guide={first ? 'coop' : undefined} onClick={start}><Icon name="plus" size={13} />Make this a co-op term</button>}
        {drag.picked && <button type="button" className="drop" disabled={!room?.ok} title={room?.reason} onClick={() => { drag.place(drag.picked!, term); setOpen(true) }}>{room?.ok ? 'Drop here' : 'Full'}</button>}
      </div>
      <Fold open={open}>
        {needsPracticum && <div className="coop-note"><Icon name="warn" size={14} />Co-op practicum course still needs to be added</div>}
        {autoCoop ? <div className="auto-coop"><span className="small">Auto plan picked this term. To move it, mark another term as co-op.</span><button type="button" className="link" onClick={start}>Keep it here</button></div>
          : coop && <HoldToUndo onUndo={() => dispatch({ type: 'endCoop', term })} />}
        {needsPracticum && (
          <div className="coop-options"><div className="small">Choose your co-op course (1 credit)</div>
            {COOP_COURSES.map((c) => <button type="button" key={c} onClick={() => dispatch({ type: 'pickCoopCourse', term, course: c })}>{c}</button>)}
          </div>
        )}
        {coop?.course && (
          <div className="course-row static"><span className="code">{coop.course.split(' · ')[0]}</span><span className="grow">{coop.course.split(' · ')[1]}</span><span className="small">1 cr</span><button type="button" className="link end" onClick={() => dispatch({ type: 'pickCoopCourse', term, course: null })}>Change</button></div>
        )}
        {checks.map(({ a, light, reasons, unchecked }) => (
          <div className="draft" key={a.code} data-light={light} {...draggable(a.code, drag.setDragging)} {...liftable(a.code)}>
            <div className="course-row static">
              <span className="code">{a.code}</span>
              <button type="button" className="grow title-btn" onClick={() => course.open(a.code)}>{a.title}</button>
              <span className="small">{a.credits} cr</span>
              <span className="end row gap-8">{!plan ? <><span className="small">Draft</span><Clear label={`Move ${a.code} to Unassigned`} onClick={() => dispatch({ type: 'moveDraft', code: a.code, term: null })} /></>
                : !own(a) ? null
                : <Pin on={own(a)!.term === term} code={a.code} term={term} onClick={() => dispatch({ type: 'moveDraft', code: a.code, term: own(a)!.term === term ? null : term })} />}</span>
            </div>
            {unchecked && light === 'green' && <div className="flag plain">We haven’t checked this course’s prerequisites. See its outline.</div>}
            {light !== 'green' && <div className="flag"><Icon name="warn" size={13} />{reasons.map((r) => r.text).join('. ')}</div>}
          </div>
        ))}
        {slots.map((s, i) => <Link className="slot auto-slot" to="/app/courses" key={i}><span>Choose a course</span><span className="grow">{s.area}</span><span>{s.credits} cr</span></Link>)}
        {plan ? empty && !coop && <p className="empty">Nothing planned this term.</p>
          : coop ? drafts.length === 0 && <Link className="slot" to="/app/courses">Add 1 more course (3 credits) from the explorer</Link>
          : drafts.length === 0 && <p className="empty">No courses yet. Add some from the explorer.</p>}
      </Fold>
    </section>
  )
}

const Clear = ({ label, onClick }: { label: string; onClick: () => void }) => (
  <button type="button" className="x" aria-label={label} title={label} onClick={onClick}><Icon name="close" size={13} /></button>
)

/** Filled holds the course in its term. Outlined leaves it to auto plan. To remove a course, open it. */
const Pin = ({ on, code, term, onClick }: { on: boolean; code: string; term: TermId; onClick: () => void }) => {
  const label = on ? `Stays in ${termName(term)}. Click to let auto plan move it.` : `Auto plan can move this. Click to keep it in ${termName(term)}.`
  return <button type="button" className="x pin" aria-pressed={on} aria-label={`Keep ${code} in ${termName(term)}`} title={label} onClick={onClick}><Icon name="pin" size={15} /></button>
}

const HOLD_MS = 2000

/** Hold for two seconds, then release. Keyboard and screen reader users press Enter instead. */
function HoldToUndo({ onUndo }: { onUndo: () => void }) {
  const [phase, setPhase] = useState<'idle' | 'holding' | 'armed'>('idle')
  const timer = useRef<number>(undefined)
  const stop = () => { window.clearTimeout(timer.current); setPhase('idle') }
  useEffect(() => () => window.clearTimeout(timer.current), [])
  return (
    <button
      type="button" className="coop-btn hold" data-phase={phase}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setPhase('holding'); timer.current = window.setTimeout(() => setPhase('armed'), HOLD_MS) }}
      onPointerUp={() => { const go = phase === 'armed'; stop(); if (go) onUndo() }}
      onPointerCancel={stop}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onUndo() } }}
      onClick={(e) => { if (e.detail === 0) onUndo() }}
    >
      <i style={{ transitionDuration: phase === 'holding' ? `${HOLD_MS}ms` : '150ms' }} />
      <span>{phase === 'armed' ? 'Release to undo' : <><Icon name="check" size={13} />Co-op term · Hold to undo</>}</span>
    </button>
  )
}
