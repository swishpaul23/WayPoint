import { Link } from 'react-router-dom'
import { useAccount } from '../account/Account'
import { Icon } from '../components/Icon'
import { ProgramPicker } from '../components/ProgramPicker'
import { SaveButton } from '../components/SaveButton'
import { NOT_LISTED, programTitle } from '../data/catalog'
import { ADVISOR, CURRENT_TERM, DEGREE_CREDITS } from '../data/sample'
import { nextTerm, termName, termRange } from '../engine/terms'
import { useStore } from '../state/store'

export const GRADUATION_TERMS = termRange(nextTerm(CURRENT_TERM), '2032-7')

export function Profile() {
  const { state, dispatch, derived } = useStore()
  const { status } = useAccount()
  const p = state.profile
  const title = programTitle(state.programs) || (state.programs.length ? NOT_LISTED : 'No program chosen')
  return (
    <div className="narrow profile">
      <h1>Profile</h1>
      <p className="sub">Your academic details.</p>
      <div className="row gap-16 who">
        <span className="face"><Icon name="user" size={32} /></span>
        <div className="grow"><h2>{p.name || 'No name yet'}</h2><div className="muted">{title}{p.graduation && ` · Graduating ${termName(p.graduation)}`}</div></div>
        <SaveButton />
      </div>
      <div className="profile-cols">
        <section className="card">
          <h2>Program</h2>
          <ProgramPicker value={state} admitted={p.admitted} terms={termRange(p.admitted, CURRENT_TERM).reverse()} onChange={(c) => dispatch({ type: 'programs', ...c })} />
        </section>
        <section className="card">
          <h2>Academic details</h2>
          <dl>
            <div><dt>Credits completed</dt><dd>{derived.credits} of {DEGREE_CREDITS}</dd></div>
            {p.transferCredits > 0 && <div><dt>Transfer and test credits</dt><dd>{p.transferCredits}, included above</dd></div>}
            <div><dt>Admitted</dt><dd>{termName(p.admitted)}</dd></div>
            <div><dt><label htmlFor="grad">Target graduation</label></dt><dd>
              <select id="grad" value={p.graduation} onChange={(e) => dispatch({ type: 'profile', profile: { graduation: e.target.value } })}>
                <option value="">Not set</option>{GRADUATION_TERMS.map((t) => <option key={t} value={t}>{termName(t)}</option>)}
              </select></dd></div>
            <div><dt>Academic advisor</dt><dd>{ADVISOR.name}</dd></div>
          </dl>
        </section>
      </div>
      {status !== 'demo' && <section className="card"><h2>Transcript</h2><div className="row between gap-16 wrap"><span className="muted">New grades? Upload a newer transcript to update your courses.</span><Link className="btn soft" to="/start?update">Update from transcript</Link></div></section>}
      <div className="row between gap-12 wrap"><span className="muted">Something wrong? Your advisor can correct it.</span><Link className="btn soft" to="/app/messages" state={{ draft: `Hi ${ADVISOR.short}, something on my profile looks wrong: ` }}>Message advisor</Link></div>
    </div>
  )
}
