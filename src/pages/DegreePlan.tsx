import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { AutoPlan } from '../components/AutoPlan'
import { Breakdown } from '../components/Breakdown'
import { dropZone, liftable } from '../components/dragCourse'
import { Icon } from '../components/Icon'
import { useToast } from '../components/Toast'
import { useCreate } from '../components/useCreate'
import { useCourse } from '../components/useCourse'
import { creditsOf, findCourse } from '../data/catalog'
import { suggest, type Suggestion } from '../data/suggest'
import { CURRENT_TERM, NEXT_IS_UPCOMING } from '../data/calendar'
import { COOP_COURSES, DEGREE_CREDITS } from '../data/sample'
import { tally } from '../engine/audit'
import type { PlanSlot } from '../engine/autoplan'
import { checkPlacement, COOP_MAX_CREDITS, coopRoom } from '../engine/rules'
import { termName } from '../engine/terms'
import type { Attempt, TermId } from '../engine/types'
import type { Checked } from '../state/createPlan'
import { useNeeds } from '../state/planner'
import { choicesAfterCoop, isAhead, isAwaitingGrade, isCurrent, isDraft, isEnrolledAhead, isUnconfirmed, seasonal, slotId, useStore } from '../state/store'

const sum = (as: { credits: number }[]) => as.reduce((n, a) => n + a.credits, 0)
const count = (n: number) => `${n} ${n === 1 ? 'course' : 'courses'}`

export function DegreePlan() {
  const { state, dispatch, derived } = useStore()
  const toast = useToast()
  const [picked, setPicked] = useState<string | null>(null)
  const total = derived.upcoming.length
  const { phase, ready, run, create } = useCreate(total)
  const needs = useNeeds(state)
  const { coop } = state
  const drafts = state.attempts.filter(isDraft)
  const runs = useMemo(() => seasonal(), [state.catalog])
  const ideas = useMemo(() => suggest(state.auto.slots, derived.sources, derived.planRules, runs), [state.auto.slots, derived.sources, derived.planRules, runs])
  // A term past graduation isn't on the page, so what's in it waits with the unassigned ones.
  const shown = useMemo(() => new Set(derived.upcoming), [derived.upcoming])
  const lists = useMemo(() => {
    const spot = new Map(state.auto.order.map((id, i) => [id, i]))
    const out = new Map<TermId | null, Item[]>([[null, []], ...[...shown].map((t) => [t, []] as [TermId, Item[]])])
    const add = (term: TermId | null, item: Item) => out.get(term && shown.has(term) ? term : null)!.push(item)
    for (const a of state.attempts) if (isAhead(a) && !isUnconfirmed(a)) add(a.term, { id: a.code, credits: a.credits, course: a })
    for (const x of state.auto.slots) if (shown.has(x.term)) add(x.term, { id: slotId(x.code), credits: x.credits, slot: x })
    for (const all of out.values()) all.sort((a, b) => (spot.get(a.id) ?? Infinity) - (spot.get(b.id) ?? Infinity) || 0)
    return out
  }, [state.attempts, state.auto.slots, state.auto.order, shown])
  const itemsIn = (term: TermId | null): Item[] => lists.get(term) ?? NONE
  const unassigned = itemsIn(null)
  const current = state.attempts.filter(isCurrent)
  const unconfirmed = state.attempts.filter(isUnconfirmed)
  const past = [...new Set(state.attempts.filter((a) => a.state === 'completed' || isAwaitingGrade(a)).map((a) => a.term!))].sort().reverse()
  const next = derived.nextTerm
  const nextItems = itemsIn(next)
  const { done, total: areas } = tally(derived.programs.flatMap((p) => p.areas))

  /** Courses whose prerequisites won't be done by the term they're in. */
  const stuck = drafts.filter((a) => {
    const known = a.term && shown.has(a.term) && findCourse(a.code)
    return known && checkPlacement(known, a.term!, derived.planRules).light === 'red'
  }).map((a) => a.code)

  // Kept between renders, so handing over one term doesn't draw all the others again.
  const roomFor = useCallback((term: TermId, id: string) => {
    if (!coop[term]) return { ok: true as boolean, reason: undefined }
    const all = [...state.attempts.filter(isAhead).map((a) => ({ id: a.code, a })), ...state.auto.slots.map((x) => ({ id: slotId(x.code), a: { code: x.code, title: x.area, credits: x.credits, term: x.term, state: 'draft' as const } }))]
    const moving = all.find((x) => x.id === id)?.a
    return coopRoom(all.filter((x) => x.a.term === term && x.id !== id).map((x) => x.a), { code: id, title: '', credits: moving?.credits ?? creditsOf(id) })
  }, [state.attempts, state.auto.slots, coop])
  const place = useCallback((id: string, term: TermId | null, order?: string[]) => {
    if (!term && id.startsWith('#')) return false
    const room = term ? roomFor(term, id) : { ok: true, reason: undefined }
    if (!room.ok) { toast(room.reason ?? 'That course doesn’t fit there'); return false }
    dispatch({ type: 'moveItem', id, term, order: order ?? [...(lists.get(term) ?? NONE).map((x) => x.id).filter((x) => x !== id), id] })
    setPicked(null)
    return true
  }, [roomFor, lists, toast, dispatch])
  const drag = useMemo<Drag>(() => ({ picked, place, roomFor, ideas, runs }), [picked, place, roomFor, ideas, runs])

  const make = (plan: Promise<Checked>) => {
    setPicked(null)
    const before = { attempts: state.attempts, coop: state.coop, auto: state.auto, graduation: state.profile.graduation }
    void create(plan, ({ next: { attempts, coop, auto, plan: made, shifted }, graduation }) => {
      dispatch({ type: 'plan', attempts, coop, auto, graduation })
      const moved = shifted.length ? ` ${count(shifted.length)} you placed changed terms.` : ''
      window.setTimeout(() => toast(made.ok ? `Plan created, with no term over ${auto.load} credits.${moved}` : `Plan created, but not everything fit. Try a higher course load or a later date.`, () => dispatch({ type: 'plan', ...before })), 900)
    }, () => toast('We couldn’t create a plan. Nothing was changed. Try again.'))
  }

  return (
    <>
      <h1>Degree plan</h1>
      <p className="sub">Map out next term and track what still counts toward graduation.</p>

      <div className="stats">
        {needs.value ? (
          <div className="by-program">
            <span>Credits completed</span>
            <dl>
              {needs.value.programs.map((p) => <div key={p.id}><dt>{p.name}</dt><dd><b>{p.done}</b> / {p.need}</dd></div>)}
              <Breakdown needs={needs.value} />
            </dl>
            <small>{needs.value.done} of about {needs.value.need} needed{needs.value.extra > 0 && ` · ${needs.value.extra} extra`}</small>
          </div>
        ) : state.programs.length && !needs.fresh ? <div className="by-program" aria-busy="true"><span>Credits completed</span><dl className="counting"><i /><i /><i /></dl><small>Counting…</small></div>
          : <div><span>Completed credits</span><b>{derived.credits} / {DEGREE_CREDITS}</b><small>SFU’s minimum to graduate</small></div>}
        <div><span>{NEXT_IS_UPCOMING ? 'Upcoming' : 'Next'} semester: {termName(next)}</span>
          {coop[next] ? <><b>Co-op term</b><small>Up to {COOP_MAX_CREDITS} credits</small></> : <><b>{sum(nextItems)} credits</b><small>{count(nextItems.length)} planned</small></>}
        </div>
        <div><span>Target graduation</span><b>{state.profile.graduation ? termName(state.profile.graduation) : 'Not set'}</b><small>{state.profile.graduation ? `${derived.upcoming.length} terms left, summers included` : <Link to="/app/profile">Choose a term</Link>}</small></div>
        <Link to="/app/requirements"><span>Requirements done</span><b>{areas ? `${done} of ${areas}` : '–'}</b><small className="row between">{areas - done} left<em>View<Icon name="arrow" size={13} /></em></small></Link>
      </div>

      <AutoPlan phase={phase} onCreate={make} />
      {stuck.length > 0 && phase === 'idle' && <div className="auto-note bad stuck" role="status"><Icon name="warn" size={15} /><p><b>{stuck.join(', ')}</b> {stuck.length === 1 ? 'needs a prerequisite first. Move it later, or create a new plan to fix it.' : 'need prerequisites first. Move them later, or create a new plan to fix them.'}</p></div>}

      <div className="split plan">
        <div className="grow">
          <h2 className="label">Current</h2>
          <Term name={termName(CURRENT_TERM)} note={`${sum(current)} credits · In progress`} open>
            {current.map((a) => <Row key={a.code} a={a} tag="Enrolled" />)}
            {unconfirmed.length > 0 && <div className="confirm"><p>Did you enrol in {unconfirmed.length === 1 ? 'this' : 'these'}? Anything you don’t mark goes back into your next plan.</p>{unconfirmed.map((a) => <Unconfirmed key={a.code} a={a} />)}</div>}
            {!current.length && !unconfirmed.length && <p className="empty">No courses in progress.</p>}
          </Term>
          <div className="row between"><h2 className="label">Upcoming</h2>{!unassigned.length && <Link className="link" to="/app/courses">Explore courses</Link>}</div>
          {derived.upcoming.map((term, i) => <Upcoming key={`${term} ${run}`} term={term} first={i === 0} upcoming={i === 0 && NEXT_IS_UPCOMING} items={itemsIn(term)} loading={i >= ready} drag={drag} />)}
          {past.length > 0 && <h2 className="label">Past</h2>}
          {past.map((term) => {
            const rows = state.attempts.filter((a) => a.term === term && (a.state === 'completed' || isAwaitingGrade(a)))
            const waiting = rows.filter(isAwaitingGrade).length
            return <Term key={term} name={termName(term)} note={`${sum(rows)} credits · ${waiting ? `Waiting for ${waiting === 1 ? '1 grade' : `${waiting} grades`}` : 'Completed'}`} open={waiting > 0}>{waiting > 0 && <p className="small waiting">When your grades are out, upload a new transcript in <Link className="text-link" to="/app/profile">Profile</Link>.</p>}{rows.map((a) => <Row key={a.code} a={a} tag={a.grade ?? (isAwaitingGrade(a) ? 'No grade yet' : 'Completed')} />)}</Term>
          })}
        </div>

        {unassigned.length > 0 && <section className="card tray" ref={dropZone({ drop: (id, order) => place(id, null, order), accepts: (id) => !id.startsWith('#') })}>
          <h2>Unassigned</h2>
          <p className="small">Drag one to a term, or click it and then “Drop here”.</p>
          <div className="tray-list" data-list>
            {unassigned.map(({ id, credits, course }) => course && (
              <div className="tray-item" key={id} {...liftable(id)}>
                <div className="tray-row" data-picked={picked === id}>
                  <button type="button" aria-pressed={picked === id} onClick={() => setPicked(picked === id ? null : id)}>{course.code}<small>{course.title} · {credits} credits</small></button>
                  {picked === id && <span className="code">Picked</span>}
                  <Clear label={`Remove ${course.code}`} onClick={() => { dispatch({ type: 'removeDraft', code: course.code }); setPicked(null) }} />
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

const NONE: Item[] = []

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

const Upcoming = memo(function Upcoming({ term, first, upcoming, items, loading, drag }: { term: TermId; first: boolean; /** SFU's exams have begun, so this term is next up. */ upcoming: boolean; items: Item[]; loading: boolean; drag: Drag }) {
  const { state, dispatch, derived } = useStore()
  const toast = useToast()
  const [open, setOpen] = useState(first || items.length > 0)
  const enrolled = items.filter((x) => x.course && isEnrolledAhead(x.course))
  const coop = state.coop[term]
  const credits = sum(items) + (coop?.course ? 1 : 0)
  const needsPracticum = coop && !coop.course
  const empty = !items.length
  const room = drag.picked ? drag.roomFor(term, drag.picked) : null
  const checks = new Map(items.flatMap(({ course: a }) => {
    const known = a && findCourse(a.code)
    return a ? [[a.code, { unchecked: known?.unchecked ?? !known, offSeason: !drag.runs(a.code, term), ...(known ? checkPlacement(known, term, derived.planRules) : { light: 'green' as const, reasons: [] }) }] as const] : []
  }))
  const problems = [...checks].filter(([code, c]) => c.light !== 'green' && !enrolled.some((x) => x.id === code)).length

  const start = () => {
    if (sum(enrolled) > COOP_MAX_CREDITS - 1) return toast(`You’re enrolled in ${count(enrolled.length)} this term, and a co-op term fits one. Unmark the others first.`)
    dispatch({ type: 'startCoop', term })
    const courses = items.filter((x) => x.course).length - enrolled.length
    const choices = items.filter((x) => x.slot).length
    const lost = state.auto.slots.length - choicesAfterCoop(state, term).length
    const said = [
      courses && `${count(courses)} moved to Unassigned. A co-op term fits one beside co-op.`,
      choices > lost && `${choices - lost === 1 ? '1 choice' : `${choices - lost} choices`} moved to a later term.`,
      lost && `${lost === 1 ? '1 choice has' : `${lost} choices have`} no room. Create a new plan to fit ${lost === 1 ? 'it' : 'them'} in.`,
    ].filter(Boolean)
    if (said.length) toast(said.join(' '))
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
      data-next={upcoming || enrolled.length > 0}
      data-guide={first ? 'next-term' : undefined}
    >
      <div className="term-line">
        <button type="button" className="term-head" data-action={!coop && !drag.picked} aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className="term-name">{termName(term)}</span>
          {!open && (needsPracticum || problems > 0) && <span className="warn-dot" title="Something needs a look"><Icon name="warn" size={13} /></span>}
          {coop && <span className="coop-badge"><Icon name="star" size={12} />Co-op term</span>}
          <span className="small">{coop ? `${credits} of ${COOP_MAX_CREDITS} credits` : !empty ? `${credits} credits · ${enrolled.length ? `Enrolled in ${enrolled.length} of ${count(items.length)}` : 'Not registered'}` : 'No classes'}</span>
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
            ? <CourseBar key={id} a={course} term={term} next={upcoming || enrolled.length > 0} check={checks.get(course.code)!} />
            : <SlotBar key={id} slot={slot!} ideas={drag.ideas.get(slot!.code) ?? []} />)}
        </div>
        {empty && (coop ? <Link className="slot" to="/app/courses">Add 1 more course (3 credits) from the explorer</Link> : <p className="empty">Nothing here yet. Drag a course in, or add one from the explorer.</p>)}
      </Fold>
    </section>
  )
})

type Flags = { light: string; reasons: { text: string }[]; unchecked: boolean; offSeason: boolean }

function CourseBar({ a, term, next, check: { light, reasons, unchecked, offSeason } }: { a: Attempt; term: TermId; next: boolean; check: Flags }) {
  const { dispatch } = useStore()
  const course = useCourse()
  // SFU has already let them in, so there's nothing left to warn about or move.
  const enrolled = isEnrolledAhead(a)
  return (
    <div className="draft" data-light={enrolled ? 'green' : light} data-enrolled={enrolled} {...(enrolled ? { 'data-item': a.code } : liftable(a.code))}>
      <div className="course-row static">
        <span className="code">{a.code}</span>
        <button type="button" className="grow title-btn" onClick={() => course.open(a.code)}>{a.title}</button>
        <span className="small">{a.credits} cr</span>
        {next && <button type="button" className="enrol" data-nodrag aria-pressed={enrolled} aria-label={`Enrolled in ${a.code}`} title={enrolled ? 'Click if you’re not in this course after all' : 'Click once you’ve enrolled in this on goSFU'} onClick={() => dispatch({ type: 'enrol', code: a.code, on: !enrolled })}>{enrolled ? <><Icon name="check" size={13} />Enrolled</> : 'Enrolled?'}</button>}
        <span className="end">{!enrolled && <Clear label={`Move ${a.code} to Unassigned`} onClick={() => dispatch({ type: 'moveDraft', code: a.code, term: null })} />}</span>
      </div>
      {!enrolled && light !== 'green' && <div className="flag"><Icon name="warn" size={13} />{reasons.map((r) => r.text).join('. ')}</div>}
      {!enrolled && offSeason && <div className="flag plain">Not normally offered in {termName(term).split(' ')[0]}.</div>}
      {!enrolled && unchecked && light === 'green' && <div className="flag plain">We haven’t checked this course’s prerequisites. See its outline.</div>}
    </div>
  )
}

/** Planned for a term that's now under way, and never marked as enrolled. */
function Unconfirmed({ a }: { a: Attempt }) {
  const { dispatch } = useStore()
  const toast = useToast()
  const course = useCourse()
  const mark = () => {
    dispatch({ type: 'enrol', code: a.code, on: true })
    toast(`${a.code} is in your current semester.`, () => dispatch({ type: 'enrol', code: a.code, on: false }))
  }
  return (
    <div className="course-row static">
      <span className="code">{a.code}</span>
      <button type="button" className="grow title-btn" onClick={() => course.open(a.code)}>{a.title}</button>
      <span className="small">{a.credits} cr</span>
      <button type="button" className="enrol" aria-label={`Enrolled in ${a.code}`} onClick={mark}>Enrolled?</button>
      <span className="end"><Clear label={`Not enrolled: move ${a.code} to Unassigned`} onClick={() => dispatch({ type: 'moveDraft', code: a.code, term: null })} /></span>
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
  const hide = () => {
    const before = { attempts: state.attempts, coop: state.coop, auto: state.auto, graduation: state.profile.graduation }
    dispatch({ type: 'removeSlot', code: slot.code })
    toast(`Hidden for now. You still need it: ${name}.`, () => dispatch({ type: 'plan', ...before }))
  }
  return (
    <div className="draft open-slot" {...liftable(slotId(slot.code))}>
      <div className="course-row static">
        <span className="code">Choose</span>
        <span className="grow">{name}</span>
        <span className="small">{slot.credits} cr</span>
        <span className="end"><Clear label={`Hide this choice: ${name}`} onClick={hide} /></span>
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
