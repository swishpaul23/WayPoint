import { asksBeedie, minorFits, sameSubject, type Choice } from '../account/programs'
import { programList } from '../data/catalog'
import { termName } from '../engine/terms'
import type { TermId } from '../engine/types'

const OTHER = 'other'

/** Major, concentration and minor. University rules come with any major, listed or not. */
export function ProgramPicker({ value, onChange, admitted, terms }: { value: Choice; onChange: (c: Choice) => void; admitted: TermId; terms: TermId[] }) {
  const { programs, admittedTo } = value
  const [majors, minors] = [programList('major'), programList('minor').filter((p) => minorFits(p.code, programs)).sort((a, b) => a.name.localeCompare(b.name))]
  const major = majors.find((p) => programs.includes(p.code))
  const inside = programList('concentration').filter((p) => p.parent === major?.code)
  const concentration = inside.find((p) => programs.includes(p.code))
  const minor = minors.find((p) => programs.includes(p.code))
  const other = !major && programs.includes('sfu-major')

  const set = (next: { major?: string; concentration?: string; minor?: string }) => {
    const m = next.major ?? major?.code ?? (other ? OTHER : '')
    const c = 'major' in next ? '' : (next.concentration ?? concentration?.code ?? '')
    const chosen = [m && 'sfu-major', m !== OTHER && m, c, next.minor ?? minor?.code].filter((x): x is string => !!x).filter((x, _, all) => minorFits(x, all))
    // Dates stay with what they belong to. Switching between the BSc and BA keeps the date.
    const [was, now] = [programs, chosen].map((all) => majors.find((p) => all.includes(p.code))?.code)
    const kept = Object.entries(admittedTo).filter(([k]) => (k === 'beedie' ? asksBeedie(chosen) : chosen.includes(k)))
    const date = was && admittedTo[was]
    onChange({ programs: chosen, admittedTo: { ...Object.fromEntries(kept), ...(now && date && sameSubject(was, now) && { [now]: date }) } })
  }
  const setDate = (key: string, term: string) => {
    const { [key]: _, ...rest } = admittedTo
    onChange({ programs, admittedTo: term ? { ...rest, [key]: term } : rest })
  }
  /** `from` is the first term it could be. */
  const when = (label: string, key: string, from = admitted) => (
    <label className="field-label">{label}
      <select value={admittedTo[key] ?? ''} onChange={(e) => setDate(key, e.target.value)}>
        <option value="">Not sure</option>
        {terms.filter((t) => t >= from || t === admittedTo[key]).map((t) => <option key={t} value={t}>{termName(t)}</option>)}
      </select>
    </label>
  )
  // Beedie has its own date.
  const dated = !asksBeedie(programs) && !!major?.dated
  return (
    <>
      <div className="fields">
        <label className="field-label">Major
          <select required value={major?.code ?? (other ? OTHER : '')} onChange={(e) => set({ major: e.target.value })}>
            {!major && !other && <option value="">Choose your major</option>}
            {majors.map((p) => <option key={p.code} value={p.code}>{p.name.replace(/ major$/, '')}</option>)}
            <option value={OTHER}>Mine isn’t listed</option>
          </select>
        </label>
        <label className="field-label">Minor
          <select value={minor?.code ?? ''} onChange={(e) => set({ minor: e.target.value })}>
            <option value="">None, or not listed</option>
            {minors.map((p) => <option key={p.code} value={p.code}>{p.name.replace(/ minor$/, '')}</option>)}
          </select>
        </label>
      </div>
      {(inside.length > 0 || asksBeedie(programs) || dated) && (
        <div className="fields">
          {inside.length > 0 && <label className="field-label">{inside.some((p) => p.name.endsWith(' stream')) ? 'Stream or concentration' : 'Concentration'}
            <select value={concentration?.code ?? ''} onChange={(e) => set({ concentration: e.target.value })}>
              <option value="">{major?.needsInside ? 'Not decided yet' : 'None'}</option>
              {inside.map((p) => <option key={p.code} value={p.code}>{p.name.replace(/ (concentration|stream)$/, '')}</option>)}
            </select>
          </label>}
          {asksBeedie(programs) && when('Admitted to Beedie', 'beedie')}
          {dated && when('Declared this major', major!.code)}
          {concentration?.dated && when(concentration.name.endsWith(' stream') ? 'Declared this stream' : 'Declared this concentration', concentration.code, asksBeedie(programs) ? admittedTo.beedie : admittedTo[major!.code])}
        </div>
      )}
      {minor?.dated && <div className="fields">{when('Declared this minor', minor.code)}</div>}
      {minor?.dated && !dated && !asksBeedie(programs) && <p className="help-text">SFU changes its programs, and holds you to the rules from when you declared yours. If you’re not sure, the app says to ask an advisor where the rules differ.</p>}
      {dated && <p className="help-text">SFU changes its programs, and holds you to the rules from when you declared yours. If you’re not sure, the app says to ask an advisor where the rules differ.{inside.length > 0 && (major!.needsInside ? ' You need to choose one of these to finish this major.' : ' A concentration is optional.')}</p>}
      {asksBeedie(programs) && <p className="help-text">Some Beedie rules depend on when you got in. If you started in another faculty, pick the term you switched. SFU also changes concentrations and minors, and holds you to the rules from when you declared yours. If you’re not sure, the app says to ask an advisor where the rules differ.</p>}
      {other && <p className="help-text">We’ll check SFU’s general degree rules, but not your major. Your major’s requirements are <b>not checked yet</b>.</p>}
    </>
  )
}
