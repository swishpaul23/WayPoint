import { useStore, type SideColor } from '../state/store'

const MODES = [['light', 'Light'], ['dark', 'Dark'], ['system', 'Sync with system']] as const
const COLORS: [SideColor, string][] = [['red', 'Red'], ['charcoal', 'Charcoal'], ['navy', 'Navy'], ['forest', 'Forest'], ['plum', 'Plum']]

export function Appearance() {
  const { state, dispatch } = useStore()
  const a = state.appearance
  return (
    <div className="narrow wide-ish">
      <h1>Appearance</h1>
      <p className="sub">Choose how the site looks to you.</p>
      <h2 className="mode-label" id="mode">Theme mode</h2>
      <div className="segmented" role="group" aria-labelledby="mode">
        {MODES.map(([id, label]) => <button type="button" key={id} aria-pressed={a.mode === id} onClick={() => dispatch({ type: 'appearance', appearance: { mode: id } })}>{label}</button>)}
      </div>
      <div className="themes">
        {(['light', 'dark'] as const).map((theme) => (
          <section className="card" key={theme}>
            <div className="row between"><h2>{theme === 'light' ? 'Light' : 'Dark'} theme</h2>{(a.mode === theme || a.mode === 'system') && <span className="active-tag">Active</span>}</div>
            <div className="theme-preview" data-theme={theme} data-side={a[theme]} aria-hidden="true"><div><i /><i /><i /></div><div><i /><b /><i /><i /></div></div>
            <div className="swatches" role="group" aria-label={`Sidebar colour for the ${theme} theme`}>
              {COLORS.map(([id, label]) => <button type="button" key={id} data-side={id} aria-label={label} title={label} aria-pressed={a[theme] === id} onClick={() => dispatch({ type: 'appearance', appearance: { [theme]: id } })} />)}
            </div>
          </section>
        ))}
      </div>
      <section className="card">
        <h2>Contrast</h2>
        <div className="row between setting"><div id="contrast">Increase contrast<small>Stronger text and borders</small></div>
          <button type="button" role="switch" className="switch" aria-labelledby="contrast" aria-checked={a.contrast} onClick={() => dispatch({ type: 'appearance', appearance: { contrast: !a.contrast } })}><i /></button>
        </div>
      </section>
    </div>
  )
}
