import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { useAccount, Waiting } from '../account/Account'
import { BRAND } from '../brand'
import { Dialog } from '../components/Dialog'
import { Icon } from '../components/Icon'
import { findCourse } from '../data/catalog'
import { CURRENT_TERM, SAMPLE_ATTEMPTS, SAMPLE_MESSAGES, SAMPLE_PROFILE, type Profile } from '../data/sample'
import { earnedCredits, GRADES } from '../engine/grades'
import { termName, termRange } from '../engine/terms'
import type { Attempt, Grade } from '../engine/types'
import { BLANK_PROFILE, useStore } from '../state/store'
import { GRADUATION_TERMS } from './Profile'

type Step = 'sign-in' | 'upload' | 'reading' | 'confirm'
const SIDE: Record<Step, [string, string]> = {
  'sign-in': ['Know exactly what to take next.', 'Your degree plan, courses and advisor in one place.'],
  upload: ['Drop your transcript. Skip the typing.', 'We read your courses, credits and program from it.'],
  reading: ['Drop your transcript. Skip the typing.', 'We read your courses, credits and program from it.'],
  confirm: ['Check what we read.', 'Your plan is built from these details.'],
}
const MAX_BYTES = 10 * 1024 * 1024

export function Onboarding() {
  const { status } = useAccount()
  const [demoStep, setStep] = useState<Step>('sign-in')
  const [file, setFile] = useState('')
  // With an account, sign-in status decides the step. Reading a transcript slots in between later.
  const step = status === 'demo' ? demoStep : status === 'setup' ? 'confirm' : 'sign-in'
  const [title, lead] = status === 'setup' ? ['Tell us where you are.', 'Your plan is built from these details.'] : SIDE[step]
  useEffect(() => { document.title = `Get started · ${BRAND}` }, [])
  if (status === 'ready') return <Navigate to="/app" replace />
  if (status === 'loading' || status === 'failed') return <Waiting />
  return (
    <div className="onboarding">
      <aside>
        <Link to="/" className="logo"><span className="mark"><Icon name="compass" size={21} /></span>{BRAND}</Link>
        <p className="pitch">{title}</p><p className="lead">{lead}</p>
        <p className="aside-note">A student-built tool. Not an official SFU service.</p>
      </aside>
      <main key={step}>
        {step === 'sign-in' && <SignIn onNext={() => setStep('upload')} />}
        {step === 'upload' && <Upload onFile={(name) => { setFile(name); setStep('reading') }} onManual={() => { setFile(''); setStep('confirm') }} />}
        {step === 'reading' && <Reading file={file} onDone={() => setStep('confirm')} onCancel={() => setStep('upload')} />}
        {step === 'confirm' && <Confirm file={file} onBack={() => setStep('upload')} />}
      </main>
    </div>
  )
}

function SignIn({ onNext }: { onNext: () => void }) {
  const { status, problem, signIn } = useAccount()
  const demo = status === 'demo'
  return (
    <div className="box">
      <div className="step">Step 1 of {demo ? 3 : 2}</div><h1>{demo ? 'Create your account' : 'Sign in or create your account'}</h1><p className="sub">Use your SFU Google account.</p>
      <button type="button" className="btn soft tall block" onClick={() => (demo ? onNext() : void signIn())}><b>G</b>Continue with Google</button>
      <p className="fine">@sfu.ca addresses only. We never ask for your SFU password.</p>
      {problem && <p className="error" role="alert">{problem}</p>}
      {demo && <p className="fine">Preview: sign-in isn’t connected yet, so this button just continues.</p>}
    </div>
  )
}

function Upload({ onFile, onManual }: { onFile: (name: string) => void; onManual: () => void }) {
  const [over, setOver] = useState(false)
  const [error, setError] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const take = (f?: File) => {
    if (!f) return
    if (f.type !== 'application/pdf') return setError('That file isn’t a PDF. Download your transcript from goSFU as a PDF and try again.')
    if (f.size > MAX_BYTES) return setError('That PDF is over 10 MB. An unofficial transcript is usually much smaller, so check it’s the right file.')
    onFile(f.name)
  }
  return (
    <div className="box">
      <div className="step">Step 2 of 3</div><h1>Upload your transcript</h1><p className="sub">An unofficial transcript PDF from goSFU works.</p>
      <div className="drop-zone" data-over={over} onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files[0]) }}>
        <Icon name="upload" size={32} /><b>Drag your PDF here</b><small>or</small>
        <button type="button" className="btn" onClick={() => input.current?.click()}>Choose file</button>
        <input ref={input} type="file" accept="application/pdf" hidden aria-label="Transcript PDF" onChange={(e) => { take(e.target.files?.[0]); e.target.value = '' }} />
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="note"><b>{BRAND} is unofficial and not run by SFU.</b><br />Your transcript and grades are never sent to Gemini or written to logs.<br /><b>Preview:</b> your file isn’t opened or uploaded. A sample student loads instead.</div>
      <button type="button" className="link center-link" onClick={onManual}>No transcript? Enter details manually</button>
    </div>
  )
}

const READ_STEPS = ['Loading the sample student', 'Listing courses', 'Totalling credits']

function Reading({ file, onDone, onCancel }: { file: string; onDone: () => void; onCancel: () => void }) {
  const [at, setAt] = useState(0)
  useEffect(() => {
    const t = window.setTimeout(() => (at < READ_STEPS.length ? setAt(at + 1) : onDone()), 450)
    return () => window.clearTimeout(t)
  }, [at, onDone])
  const percent = Math.round((at / READ_STEPS.length) * 100)
  return (
    <div className="box">
      <div className="step">Step 2 of 3</div><h1>Reading your transcript</h1><p className="sub">This should only take a moment.</p>
      <div className="card">
        <div className="row between"><b className="clip">{file}</b><b className="code">{percent}%</b></div>
        <div className="progress" role="progressbar" aria-valuenow={percent} aria-label="Reading transcript"><i style={{ width: `${percent}%` }} /></div>
        <ul className="read-steps">{READ_STEPS.map((s, i) => <li key={s} data-state={i < at ? 'done' : i === at ? 'now' : 'next'}>{s}</li>)}</ul>
      </div>
      <div className="note">Preview: this is sample data, not your file.</div>
      <button type="button" className="link center-link" onClick={onCancel}>Cancel upload</button>
    </div>
  )
}

function Confirm({ file, onBack }: { file: string; onBack: () => void }) {
  const { state, dispatch } = useStore()
  const { status, signOut } = useAccount()
  const demo = status === 'demo'
  const navigate = useNavigate()
  const [profile, setProfile] = useState<Profile>(file ? { ...SAMPLE_PROFILE, graduation: '' } : { ...BLANK_PROFILE, name: state.onboarded ? '' : state.profile.name })
  const [courses, setCourses] = useState<Attempt[]>(file ? SAMPLE_ATTEMPTS : [])
  const [review, setReview] = useState<'completed' | 'enrolled' | null>(null)
  const set = (p: Partial<Profile>) => setProfile({ ...profile, ...p })
  const total = (state: Attempt['state']) => courses.filter((c) => c.state === state).length

  const confirm = (e: React.FormEvent) => {
    e.preventDefault()
    dispatch({ type: 'record', attempts: courses, messages: file ? SAMPLE_MESSAGES : [], profile: { ...profile, name: profile.name.trim(), preferred: profile.name.trim().split(' ')[0] ?? '' } })
    navigate('/app')
  }
  return (
    <form className="box roomy" onSubmit={confirm}>
      <div className="step">Step {demo ? '3 of 3' : '2 of 2'}</div><h1>Confirm your details</h1>
      <p className="sub">{file ? `Sample details standing in for ${file}. Fix anything that’s wrong.` : demo ? 'Fill in what you know. You can change it later.' : 'Reading transcripts isn’t ready yet, so fill in what you know.'}</p>
      <div className="fields">
        <label className="field-label">Name<input required maxLength={100} autoComplete="name" value={profile.name} onChange={(e) => set({ name: e.target.value })} /></label>
        <label className="field-label">Student number<input inputMode="numeric" pattern="\s*(\d\s*){9}" title="9 digits, or leave it blank" autoComplete="off" value={profile.studentNumber} onChange={(e) => set({ studentNumber: e.target.value })} /></label>
      </div>
      <label className="field-label">Major<select value={profile.program} onChange={(e) => set({ program: e.target.value })}><option>{SAMPLE_PROFILE.program}</option></select></label>
      <div className="fields">
        <label className="field-label">Admitted<select value={profile.admitted} onChange={(e) => set({ admitted: e.target.value })}>{termRange('2023-7', CURRENT_TERM).reverse().map((t) => <option key={t} value={t}>{termName(t)}</option>)}</select></label>
        <label className="field-label">Target graduation<select required value={profile.graduation} onChange={(e) => set({ graduation: e.target.value })}><option value="">Select a term</option>{GRADUATION_TERMS.map((t) => <option key={t} value={t}>{termName(t)}</option>)}</select></label>
      </div>
      {file && <p className="help-text">Target graduation isn’t on your transcript.</p>}
      <div className="review-row"><span>{total('completed')} completed courses · {earnedCredits(courses)} credits</span><button type="button" className="link" onClick={() => setReview('completed')}>{total('completed') ? 'Review' : 'Add'}<span className="sr-only"> completed courses</span></button></div>
      <div className="review-row"><span>{total('enrolled')} courses in progress</span><button type="button" className="link" onClick={() => setReview('enrolled')}>{total('enrolled') ? 'Review' : 'Add'}<span className="sr-only"> courses in progress</span></button></div>
      <button type="submit" className="btn tall block">Confirm and build my plan</button>
      {demo ? <button type="button" className="link center-link" onClick={onBack}>{file ? 'Upload a different file' : 'Upload a transcript instead'}</button>
        : <button type="button" className="link center-link" onClick={() => void signOut()}>Not you? Use a different account</button>}
      {review && <Review kind={review} courses={courses} onChange={setCourses} onClose={() => setReview(null)} />}
    </form>
  )
}

function Review({ kind, courses, onChange, onClose }: { kind: 'completed' | 'enrolled'; courses: Attempt[]; onChange: (c: Attempt[]) => void; onClose: () => void }) {
  const [code, setCode] = useState('')
  const [credits, setCredits] = useState('3')
  const [term, setTerm] = useState(kind === 'enrolled' ? CURRENT_TERM : '2026-4')
  const [error, setError] = useState('')
  const rows = courses.filter((c) => c.state === kind)
  const add = () => {
    const m = code.trim().toUpperCase().match(/^([A-Z]{2,5})\s*(\d{3}[A-Z]?)$/)
    if (!m) return setError('Write the code like CMPT 225.')
    const clean = `${m[1]} ${m[2]}`
    if (rows.some((r) => r.code === clean && r.term === term)) return setError(`${clean} is already listed for ${termName(term)}.`)
    const known = findCourse(clean)
    const n = known?.credits ?? Number(credits)
    if (!(n > 0 && n <= 15)) return setError('Credits must be between 1 and 15.')
    onChange([...courses, { code: clean, title: known?.title ?? clean, credits: n, term, state: kind, ...(kind === 'completed' && { grade: 'C' as Grade }) }])
    setCode(''); setError('')
  }
  return (
    <Dialog label={kind === 'completed' ? 'Completed courses' : 'Courses in progress'} className="review" onClose={onClose}>
      <div className="row between"><h2>{kind === 'completed' ? 'Completed courses' : 'Courses in progress'}</h2><button type="button" className="btn soft" onClick={onClose}>Done</button></div>
      <div className="review-list">
        {rows.map((r) => (
          <div className="line" key={r.code + r.term}><span className="line-code">{r.code}</span><span className="grow">{r.title !== r.code && r.title}<small>{termName(r.term!)} · {r.credits} credits</small></span>
            {kind === 'completed' && <select aria-label={`Grade for ${r.code}`} value={r.grade} onChange={(e) => onChange(courses.map((c) => (c === r ? { ...c, grade: e.target.value as Grade } : c)))}>{GRADES.map((g) => <option key={g}>{g}</option>)}</select>}
            <button type="button" className="x" aria-label={`Remove ${r.code}`} onClick={() => onChange(courses.filter((c) => c !== r))}><Icon name="close" size={13} /></button>
          </div>
        ))}
        {!rows.length && <p className="empty">Nothing here yet. Add your first course below.</p>}
      </div>
      <div className="add-course" onKeyDown={(e) => { if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') { e.preventDefault(); add() } }}>
        <label className="field-label">Course<input value={code} placeholder="CMPT 225" onChange={(e) => setCode(e.target.value)} /></label>
        <label className="field-label">Credits<input type="number" min={1} max={15} value={credits} onChange={(e) => setCredits(e.target.value)} /></label>
        {kind === 'completed' && <label className="field-label">Term<select value={term} onChange={(e) => setTerm(e.target.value)}>{termRange('2023-7', '2026-4').reverse().map((t) => <option key={t} value={t}>{termName(t)}</option>)}</select></label>}
        <button type="button" className="btn" onClick={add}>Add course</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </Dialog>
  )
}
