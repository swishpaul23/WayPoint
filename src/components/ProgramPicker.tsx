import { asksBeedie, computingMajor, minorFits, type Choice } from '../account/programs'
import { programList } from '../data/catalog'
import { termName } from '../engine/terms'
import type { TermId } from '../engine/types'

const OTHER = 'other'

/** Major, concentration and minor. University rules come with any major, listed or not. */
export function ProgramPicker({ value, onChange, admitted, terms }: { value: Choice; onChange: (c: Choice) => void; admitted: TermId; terms: TermId[] }) {
  const { programs, admittedTo } = value
  const [majors, minors] = [programList('major'), programList('minor').filter((p) => minorFits(p.code, programs))]
  const major = majors.find((p) => programs.includes(p.code))
  const inside = programList('concentration').filter((p) => p.parent === major?.code)
  const concentration = inside.find((p) => programs.includes(p.code))
  const minor = minors.find((p) => programs.includes(p.code))
  const other = !major && programs.includes('sfu-major')

  const set = (next: { major?: string; concentration?: string; minor?: string }) => {
    const m = next.major ?? major?.code ?? (other ? OTHER : '')
    const c = 'major' in next ? '' : (next.concentration ?? concentration?.code ?? '')
    const chosen = [m && 'sfu-major', m !== OTHER && m, c, next.minor ?? minor?.code].filter((x): x is string => !!x).filter((x, _, all) => minorFits(x, all))
    // Switching between the BSc and BA keeps the date.
    const [was, now] = [computingMajor(programs), computingMajor(chosen)]
    const date = was && admittedTo[was]
    onChange({ programs: chosen, admittedTo: asksBeedie(chosen) ? (admittedTo.beedie ? { beedie: admittedTo.beedie } : {}) : now && date ? { [now]: date } : {} })
  }
  const computing = computingMajor(programs)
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
      {(inside.length > 0 || asksBeedie(programs) || computing) && (
        <div className="fields">
          {inside.length > 0 && <label className="field-label">Concentration
            <select value={concentration?.code ?? ''} onChange={(e) => set({ concentration: e.target.value })}>
              <option value="">{computing ? 'None' : 'Not decided yet'}</option>
              {inside.map((p) => <option key={p.code} value={p.code}>{p.name.replace(/ concentration$/, '')}</option>)}
            </select>
          </label>}
          {asksBeedie(programs) && <label className="field-label">Admitted to Beedie
            <select value={admittedTo.beedie ?? ''} onChange={(e) => onChange({ programs, admittedTo: e.target.value ? { beedie: e.target.value } : {} })}>
              <option value="">Not sure</option>
              {terms.filter((t) => t >= admitted).map((t) => <option key={t} value={t}>{termName(t)}</option>)}
            </select>
          </label>}
          {computing && <label className="field-label">Declared this major
            <select value={admittedTo[computing] ?? ''} onChange={(e) => onChange({ programs, admittedTo: e.target.value ? { [computing]: e.target.value } : {} })}>
              <option value="">Not sure</option>
              {terms.filter((t) => t >= admitted).map((t) => <option key={t} value={t}>{termName(t)}</option>)}
            </select>
          </label>}
        </div>
      )}
      {computing && <p className="help-text">SFU changed this major in Fall 2026, and holds you to the rules from when you declared it. If you’re not sure, we use when you were admitted. A concentration is optional.</p>}
      {asksBeedie(programs) && <p className="help-text">Some Beedie rules depend on when you got in. If you started in another faculty, pick the term you switched.</p>}
      {other && <p className="help-text">We’ll check SFU’s general degree rules, but not your major. Your major’s requirements are <b>not checked yet</b>.</p>}
    </>
  )
}
