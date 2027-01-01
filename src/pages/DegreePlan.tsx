import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { AutoPlan } from '../components/AutoPlan'
import { dropZone, liftable } from '../components/dragCourse'
import { Icon } from '../components/Icon'
import { useToast } from '../components/Toast'
import { usePlanReveal } from '../components/usePlanReveal'
import { useCourse } from '../components/useCourse'
import { creditsOf, findCourse, programList } from '../data/catalog'
import { suggest, type Suggestion } from '../data/suggest'
import { COOP_COURSES, CURRENT_TERM, DEGREE_CREDITS } from '../data/sample'
import { tally } from '../engine/audit'
import type { PlanSlot } from '../engine/autoplan'
import { stillNeeded } from '../engine/autoplan'
import { otherCredits, programCredits } from '../engine/programCredits'
import { checkPlacement, COOP_MAX_CREDITS, coopRoom } from '../engine/rules'
import { termName } from '../engine/terms'
import type { Attempt, TermId } from '../engine/types'
import { isDraft, planInput, rulesOf, seasonal, slotId, useStore } from '../state/store'

const sum = (as: { credits: number }[]) => as.reduce((n, a) => n + a.credits, 0)
const count = (n: number) => `${n} ${n === 1 ? 'course' : 'courses'}`

export function DegreePlan() {
  const { state, dispatch, derived } = useStore()
  const toast = useToast()
  const [picked, setPicked] = useState<string | null>(null)
  // Goes up with each plan, so every term hands over from its skeleton again.
  const [run, setRun] = useState(0)
  const total = derived.upcoming.length
  const ready = usePlanReveal(run, total)
  const { coop } = state
  const drafts = state.attempts.filter(isDraft)
  const runs = useMemo(() => seasonal(), [state.catalog])
  const ideas = useMemo(() => suggest(state.auto.slots, derived.sources, derived.planRules, runs), [state.auto.slots, derived.sources, derived.planRules, runs])
  const spot = new Map(state.auto.order.map((id, i) => [id, i]))
  // A term past graduation isn't on the page, so what's in it waits with the unassigned ones.
  const shown = new Set(derived.upcoming)
  const itemsIn = (term: TermId | null): Item[] => {
    const here = (t: TermId | null) => (term ? t === term : !t || !shown.has(t))
    return [
      ...drafts.filter((a) => here(a.term)).map((a) => ({ id: a.code, credits: a.credits, course: a })),
      ...state.auto.slots.filter((x) => here(x.term)).map((x) => ({ id: slotId(x.code), credits: x.credits, slot: x })),
    ].sort((a, b) => (spot.get(a.id) ?? Infinity) - (spot.get(b.id) ?? Infinity) || 0)
  }
  const unassigned = itemsIn(null)
  const current = state.attempts.filter((a) => a.state === 'enrolled')
  const past = [...new Set(state.attempts.filter((a) => a.state === 'completed').map((a) => a.term!))].sort().reverse()
  const next = derived.nextTerm
  const nextItems = itemsIn(next)
  const { done, total: areas } = tally(derived.programs.flatMap((p) => p.areas))

  // A concentration's courses are already part of its major.
  const all = useMemo(() => {
    const kinds = new Map(programList().map((p) => [p.code, p.kind]))
    return derived.sources.flatMap((p, i) => (['major', 'minor'].includes(kinds.get(p.id) ?? '') ? [programCredits(p, derived.programs[i]!, derived.rules, creditsOf)] : []))
  }, [derived])
  const mine = all.filter((p) => p.need > 0)
  // Drafts don't change what the degree needs, so moving one around doesn't count it all again.
  const taken = JSON.stringify(state.attempts.filter((a) => !isDraft(a)))
  const others = useMemo(() => (all.length && mine.length === all.length ? otherCredits(all, rulesOf(state), stillNeeded(planInput(state))) : null),
    [taken, state.programs, state.admittedTo, state.overrides, state.profile.admitted, state.profile.transferCredits, state.catalog])
  /** Courses whose prerequisites won't be done by the term they're in. */
  const stuck = drafts.filter((a) => {
    const known = a.term && shown.has(a.term) && findCourse(a.code)
    return known && checkPlacement(known, a.term!, derived.planRules).light === 'red'
  }).map((a) => a.code)

  const roomFor = (term: TermId, id: string) => {
    if (!coop[term]) return { ok: true as boolean, reason: undefined }
    const all = [...drafts.map((a) => ({ id: a.code, a })), ...state.auto.slots.map((x) => ({ id: slotId(x.code), a: { code: x.code, title: x.area, credits: x.credits, term: x.term, state: 'draft' as const } }))]
    const moving = all.find((x) => x.id === id)?.a
    return coopRoom(all.filter((x) => x.a.term === term && x.id !== id).map((x) => x.a), { code: id, title: '', credits: moving?.credits ?? creditsOf(id) })
  }
  const place = (id: string, term: TermId | null, order?: string[]) => {
    const room = term ? roomFor(term, id) : { ok: true, reason: undefined }
    if (!room.ok) { toast(room.reason ?? 'That course doesn’t fit there'); return false }
    dispatch({ type: 'moveItem', id, term, order: order ?? [...itemsIn(term).map((x) => x.id).filter((x) => x !== id), id] })
    setPicked(null)
    return true
  }
  const drag = { picked, place, roomFor, ideas, runs }

  return (
    <>
      <h1>Degree plan</h1>
      <p className="sub">Map out next term and track what still counts toward graduation.</p>

      <div className="stats">
        {mine.length ? (
          <div className="by-program" title="Our count from SFU’s rules: the upper division units each program asks for, plus the lower division courses it names in its own subject. Electives and others is everything else the degree needs, including breadth and required courses in other subjects.">
            <span>Credits completed</span>
            <dl>{mine.map((p) => <div key={p.id}><dt>{p.name}</dt><dd><b>{p.done}</b> / {p.need}</dd></div>)}
              {others && <div><dt>Electives and others</dt><dd><b>{others.done}</b> / {others.need}</dd></div>}</dl>
            <small>{others ? `${others.counted} of about ${Math.round(others.total)} total${others.retake ? `, plus ${others.retake} to retake` : ''}` : `${derived.credits} of ${DEGREE_CREDITS} total`} · our count</small>
          </div>
        ) : <div><span>Completed credits</span><b>{derived.credits} / {DEGREE_CREDITS}</b><small>SFU’s minimum to graduate</small></div>}
        <div><span>Upcoming semester: {termName(next)}</span>
          {coop[next] ? <><b>Co-op term</b><small>Up to {COOP_MAX_CREDITS} credits</small></> : <><b>{sum(nextItems)} credits</b><small>{count(nextItems.length)} planned</small></>}
        </div>
        <div><span>Target graduation</span><b>{state.profile.graduation ? termName(state.profile.graduation) : 'Not set'}</b><small>{state.profile.graduation ? `${derived.upcoming.length} terms left, summers included` : <Link to="/app/profile">Choose a term</Link>}</small></div>
        <Link to="/app/requirements"><span>Requirements done</span><b>{areas ? `${done} of ${areas}` : '–'}</b><small className="row between">{areas - done} left<em>View<Icon name="arrow" size={13} /></em></small></Link>
      </div>

      <AutoPlan progress={ready < total ? { ready, total } : null} onCreate={() => { setRun(run + 1); setPicked(null) }} />
      {stuck.length > 0 && ready >= total && <div className="auto-note bad stuck" role="status"><Icon name="warn" size={15} /><p><b>{stuck.join(', ')}</b> {stuck.length === 1 ? 'needs a prerequisite first. Move it later, or create a new plan to fix it.' : 'need prerequisites first. Move them later, or create a new plan to fix them.'}</p></div>}

      <div className="split plan">
        <div className="grow">
          <h2 className="label">Current</h2>
          <Term name={termName(CURRENT_TERM)} note={`${sum(current)} credits · In progress`} open>
            {current.map((a) => <Row key={a.code} a={a} tag="Enrolled" />)}
            {!current.length && <p className="empty">No courses in progress.</p>}
          </Term>
          <div className="row between"><h2 className="label">Upcoming</h2>{!unassigned.length && <Link className="link" to="/app/courses">Explore courses</Link>}</div>
          {derived.upcoming.map((term, i) => <Upcoming key={`${term} ${run}`} term={term} first={i === 0} items={itemsIn(term)} loading={i >= ready} drag={drag} />)}
          {past.length > 0 && <h2 className="label">Past</h2>}
          {past.map((term) => {
            const rows = state.attempts.filter((a) => a.term === term && a.state === 'completed')
            return <Term key={term} name={termName(term)} note={`${sum(rows)} credits · Completed`}>{rows.map((a) => <Row key={a.code} a={a} tag={a.grade ?? 'Completed'} />)}</Term>
          })}
        </div>

        {unassigned.length > 0 && <section className="card tray" ref={dropZone({ drop: (id, order) => place(id, null, order) })}>
          <h2>Unassigned</h2>
          <p className="small">Drag one to a term, or click it and then “Drop here”.</p>
          <div className="tray-list" data-list>
            {unassigned.map(({ id, credits, course, slot }) => (
              <div className="tray-item" key={id} {...liftable(id)}>
                <div className="tray-row" data-picked={picked === id}>
                  <button type="button" aria-pressed={picked === id} onClick={() => setPicked(picked === id ? null : id)}>{course?.code ?? 'Choose a course'}<small>{course?.title ?? slotName(slot!)} · {credits} credits</small></button>
                  {picked === id && <span className="code">Picked</span>}
                  <Clear label={course ? `Remove ${course.code}` : `Remove this choice for ${slotName(slot!)}`} onClick={() => { dispatch(course ? { type: 'removeDraft', code: course.code } : { type: 'removeSlot', code: slot!.code }); setPicked(null) }} />
                </div>
              </div>
            ))}
          </div>
          <Link className="btn block" to="/app/courses">Explore courses</Link>
        </section>}
      </div>
    </>
  )
}

/** A course in a term, or a choice the plan left open. */
type Item = { id: string; credits: number; course?: Attempt; slot?: PlanSlot }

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
  place: (id: string, term: TermId | null, order?: string[]) => boolean
  roomFor: (term: TermId, id: string) => { ok: boolean; reason?: string }
  ideas: Map<string, Suggestion[]>
  runs: (code: string, term: TermId) => boolean
}

function Upcoming({ term, first, items, loading, drag }: { term: TermId; first: boolean; items: Item[]; loading: boolean; drag: Drag }) {
  const { state, dispatch, derived } = useStore()
  const toast = useToast()
  const [open, setOpen] = useState(first || items.length > 0)
  const coop = state.coop[term]
  const credits = sum(items) + (coop?.course ? 1 : 0)
  const needsPracticum = coop && !coop.course
  const empty = !items.length
  const room = drag.picked ? drag.roomFor(term, drag.picked) : null
  const checks = new Map(items.flatMap(({ course: a }) => {
    const known = a && findCourse(a.code)
    return a ? [[a.code, { unchecked: known?.unchecked ?? !known, offSeason: !drag.runs(a.code, term), ...(known ? checkPlacement(known, term, derived.planRules) : { light: 'green' as const, reasons: [] }) }] as const] : []
  }))
  const problems = [...checks.values()].filter((c) => c.light !== 'green').length

  const start = () => {
    dispatch({ type: 'startCoop', term })
    if (items.length) toast(`${count(items.length)} moved to Unassigned. A co-op term fits one beside co-op.`)
  }

  return (
    <section
      className="term"
      ref={dropZone({ drop: (id, order) => { const ok = drag.place(id, term, order); if (ok) setOpen(true); return ok }, accepts: (id) => drag.roomFor(term, id).ok, open: () => setOpen(true) })}
      data-empty={empty && !coop}
      data-coop={!!coop}
      data-loading={loading}
      aria-busy={loading}
      inert={loading}
      data-guide={first ? 'next-term' : undefined}
    >
      <div className="term-line">
        <button type="button" className="term-head" data-action={!coop && !drag.picked} aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className="term-name">{termName(term)}</span>
          {!open && (needsPracticum || problems > 0) && <span className="warn-dot" title="Something needs a look"><Icon name="warn" size={13} /></span>}
          {coop && <span className="coop-badge"><Icon name="star" size={12} />Co-op term</span>}
          <span className="small">{coop ? `${credits} of ${COOP_MAX_CREDITS} credits` : !empty ? `${credits} credits · Not registered` : 'No classes'}</span>
          <span className={`chev ${open ? 'flip' : ''}`}><Icon name="chevron" /></span>
        </button>
        {!coop && !drag.picked && <button type="button" className="coop-btn" data-guide={first ? 'coop' : undefined} onClick={start}><Icon name="plus" size={13} />Make this a co-op term</button>}
        {drag.picked && <button type="button" className="drop" disabled={!room?.ok} title={room?.reason} onClick={() => { drag.place(drag.picked!, term); setOpen(true) }}>{room?.ok ? 'Drop here' : 'Full'}</button>}
      </div>
      <Fold open={open}>
        {needsPracticum && <div className="coop-note"><Icon name="warn" size={14} />Co-op practicum course still needs to be added</div>}
        {coop && <HoldToUndo onUndo={() => dispatch({ type: 'endCoop', term })} />}
        {needsPracticum && (
          <div className="coop-options"><div className="small">Choose your co-op course (1 credit)</div>
            {COOP_COURSES.map((c) => <button type="button" key={c} onClick={() => dispatch({ type: 'pickCoopCourse', term, course: c })}>{c}</button>)}
          </div>
        )}
        {coop?.course && (
          <div className="course-row static"><span className="code">{coop.course.split(' · ')[0]}</span><span className="grow">{coop.course.split(' · ')[1]}</span><span className="small">1 cr</span><button type="button" className="link end" onClick={() => dispatch({ type: 'pickCoopCourse', term, course: null })}>Change</button></div>
        )}
        <div className="plan-list" data-list>
          {items.map(({ id, course, slot }) => course
            ? <CourseBar key={id} a={course} term={term} check={checks.get(course.code)!} />
            : <SlotBar key={id} slot={slot!} ideas={drag.ideas.get(slot!.code) ?? []} />)}
        </div>
        {empty && (coop ? <Link className="slot" to="/app/courses">Add 1 more course (3 credits) from the explorer</Link> : <p className="empty">Nothing here yet. Drag a course in, or add one from the explorer.</p>)}
      </Fold>
    </section>
  )
}

type Checked = { light: string; reasons: { text: string }[]; unchecked: boolean; offSeason: boolean }

function CourseBar({ a, term, check: { light, reasons, unchecked, offSeason } }: { a: Attempt; term: TermId; check: Checked }) {
  const { dispatch } = useStore()
  const course = useCourse()
  return (
    <div className="draft" data-light={light} {...liftable(a.code)}>
      <div className="course-row static">
        <span className="code">{a.code}</span>
        <button type="button" className="grow title-btn" onClick={() => course.open(a.code)}>{a.title}</button>
        <span className="small">{a.credits} cr</span>
        <span className="end"><Clear label={`Move ${a.code} to Unassigned`} onClick={() => dispatch({ type: 'moveDraft', code: a.code, term: null })} /></span>
      </div>
      {light !== 'green' && <div className="flag"><Icon name="warn" size={13} />{reasons.map((r) => r.text).join('. ')}</div>}
      {offSeason && <div className="flag plain">Not normally offered in {termName(term).split(' ')[0]}.</div>}
      {unchecked && light === 'green' && <div className="flag plain">We haven’t checked this course’s prerequisites. See its outline.</div>}
    </div>
  )
}

/** A choice between prerequisites has no requirement of its own, and its courses are listed beside it. */
const slotName = (slot: PlanSlot) => (slot.from ? slot.area : 'A prerequisite for a later course')

/** A choice the plan left to the student, with a few courses that would do. */
function SlotBar({ slot, ideas }: { slot: PlanSlot; ideas: Suggestion[] }) {
  const { state, dispatch } = useStore()
  const toast = useToast()
  const course = useCourse()
  const name = slotName(slot)
  const pick = (code: string) => {
    const before = { attempts: state.attempts, coop: state.coop, auto: state.auto, graduation: state.profile.graduation }
    dispatch({ type: 'addDraft', code, term: slot.term, slot: slot.code })
    toast(`${code} added.`, () => dispatch({ type: 'plan', ...before }))
  }
  return (
    <div className="draft open-slot" {...liftable(slotId(slot.code))}>
      <div className="course-row static">
        <span className="code">Choose</span>
        <span className="grow">{name}</span>
        <span className="small">{slot.credits} cr</span>
        <span className="end"><Clear label={`Move this choice for ${name} to Unassigned`} onClick={() => dispatch({ type: 'moveItem', id: slotId(slot.code), term: null, order: [] })} /></span>
      </div>
      <div className="ideas">
        {ideas.map(({ course: c, also }) => (
          <span className="idea" key={c.code} data-nodrag>
            <button type="button" title={`${c.title}${also ? '. Also counts toward something else you still need' : ''}`} onClick={() => course.open(c.code)}><b>{c.code}</b><span>{c.title}</span></button>
            <button type="button" className="idea-add" aria-label={`Add ${c.code} for ${name}`} title={`Add ${c.code}`} onClick={() => pick(c.code)}><Icon name="plus" size={14} /></button>
          </span>
        ))}
        <Link className="link" data-nodrag to="/app/courses">{ideas.length ? 'More' : 'Find a course'}</Link>
      </div>
    </div>
  )
}

const Clear = ({ label, onClick }: { label: string; onClick: () => void }) => (
  <button type="button" className="x" data-nodrag aria-label={label} title={label} onClick={onClick}><Icon name="close" size={13} /></button>
)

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
