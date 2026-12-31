import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAccount } from '../account/Account'
import { Dialog } from '../components/Dialog'
import { useToast } from '../components/Toast'
import { useStore } from '../state/store'

export function AccountSettings() {
  const { state, dispatch } = useStore()
  const { status, signOut, remove, save } = useAccount()
  const demo = status === 'demo'
  const navigate = useNavigate()
  const toast = useToast()
  const [name, setName] = useState(state.profile.name)
  const [preferred, setPreferred] = useState(state.profile.preferred)
  const [asking, setAsking] = useState(false)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const destroy = async () => {
    setBusy(true)
    setError('')
    try {
      if (demo) dispatch({ type: 'reset' })
      else await remove()
      navigate('/')
    } catch {
      setError('Your account wasn’t deleted. Check your connection and try again.')
      setBusy(false)
    }
  }

  return (
    <div className="narrow">
      <h1>Account settings</h1>
      <p className="sub">Edit, change or delete your account.</p>
      <form className="card" onSubmit={(e) => { e.preventDefault(); if (!name.trim()) return; dispatch({ type: 'profile', profile: { name: name.trim(), preferred: preferred.trim() } }); void save().then((ok) => { if (ok) toast('Changes saved') }) }}>
        <h2>Edit account</h2>
        <div className="fields">
          <label className="field-label">Full name<input required maxLength={100} value={name} autoComplete="name" onChange={(e) => setName(e.target.value)} /></label>
          <label className="field-label">Preferred name<input maxLength={100} value={preferred} autoComplete="nickname" onChange={(e) => setPreferred(e.target.value)} /></label>
        </div>
        <button type="submit" className="btn">Save changes</button>
      </form>
      <section className="card">
        <h2>Change account</h2>
        <div className="row between gap-12"><span className="muted">{demo ? 'Google sign-in isn’t connected yet' : 'Sign out and choose a different Google account'}</span><button type="button" className="btn soft" onClick={() => (demo ? navigate('/start') : void signOut())}>Switch account</button></div>
      </section>
      <section className="card">
        <h2>Delete account</h2>
        <div className="row between gap-16"><span className="muted">Permanently removes your account, transcript and degree plan.</span><button type="button" className="btn danger-outline" onClick={() => setAsking(true)}>Delete account</button></div>
      </section>
      {asking && (
        <Dialog label="Delete account" className="small-dialog" onClose={() => setAsking(false)}>
          <h2>Delete {state.profile.name ? `${state.profile.name}’s` : 'this'} account?</h2>
          <p className="muted">This removes your transcript and degree plan. It cannot be undone.</p>
          <form onSubmit={(e) => { e.preventDefault(); if (typed === 'DELETE' && !busy) void destroy() }}>
            <label className="field-label">Type DELETE to confirm<input value={typed} autoComplete="off" onChange={(e) => setTyped(e.target.value)} /></label>
            {error && <p className="error" role="alert">{error}</p>}
            <div className="row end-row gap-8"><button type="button" className="btn soft" onClick={() => setAsking(false)}>Keep account</button><button type="submit" className="btn danger-fill" disabled={typed !== 'DELETE' || busy}>{busy ? 'Deleting…' : 'Delete account'}</button></div>
          </form>
        </Dialog>
      )}
    </div>
  )
}
