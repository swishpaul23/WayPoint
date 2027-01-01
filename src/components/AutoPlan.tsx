import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { programTitle } from '../data/catalog'
import { LOADS, MAX_COOPS, NORMAL_LOAD, type Choice } from '../engine/autoplan'
import { termName } from '../engine/terms'
import type { TermId } from '../engine/types'
import { ownPart, type Checked, type Wanted } from '../state/createPlan'
import { askPlan, useChecked } from '../state/planner'
import { isAhead, useStore } from '../state/store'
import { Icon } from './Icon'
import type { Creating } from './useCreate'
import { useMagnet } from './useMagnet'

const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`

/** One element in three shapes: a pill, the panel it opens into, and the progress bar it shrinks to. */
export function AutoPlan({ phase, onCreate }: { phase: Creating; onCreate: (plan: Promise<Checked>) => void }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const pill = useRef<HTMLButtonElement>(null)
  const id = useId()
  const shape = phase !== 'idle' ? 'busy' : open ? 'open' : 'pill'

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
          {open && <Choices onClose={close} onCreate={(plan) => { setOpen(false); onCreate(plan) }} />}
        </section>
        <div data-layer="busy" inert={shape !== 'busy'}>
          <div className="planner-busy" role="progressbar" aria-label="Creating your plan">
            <span>Creating your plan…</span>
            <span className="planner-bar">{shape === 'busy' && <Bar done={phase === 'finishing'} />}</span>
          </div>
        </div>
      </div>
    </div>
  )
}

/** Runs off the main thread, so it keeps gliding while the page is busy drawing the plan. */
function Bar({ done }: { done: boolean }) {
  const bar = useRef<HTMLElement>(null)
  useEffect(() => {
    const going = bar.current!.animate([{ transform: 'scaleX(0.04)' }, { transform: 'scaleX(0.7)', offset: 0.45 }, { transform: 'scaleX(0.92)' }], { duration: 2400, easing: 'cubic-bezier(0.25, 0.6, 0.4, 1)', fill: 'forwards' })
    return () => going.cancel()
  }, [])
  useEffect(() => {
    if (!done) return
    const el = bar.current!
    el.animate([{ transform: getComputedStyle(el).transform }, { transform: 'scaleX(1)' }], { duration: 420, easing: 'ease-out', fill: 'forwards' })
  }, [done])
  return <i ref={bar} />
}

function Choices({ onClose, onCreate }: { onClose: () => void; onCreate: (plan: Promise<Checked>) => void }) {
  const { state } = useStore()
  const id = useId()
  const button = useRef<HTMLButtonElement>(null)
  useMagnet(button)
  const [record] = useState(state)
  const marked = Object.keys(ownPart(record).coop).length
  // Filled in from what we already know: their date in Profile, and what they chose last time.
  const [want, setWant] = useState<Wanted>(() => ({
    summers: record.auto.summers, load: record.auto.load, coops: Math.max(record.auto.coops, marked), graduation: record.profile.graduation,
  }))
  const set = (w: Partial<Wanted>) => setWant((now) => ({ ...now, ...w }))
  const { value: checked, fresh, failed } = useChecked(record, want)
  const graduation = (fresh && checked?.graduation) || want.graduation || checked?.graduation || ''
  const choices = checked?.choices ?? []
  const listed: Choice[] = !graduation || choices.some((c) => c.term === graduation) ? choices
    : [...choices, { term: graduation, fit: 'ok' as const }].sort((a, b) => (a.term < b.term ? -1 : 1))

  if (!record.programs.length)
    return (
      <div className="planner-pane">
        <Head onClose={onClose} />
        <p>Choose your program in Profile first, so there’s something to plan.</p>
        <Link className="btn block" to="/app/profile">Open Profile</Link>
      </div>
    )
  return (
    <form className="planner-pane" onSubmit={(e) => { e.preventDefault(); onCreate(fresh && checked ? Promise.resolve(checked) : askPlan(record, want)) }}>
      <Head onClose={onClose} />
      <div className="planner-row"><label htmlFor={`${id}-grad`}>Graduate</label>
        <select id={`${id}-grad`} value={graduation} onChange={(e) => set({ graduation: e.target.value })}>
          {!graduation && <option value="">Finding a date…</option>}
          {listed.map(({ term, fit }) => <option key={term} value={term} disabled={fit === 'too_soon' && term !== graduation}>{termName(term)}{fit === 'too_soon' && term !== graduation ? ' · too soon' : ''}</option>)}
        </select>
      </div>
      <fieldset className="planner-row"><legend>Course load</legend>
        <div className="segments">
          {LOADS.map((n) => <label key={n}><input type="radio" name={`${id}-load`} checked={want.load === n} onChange={() => set({ load: n })} /><span>{n}</span></label>)}
        </div>
        <small>Most credits in any term. {want.load === NORMAL_LOAD ? 'SFU recommends 15.' : want.load > NORMAL_LOAD ? 'This is SFU’s maximum.' : want.load < 12 ? 'The least that counts as full time.' : ''}</small>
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
      <div className="planner-check" role="status" data-stale={!fresh && !!checked}>
        {checked ? <Check checked={checked} asked={want.graduation} load={want.load} fresh={fresh} keep={(load) => set({ load })} /> : <p className="muted">{failed ? 'That didn’t work. Try again in a moment.' : 'Checking…'}</p>}
      </div>
      <button type="submit" className="btn block magnet" ref={button}><span>Create plan</span></button>
    </form>
  )
}

const Head = ({ onClose }: { onClose: () => void }) => (
  <div className="row between"><h2>Auto plan</h2><button type="button" className="x" aria-label="Close auto plan" onClick={onClose}><Icon name="close" size={16} /></button></div>
)

/** What these choices lead to, before anything changes. */
function Check({ checked: { next, graduation, moved, keepWith }, asked, load, fresh, keep }: { checked: Checked; asked: TermId | ''; load: number; fresh: boolean; keep: (load: number) => void }) {
  const { state } = useStore()
  const { plan, shifted } = next
  const loads = plan.study.map((t) => [...plan.attempts.filter((a) => isAhead(a) && a.term === t), ...(plan.slots[t] ?? [])].reduce((n, x) => n + x.credits, 0)).filter((n) => n > 0)
  const when = termName(graduation)
  return (
    <>
      {!plan.ok ? <Note bad><b>No date fits.</b> Try a higher course load, fewer co-op terms or summers on. Anything that doesn’t fit goes to Unassigned.</Note>
        : moved && asked && fresh ? <Note action={keepWith && <button type="button" className="pill-btn" onClick={() => keep(keepWith)}>Use {keepWith} instead</button>}><b>Moved to {when}.</b> {termName(asked)} {keepWith ? `needs up to ${keepWith} credits a term.` : `doesn’t fit at ${load} credits a term.`}</Note>
        : <p className="planner-ok"><Icon name="check" size={15} />{loads.length ? `${when} works: ${plural(loads.length, 'study term')}, up to ${Math.max(...loads)} credits.` : 'Nothing left to place.'}</p>}
      {shifted.length > 0 && <p className="muted">{plural(shifted.length, 'course')} you placed will change terms to fit.</p>}
      {plan.gaps.length > 0 && <Note>Courses alone can’t finish: {plan.gaps.join(', ')}. See Requirement areas.</Note>}
      {!programTitle(state.programs) && <Note>This only covers SFU’s general degree rules, because we don’t have your major yet.</Note>}
    </>
  )
}

const Note = ({ bad, action, children }: { bad?: boolean; action?: React.ReactNode; children: React.ReactNode }) => (
  <div className={`auto-note ${bad ? 'bad' : ''}`}><Icon name="warn" size={15} /><p>{children}</p>{action}</div>
)
