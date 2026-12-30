import { useSyncExternalStore } from 'react'
import { Glide } from '../components/Glide'
import { useStore, type SideColor } from '../state/store'

const MODES = [['light', 'Light'], ['dark', 'Dark'], ['system', 'System']] as const
const COLORS: [SideColor, string][] = [['red', 'Red'], ['charcoal', 'Charcoal'], ['navy', 'Navy'], ['forest', 'Forest'], ['plum', 'Plum']]

const system = window.matchMedia('(prefers-color-scheme: dark)')
const watchSystem = (changed: () => void) => { system.addEventListener('change', changed); return () => system.removeEventListener('change', changed) }

export function Appearance() {
  const { state, dispatch } = useStore()
  const a = state.appearance
  const systemDark = useSyncExternalStore(watchSystem, () => system.matches)
  const showing = a.mode === 'system' ? (systemDark ? 'dark' : 'light') : a.mode
  return (
    <div className="narrow wide-ish">
      <h1>Appearance</h1>
      <p className="sub">Choose how the site looks to you.</p>
      <h2 className="mode-label" id="mode">Theme mode</h2>
      <Glide className="quiet" labelledBy="mode" options={MODES} value={a.mode} onChange={(id) => dispatch({ type: 'appearance', appearance: { mode: id } })} />
      <div className="themes">
        {(['light', 'dark'] as const).map((theme) => (
          <section className="card" key={theme}>
            <div className="row between"><h2>{theme === 'light' ? 'Light' : 'Dark'} theme</h2>{showing === theme && <span className="active-tag">In use</span>}</div>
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
