import { useState, type FormEvent } from 'react'
import { Dialog } from './Dialog'

const PROBLEMS: Record<number, string> = {
  400: 'Check your message and email, then try again.',
  429: 'We’ve had a lot of feedback this hour. Please try again later.',
}
const NOT_SENT = 'That didn’t send. Your message is still here, so please try again.'

/** Saves to student.feedback in the database. Says it was sent only once it has been saved. */
export function Feedback({ onClose }: { onClose: () => void }) {
  const [state, setState] = useState<'writing' | 'sending' | 'sent'>('writing')
  const [error, setError] = useState('')

  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const body = JSON.stringify(Object.fromEntries(new FormData(e.currentTarget)))
    setState('sending'); setError('')
    const status = await fetch('/api/feedback', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }).then((r) => r.status, () => 0)
    if (status === 201) return setState('sent')
    setState('writing'); setError(PROBLEMS[status] ?? NOT_SENT)
  }

  return (
    <Dialog label="Send feedback" className="small-dialog" onClose={onClose}>
      {state === 'sent' ? (
        <div role="status"><h2>Feedback sent</h2><p>Thanks for helping us improve.</p><button type="button" className="btn block" autoFocus onClick={onClose}>Close</button></div>
      ) : (
        <form className="feedback" onSubmit={(e) => void send(e)}>
          <h2>Send feedback</h2>
          <p className="muted">Report a problem or share an idea. Please leave out grades and your student number.</p>
          <label className="field-label">Message<textarea name="message" rows={5} maxLength={2000} required autoFocus /></label>
          <label className="field-label">Email, only if you want a reply<input name="email" type="email" maxLength={254} autoComplete="email" /></label>
          <div hidden><label>Leave this empty<input name="website" tabIndex={-1} autoComplete="off" /></label></div>
          <p className="error" role="alert">{error}</p>
          <div className="row gap-12 end-row"><button type="button" className="btn soft" onClick={onClose}>Cancel</button><button className="btn" disabled={state === 'sending'}>{state === 'sending' ? 'Sending…' : 'Send feedback'}</button></div>
        </form>
      )}
    </Dialog>
  )
}
