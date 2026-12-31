import { useId, useMemo, useState } from 'react'
import { programTitle } from '../data/catalog'
import { DEGREE_CREDITS } from '../data/sample'
import { FULL_TIME, graduationChoices, MAX_COOPS, MAX_LOAD, NORMAL_LOAD, type Choice, type Plan } from '../engine/autoplan'
import { earnedCredits } from '../engine/grades'
import { termName } from '../engine/terms'
import type { TermId } from '../engine/types'
import { GRADUATION_TERMS } from '../pages/Profile'
import { isDraft, planInput, useStore } from '../state/store'
import { Icon } from './Icon'

const FIT = { ok: '', heavy: '', too_soon: ' · too soon' }
const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`

/** `ready` terms of `total` have been handed over from their skeletons. */
export type Progress = { ready: number; total: number }

/** The choices behind auto plan. Changing any of them makes a new plan straight away. */
export function AutoPlan({ progress }: { progress: Progress | null }) {
  const { state, dispatch, derived } = useStore()
  const { auto, attempts, coop, overrides, programs, admittedTo, profile } = state
  const { graduation, transferCredits, admitted } = profile
  const id = useId()
  const choices = useMemo(
    () => (auto.on ? graduationChoices(planInput({ attempts, coop, overrides, auto, programs, admittedTo, profile: { graduation: '', transferCredits, admitted } }), GRADUATION_TERMS) : []),
    [auto, attempts, coop, overrides, programs, admittedTo, transferCredits, admitted],
  )
  // A summer date stays listed while it's chosen, even with summer classes off.
  const listed = !graduation || choices.some((c) => c.term === graduation) ? choices
    : [...choices, { term: graduation, fit: 'ok' as const }].sort((a, b) => (a.term < b.term ? -1 : 1))
  const marked = Object.keys(coop).filter((t) => derived.upcoming.includes(t)).length
  const coops = Math.max(auto.coops, marked)
  const graduate = (term: TermId) => dispatch({ type: 'profile', profile: { graduation: term } })
  const setCoops = (n: number) => dispatch({ type: 'auto', auto: { coops: n } })

  return (
    <section className="card auto" aria-labelledby={`${id}-title`}>
      <div className="auto-bar">
        <div><h2 id={`${id}-title`}>Auto plan</h2>
          {!auto.on && <p className="small">Fills every term up to graduation.</p>}
        </div>
        {auto.on && (
          <div className="auto-choices">
            <div><label htmlFor={`${id}-grad`}>Graduate</label>
              <select id={`${id}-grad`} value={graduation} onChange={(e) => graduate(e.target.value)}>
                {!graduation && <option value="">Choose a term</option>}
                {listed.map(({ term, fit }) => <option key={term} value={term} disabled={fit === 'too_soon' && term !== graduation}>{termName(term)}{FIT[fit]}</option>)}
              </select>
            </div>
            <div><span id={`${id}-summer`}>Summer</span>
              <button type="button" role="switch" className="switch" aria-label="Summer classes" aria-checked={auto.summers} onClick={() => dispatch({ type: 'auto', auto: { summers: !auto.summers } })}><i /></button>
            </div>
            <div role="group" aria-label="Co-op terms"><span>Co-op</span>
              <span className="stepper">
                <button type="button" aria-label="Fewer co-op terms" disabled={coops <= marked} title={marked && coops <= marked ? 'You marked these co-op terms yourself. Undo one below first.' : undefined} onClick={() => setCoops(coops - 1)}><Icon name="minus" size={14} /></button>
                <output aria-live="polite">{coops}</output>
                <button type="button" aria-label="More co-op terms" disabled={coops >= MAX_COOPS} onClick={() => setCoops(coops + 1)}><Icon name="plus" size={14} /></button>
              </span>
            </div>
          </div>
        )}
        <button type="button" role="switch" className="switch auto-on" aria-labelledby={`${id}-title`} aria-checked={auto.on} onClick={() => dispatch({ type: 'auto', auto: { on: !auto.on } })}><i /></button>
      </div>
      {auto.on && (
        <div className="auto-status">
          {progress && <Building {...progress} />}
          <div role="status" data-hidden={!!progress}>{!programs.length ? <p className="auto-verdict">Choose your program in Profile first, so there’s something to plan.</p> : derived.plan ? <Verdict plan={derived.plan} graduation={graduation} choices={choices} coops={coops} graduate={graduate} /> : <p className="auto-verdict">Choose when you want to graduate to see your plan.</p>}</div>
        </div>
      )}
    </section>
  )
}

const loadsOf = (plan: Plan) => plan.study
  .map((t) => [...plan.attempts.filter((a) => isDraft(a) && a.term === t), ...(plan.slots[t] ?? [])].reduce((n, x) => n + x.credits, 0))
  .filter((n) => n > 0)

const Building = ({ ready, total }: Progress) => (
  <div className="building" role="progressbar" aria-label="Planning your terms" aria-valuemin={0} aria-valuemax={total} aria-valuenow={ready}>
    <span className="small">Planning your terms…</span>
    <span className="building-bar"><i style={{ transform: `scaleX(${(ready + 1) / (total + 1)})` }} /></span>
  </div>
)

function Verdict({ plan, graduation, choices, coops, graduate }: { plan: Plan; graduation: TermId; choices: Choice[]; coops: number; graduate: (t: TermId) => void }) {
  const { state } = useStore()
  const loads = loadsOf(plan)
  const [low, high] = [Math.min(...loads), Math.max(...loads)]
  const lighter = choices.find((c) => c.fit === 'ok' && c.term > graduation)
  const soonest = choices.find((c) => c.fit !== 'too_soon')
  const when = termName(graduation)
  const passed = new Map(plan.attempts.filter((a) => a.state === 'completed').map((a) => [a.code, a]))
  const total = earnedCredits(plan.attempts) + (state.profile.transferCredits ?? 0)
    + plan.attempts.filter((a) => a.state !== 'completed' && !(passed.has(a.code) && earnedCredits([passed.get(a.code)!]) > 0)).reduce((n, a) => n + a.credits, 0)
    + Object.values(plan.slots).flat().reduce((n, s) => n + s.credits, 0)
  const mine = programTitle(state.programs)

  if (!plan.ok)
    return (
      <div className="auto-verdict bad">
        <Icon name="warn" size={15} />
        <p><b>{when} is too soon{coops > 0 && ` with ${plural(coops, 'co-op term')}`}.</b> {soonest ? `The earliest that fits is ${termName(soonest.term)}.` : 'No date we can plan for fits. Try fewer co-op terms or add summer classes.'}</p>
        {soonest && <button type="button" className="pill-btn" onClick={() => graduate(soonest.term)}>Use {termName(soonest.term)}</button>}
      </div>
    )
  const notes = [
    loads.length > 0 && `${plural(loads.length, 'study term')} of ${low === high ? low : `${low} to ${high}`} credits${coops > 0 ? `, plus ${plural(coops, 'co-op term')}` : ''}.`,
    plan.heavy && `SFU recommends ${NORMAL_LOAD} and allows ${MAX_LOAD}.`,
    total > DEGREE_CREDITS + 3 && `You’d finish with about ${Math.round(total)} credits, because your major and minor together need more than ${DEGREE_CREDITS}.`,
    loads.length > 0 && low < FULL_TIME && `Some terms are under ${FULL_TIME} credits, which SFU counts as part time.`,
    coops > 0 && coops < 3 && 'SFU’s co-op designation needs 3 work terms.',
    state.profile.transferCredits > 0 && `We don’t know which courses ${state.profile.transferCredits} of your transfer credits stand for, so some may be planned again.`,
    'It can’t see which terms a course runs, if it has seats, or your future grades.',
  ].filter(Boolean)
  return (
    <>
      <div className={`auto-verdict ${plan.heavy || plan.gaps.length ? 'heavy' : 'good'}`}>
        <Icon name={plan.heavy || plan.gaps.length ? 'warn' : 'check'} size={15} />
        <p><b>{when} {plan.gaps.length ? 'fits, with something left to do' : plan.heavy ? 'is heavy' : 'works'}</b> · {loads.length ? `up to ${high} credits a term` : 'nothing left to place'}
          <Info lines={notes} /></p>
        {plan.heavy && lighter && <button type="button" className="pill-btn" onClick={() => graduate(lighter.term)}>Lighter: {termName(lighter.term)}</button>}
      </div>
      {plan.gaps.length > 0 && <p className="small"><b>Not in this plan:</b> {plan.gaps.join(', ')}. Courses alone can’t finish {plan.gaps.length === 1 ? 'it' : 'these'}. See Requirement areas for why.</p>}
      {!mine && <p className="small">This only plans SFU’s general degree rules, because we don’t have your major yet.</p>}
    </>
  )
}

/** The fine print, one tap or hover away. */
function Info({ lines }: { lines: (string | false)[] }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  return (
    <span className="info" data-open={open} onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false) }} onBlur={() => setOpen(false)}>
      <button type="button" aria-label="About this plan" aria-expanded={open} aria-describedby={id} onClick={(e) => { e.currentTarget.focus(); setOpen(!open) }}>i</button>
      <span className="tip" role="tooltip" id={id}>{lines.filter(Boolean).map((line) => <span key={String(line)}>{line}</span>)}</span>
    </span>
  )
}
