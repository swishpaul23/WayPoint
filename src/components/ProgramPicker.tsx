import { asksBeedie, type Choice } from '../account/programs'
import { programList } from '../data/catalog'
import { termName } from '../engine/terms'
import type { TermId } from '../engine/types'

const OTHER = 'other'

/** Major, concentration and minor. University rules come with any major, listed or not. */
export function ProgramPicker({ value, onChange, admitted, terms }: { value: Choice; onChange: (c: Choice) => void; admitted: TermId; terms: TermId[] }) {
  const { programs, admittedTo } = value
  const [majors, minors] = [programList('major'), programList('minor')]
  const major = majors.find((p) => programs.includes(p.code))
  const inside = programList('concentration').filter((p) => p.parent === major?.code)
  const concentration = inside.find((p) => programs.includes(p.code))
  const minor = minors.find((p) => programs.includes(p.code))
  const other = !major && programs.includes('sfu-major')

  const set = (next: { major?: string; concentration?: string; minor?: string }) => {
    const m = next.major ?? major?.code ?? (other ? OTHER : '')
    const c = 'major' in next ? '' : (next.concentration ?? concentration?.code ?? '')
    const chosen = [m && 'sfu-major', m !== OTHER && m, c, next.minor ?? minor?.code].filter((x): x is string => !!x)
    onChange({ programs: chosen, admittedTo: asksBeedie(chosen) ? admittedTo : {} })
  }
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
      {(inside.length > 0 || asksBeedie(programs)) && (
        <div className="fields">
          {inside.length > 0 && <label className="field-label">Concentration
            <select value={concentration?.code ?? ''} onChange={(e) => set({ concentration: e.target.value })}>
              <option value="">Not decided yet</option>
              {inside.map((p) => <option key={p.code} value={p.code}>{p.name.replace(/ concentration$/, '')}</option>)}
            </select>
          </label>}
          {asksBeedie(programs) && <label className="field-label">Admitted to Beedie
            <select value={admittedTo.beedie ?? ''} onChange={(e) => onChange({ programs, admittedTo: e.target.value ? { beedie: e.target.value } : {} })}>
              <option value="">Not sure</option>
              {terms.filter((t) => t >= admitted).map((t) => <option key={t} value={t}>{termName(t)}</option>)}
            </select>
          </label>}
        </div>
      )}
      {asksBeedie(programs) && <p className="help-text">Some Beedie rules depend on when you got in. If you started in another faculty, pick the term you switched.</p>}
      {other && <p className="help-text">We’ll check SFU’s general degree rules, but not your major. Your major’s requirements are <b>not checked yet</b>.</p>}
    </>
  )
}
