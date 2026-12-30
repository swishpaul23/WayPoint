import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Dialog } from '../components/Dialog'
import { useToast } from '../components/Toast'
import { useStore } from '../state/store'

export function AccountSettings() {
  const { state, dispatch } = useStore()
  const navigate = useNavigate()
  const toast = useToast()
  const [name, setName] = useState(state.profile.name)
  const [preferred, setPreferred] = useState(state.profile.preferred)
  const [asking, setAsking] = useState(false)
  const [typed, setTyped] = useState('')

  return (
    <div className="narrow">
      <h1>Account settings</h1>
      <p className="sub">Edit, change or delete your account.</p>
      <form className="card" onSubmit={(e) => { e.preventDefault(); dispatch({ type: 'profile', profile: { name: name.trim(), preferred: preferred.trim() } }); toast('Changes saved') }}>
        <h2>Edit account</h2>
        <div className="fields">
          <label className="field-label">Full name<input required value={name} autoComplete="name" onChange={(e) => setName(e.target.value)} /></label>
          <label className="field-label">Preferred name<input value={preferred} autoComplete="nickname" onChange={(e) => setPreferred(e.target.value)} /></label>
        </div>
        <button type="submit" className="btn">Save changes</button>
      </form>
      <section className="card">
        <h2>Change account</h2>
        <div className="row between gap-12"><span className="muted">Google sign-in isn’t connected yet</span><button type="button" className="btn soft" onClick={() => navigate('/start')}>Switch account</button></div>
      </section>
      <section className="card">
        <h2>Delete account</h2>
        <div className="row between gap-16"><span className="muted">Permanently removes your account, transcript and degree plan.</span><button type="button" className="btn danger-outline" onClick={() => setAsking(true)}>Delete account</button></div>
      </section>
      {asking && (
        <Dialog label="Delete account" className="small-dialog" onClose={() => setAsking(false)}>
          <h2>Delete {state.profile.name ? `${state.profile.name}’s` : 'this'} account?</h2>
          <p className="muted">This removes your transcript and degree plan. It cannot be undone.</p>
          <form onSubmit={(e) => { e.preventDefault(); if (typed !== 'DELETE') return; dispatch({ type: 'reset' }); navigate('/') }}>
            <label className="field-label">Type DELETE to confirm<input value={typed} autoComplete="off" onChange={(e) => setTyped(e.target.value)} /></label>
            <div className="row end-row gap-8"><button type="button" className="btn soft" onClick={() => setAsking(false)}>Keep account</button><button type="submit" className="btn danger-fill" disabled={typed !== 'DELETE'}>Delete account</button></div>
          </form>
        </Dialog>
      )}
    </div>
  )
}
