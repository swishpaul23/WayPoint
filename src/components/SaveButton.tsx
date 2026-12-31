import { useEffect, useState } from 'react'
import { useAccount } from '../account/Account'
import { useStore } from '../state/store'
import { Icon } from './Icon'

/** Saves right away, then says so for a moment. It only turns green once the save has gone through. */
export function SaveButton() {
  const { save } = useAccount()
  const { profile, programs, admittedTo } = useStore().state
  const [phase, setPhase] = useState<'idle' | 'busy' | 'saved'>('idle')

  // A new change isn't saved yet, so the button stops saying it is.
  useEffect(() => setPhase((p) => (p === 'saved' ? 'idle' : p)), [profile, programs, admittedTo])
  useEffect(() => {
    if (phase !== 'saved') return
    const timer = setTimeout(() => setPhase('idle'), 2000)
    return () => clearTimeout(timer)
  }, [phase])

  const onClick = async () => {
    if (phase !== 'idle') return
    setPhase('busy')
    setPhase((await save()) ? 'saved' : 'idle')
  }
  const saved = phase === 'saved'
  return (
    <>
      <button type="button" className="btn save-btn" data-saved={saved} aria-busy={phase === 'busy'} onClick={() => void onClick()}>
        <span aria-hidden={saved}>Save</span>
        <span aria-hidden={!saved}><Icon name="check" size={18} />Saved</span>
      </button>
      <span className="sr-only" role="status">{saved && 'Saved'}</span>
    </>
  )
}
