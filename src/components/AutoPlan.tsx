import { useDeferredValue, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { programTitle } from '../data/catalog'
import { graduationChoices, LOADS, MAX_COOPS, NORMAL_LOAD, type Choice } from '../engine/autoplan'
import { termName } from '../engine/terms'
import type { TermId } from '../engine/types'
import { GRADUATION_TERMS } from '../pages/Profile'
import { createPlan, inputFor, ownPart, type Wanted } from '../state/createPlan'
import { isDraft, useStore } from '../state/store'
import { Icon } from './Icon'
import { useToast } from './Toast'

const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`

/** `ready` terms of `total` have been handed over from their skeletons. */
export type Progress = { ready: number; total: number }

/** One element in three shapes: a pill, the panel it opens into, and the progress bar it shrinks to. */
export function AutoPlan({ progress, onCreate }: { progress: Progress | null; onCreate: () => void }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const pill = useRef<HTMLButtonElement>(null)
  const id = useId()
  const shape = progress ? 'busy' : open ? 'open' : 'pill'

  // Each shape measures itself, and the box animates to that size.
  useLayoutEffect(() => {
    const el = box.current!
    const layer = el.querySelector<HTMLElement>(`[data-layer='${shape}']`)!
    const fit = () => { el.style.width = `${layer.offsetWidth + 2}px`; el.style.height = `${layer.offsetHeight + 2}px` }
    fit()
    const watch = new ResizeObserver(fit)
    watch.observe(layer)
    return () => watch.disconnect()
  }, [shape])

  // The pill can only take focus once it's showing again.
  const refocus = useRef(false)
  const close = () => { refocus.current = true; setOpen(false) }
  useEffect(() => {
    if (!open) {
      if (refocus.current) pill.current?.focus({ preventScroll: true })
      refocus.current = false
      return
    }
    box.current?.querySelector<HTMLElement>('select')?.focus({ preventScroll: true })
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [open])

  return (
    <div className="planner-place">
      <div className="planner" ref={box} data-shape={shape} onKeyDown={(e) => { if (e.key === 'Escape' && open) { e.preventDefault(); close() } }}>
        <div data-layer="pill" inert={shape !== 'pill'}>
          <button type="button" className="planner-pill" ref={pill} aria-expanded={open} aria-controls={id} onClick={() => setOpen(true)}><Icon name="spark" size={18} />Auto plan</button>
        </div>
        <section data-layer="open" id={id} aria-label="Auto plan" inert={shape !== 'open'}>
          {open && <Choices onClose={close} onCreate={() => { setOpen(false); onCreate() }} />}
        </section>
        <div data-layer="busy" inert={shape !== 'busy'}>
          {progress && (
            <div className="planner-busy" role="progressbar" aria-label="Creating your plan" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.ready}>
              <span>Creating your plan…</span>
              <span className="planner-bar"><i style={{ transform: `scaleX(${(progress.ready + 1) / (progress.total + 1)})` }} /></span>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function Choices({ onClose, onCreate }: { onClose: () => void; onCreate: () => void }) {
  const { state, dispatch } = useStore()
  const toast = useToast()
  const id = useId()
  const [record] = useState(state)
  const mine = useMemo(() => ownPart(record), [record])
  const marked = Object.keys(mine.coop).length
  // Filled in from what we already know: their date in Profile, and what they chose last time.
  const [want, setWant] = useState<Wanted>(() => ({
    summers: record.auto.summers, load: record.auto.load, coops: Math.max(record.auto.coops, marked), graduation: record.profile.graduation,
  }))
  const set = (w: Partial<Wanted>) => setWant((now) => ({ ...now, ...w }))
  // The checks lag a moment behind the controls, so the controls never stick.
  const asked = useDeferredValue(want)
  const choices = useMemo(() => (record.programs.length ? graduationChoices(inputFor(record, asked), GRADUATION_TERMS) : []), [record, asked.summers, asked.coops, asked.load])
  const soonest = choices.find((c) => c.fit === 'ok') ?? choices.find((c) => c.fit === 'heavy')
  const graduation = want.graduation || soonest?.term || ''
  const settled = asked === want
  const chosen = asked.graduation || soonest?.term || ''
  const built = useMemo(() => (chosen && record.programs.length ? createPlan(record, { ...asked, graduation: chosen }) : null), [record, asked, chosen])
  const listed: Choice[] = !graduation || choices.some((c) => c.term === graduation) ? choices
    : [...choices, { term: graduation, fit: 'ok' as const }].sort((a, b) => (a.term < b.term ? -1 : 1))

  const create = () => {
    const { plan, ...next } = createPlan(state, { ...want, graduation })
    const before = { attempts: state.attempts, coop: state.coop, auto: state.auto, graduation: state.profile.graduation }
    dispatch({ type: 'plan', ...next, graduation })
    const added = next.attempts.filter(isDraft).length
    // Once the terms are back, so it isn't talking over the progress bar.
    window.setTimeout(() => toast(plan.ok ? `Plan created with ${plural(added, 'course')}.` : 'Plan created, but not everything fit. The rest is under Unassigned.', () => dispatch({ type: 'plan', ...before })), 1000)
    onCreate()
  }

  if (!record.programs.length)
    return (
      <div className="planner-pane">
        <Head onClose={onClose} />
        <p>Choose your program in Profile first, so there’s something to plan.</p>
        <Link className="btn block" to="/app/profile">Open Profile</Link>
      </div>
    )
  return (
    <form className="planner-pane" onSubmit={(e) => { e.preventDefault(); create() }}>
      <Head onClose={onClose} />
      <div className="planner-row"><label htmlFor={`${id}-grad`}>Graduate</label>
        <select id={`${id}-grad`} value={graduation} onChange={(e) => set({ graduation: e.target.value })}>
          {!graduation && <option value="">Choose a term</option>}
          {listed.map(({ term, fit }) => <option key={term} value={term} disabled={fit === 'too_soon' && term !== graduation}>{termName(term)}{fit === 'too_soon' ? ' · too soon' : ''}</option>)}
        </select>
      </div>
      <fieldset className="planner-row"><legend>Course load</legend>
        <div className="segments">
          {LOADS.map((n) => <label key={n}><input type="radio" name={`${id}-load`} checked={want.load === n} onChange={() => set({ load: n })} /><span>{n}</span></label>)}
        </div>
        <small>Most credits in a term. {want.load === NORMAL_LOAD ? 'SFU recommends 15.' : want.load > NORMAL_LOAD ? 'This is SFU’s maximum.' : want.load < 12 ? 'The least that counts as full time.' : ''}</small>
      </fieldset>
      <div className="planner-row"><span id={`${id}-summer`}>Summer classes</span>
        <button type="button" role="switch" className="switch" aria-labelledby={`${id}-summer`} aria-checked={want.summers} onClick={() => set({ summers: !want.summers })}><i /></button>
      </div>
      <div className="planner-row" role="group" aria-label="Co-op terms"><span>Co-op terms</span>
        <span className="stepper">
          <button type="button" aria-label="Fewer co-op terms" disabled={want.coops <= marked} title={marked && want.coops <= marked ? 'You marked these co-op terms yourself. Undo one below first.' : undefined} onClick={() => set({ coops: want.coops - 1 })}><Icon name="minus" size={14} /></button>
          <output aria-live="polite">{want.coops}</output>
          <button type="button" aria-label="More co-op terms" disabled={want.coops >= MAX_COOPS} onClick={() => set({ coops: want.coops + 1 })}><Icon name="plus" size={14} /></button>
        </span>
      </div>
      <div className="planner-check" role="status" data-stale={!settled}>{built && <Check plan={built.plan} when={chosen} want={asked} choices={choices} pick={(g) => set({ graduation: g })} />}</div>
      <button type="submit" className="btn block" disabled={!graduation}>Create plan</button>
    </form>
  )
}

const Head = ({ onClose }: { onClose: () => void }) => (
  <div className="row between"><h2>Auto plan</h2><button type="button" className="x" aria-label="Close auto plan" onClick={onClose}><Icon name="close" size={16} /></button></div>
)

/** What these choices lead to, before anything changes. */
function Check({ plan, when, want, choices, pick }: { plan: ReturnType<typeof createPlan>['plan']; when: TermId; want: Wanted; choices: Choice[]; pick: (t: TermId) => void }) {
  const { state } = useStore()
  const loads = plan.study.map((t) => [...plan.attempts.filter((a) => isDraft(a) && a.term === t), ...(plan.slots[t] ?? [])].reduce((n, x) => n + x.credits, 0)).filter((n) => n > 0)
  const better = plan.ok ? choices.find((c) => c.fit === 'ok' && c.term > when) : (choices.find((c) => c.fit === 'ok') ?? choices.find((c) => c.fit === 'heavy'))
  const use = better && <button type="button" className="pill-btn" onClick={() => pick(better.term)}>Use {termName(better.term)}</button>
  return (
    <>
      {!plan.ok ? <Note bad action={use}><b>{termName(when)} is too soon.</b>{!better && ' No date fits. Try fewer co-op terms or add summers.'}</Note>
        : plan.heavy ? <Note action={use}><b>{termName(when)} needs up to {Math.max(...loads)} credits</b> in a term, not {want.load}.</Note>
        : <p className="planner-ok"><Icon name="check" size={15} />{loads.length ? `${termName(when)} works: ${plural(loads.length, 'study term')}, up to ${Math.max(...loads)} credits.` : 'Nothing left to place.'}</p>}
      {plan.gaps.length > 0 && <Note>Courses alone can’t finish: {plan.gaps.join(', ')}. See Requirement areas.</Note>}
      {!programTitle(state.programs) && <Note>This only covers SFU’s general degree rules, because we don’t have your major yet.</Note>}
    </>
  )
}

const Note = ({ bad, action, children }: { bad?: boolean; action?: React.ReactNode; children: React.ReactNode }) => (
  <div className={`auto-note ${bad ? 'bad' : ''}`}><Icon name="warn" size={15} /><p>{children}</p>{action}</div>
)
