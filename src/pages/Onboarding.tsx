import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { useAccount, Waiting } from '../account/Account'
import { ApiError, readProgressReport, readTranscript } from '../account/client'
import type { Choice } from '../account/programs'
import { fromReport, fromTranscript, isMoved, mergePlan, unitsMoved, type ReadResult } from '../account/transcript'
import { BRAND } from '../brand'
import { Dialog } from '../components/Dialog'
import { Icon } from '../components/Icon'
import { ProgramPicker } from '../components/ProgramPicker'
import { FINISH_MS, ReadProgress } from '../components/ReadProgress'
import { findCourse, guessPrograms } from '../data/catalog'
import { CURRENT_TERM, SAMPLE_ADMITTED, SAMPLE_ATTEMPTS, SAMPLE_MESSAGES, SAMPLE_PROFILE, SAMPLE_PROGRAMS, type Profile } from '../data/sample'
import { earnedCredits, GRADES } from '../engine/grades'
import { termName, termRange } from '../engine/terms'
import type { Attempt } from '../engine/types'
import { BLANK_PROFILE, useStore } from '../state/store'
import { GRADUATION_TERMS } from './Profile'

type Step = 'sign-in' | 'upload' | 'reading' | 'confirm'
const SIDE: Record<Step, [string, string]> = {
  'sign-in': ['Know exactly what to take next.', 'Your degree plan, courses and advisor in one place.'],
  upload: ['Drop your transcript. Skip the typing.', 'We read your courses, grades and credits from it.'],
  reading: ['Drop your transcript. Skip the typing.', 'We read your courses, grades and credits from it.'],
  confirm: ['Check your details.', 'Your plan is built from these.'],
}
const MAX_BYTES = 4 * 1024 * 1024
const PROBLEMS: Record<string, string> = {
  not_a_pdf: 'That file isn’t a PDF we can open. Download your transcript from goSFU as a PDF and try again.',
  too_large: 'That PDF is over 4 MB. An unofficial transcript is usually much smaller, so check it’s the right file.',
  password_required: 'That PDF needs a password. Download a fresh copy from goSFU and try again.',
  scanned: 'That looks like a scan or photo, which we can’t read. Use the PDF you download from goSFU.',
  not_recognized: 'That doesn’t look like an SFU unofficial transcript. Check it’s the right file, or enter your details manually.',
  redaction_incomplete: 'We couldn’t be sure your private details were removed, so we stopped. Enter your details manually for now.',
  'signed-out': 'You’ve been signed out. Reload the page and sign in again.',
}
const NOT_READ = 'We couldn’t read your transcript just now. Check your connection and try again.'

export function Onboarding() {
  const { status } = useAccount()
  const [params] = useSearchParams()
  const [at, setStep] = useState<Step>('sign-in')
  const [file, setFile] = useState<File | null>(null)
  const [read, setRead] = useState<ReadResult | null>(null)
  const [error, setError] = useState('')
  const demo = status === 'demo'
  const updating = status === 'ready' && params.has('update')
  // With an account, being signed in is what moves you past the first step.
  const step = status === 'signed-out' ? 'sign-in' : !demo && at === 'sign-in' ? 'upload' : at
  const [title, lead] = SIDE[step]
  useEffect(() => { document.title = `${updating ? 'Update your courses' : 'Get started'} · ${BRAND}` }, [updating])
  if (status === 'ready' && !updating) return <Navigate to="/app" replace />
  if (status === 'loading' || status === 'failed') return <Waiting />

  const restart = (problem = '') => { setFile(null); setRead(null); setError(problem); setStep('upload') }
  return (
    <div className="onboarding">
      <aside>
        <Link to="/" className="logo"><span className="mark"><Icon name="compass" size={21} /></span>{BRAND}</Link>
        <p className="pitch">{title}</p><p className="lead">{lead}</p>
        <p className="aside-note">A student-built tool. Not an official SFU service.</p>
      </aside>
      <main key={step}>
        {step === 'sign-in' && <SignIn onNext={() => setStep('upload')} />}
        {step === 'upload' && <Upload error={error} onError={setError} updating={updating} onFile={(f) => { setFile(f); setError(''); setStep('reading') }} onManual={() => { restart(); setStep('confirm') }} />}
        {step === 'reading' && file && (demo
          ? <SampleReading file={file.name} onDone={() => setStep('confirm')} onCancel={() => restart()} />
          : <Reading file={file} onDone={(r) => { setRead(r); setStep('confirm') }} onFail={restart} />)}
        {step === 'confirm' && <Confirm file={file?.name ?? ''} read={read} updating={updating} onBack={() => restart()} />}
      </main>
    </div>
  )
}

function SignIn({ onNext }: { onNext: () => void }) {
  const { status, problem, signIn } = useAccount()
  const demo = status === 'demo'
  return (
    <div className="box">
      <div className="step">Step 1 of 3</div><h1>{demo ? 'Create your account' : 'Sign in or create your account'}</h1><p className="sub">Use any Google account.</p>
      <button type="button" className="btn soft tall block" onClick={() => (demo ? onNext() : void signIn())}>Continue with Google</button>
      <p className="fine">We never ask for your SFU password.</p>
      {problem && <p className="error" role="alert">{problem}</p>}
      {demo && <p className="fine">Preview: sign-in isn’t connected yet, so this button just continues.</p>}
    </div>
  )
}

function Upload({ error, onError, updating, onFile, onManual }: { error: string; onError: (text: string) => void; updating: boolean; onFile: (file: File) => void; onManual: () => void }) {
  const demo = useAccount().status === 'demo'
  const [over, setOver] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const take = (f?: File) => {
    if (!f) return
    if (f.type !== 'application/pdf' && !/\.pdf$/i.test(f.name)) return onError(PROBLEMS.not_a_pdf!)
    if (f.size > MAX_BYTES) return onError(PROBLEMS.too_large!)
    onFile(f)
  }
  return (
    <div className="box">
      {!updating && <div className="step">Step 2 of 3</div>}<h1>{updating ? 'Update from your transcript' : 'Upload your transcript'}</h1>
      <p className="sub">{updating ? 'Your past and current courses are replaced with what’s on it. Your planned courses stay.' : 'Use the unofficial transcript PDF from goSFU.'}</p>
      <div className="drop-zone" data-over={over} onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files[0]) }}>
        <Icon name="upload" size={32} /><b>Drag your PDF here</b><small>or</small>
        <button type="button" className="btn" onClick={() => input.current?.click()}>Choose file</button>
        <input ref={input} type="file" accept="application/pdf" hidden aria-label="Transcript PDF" onChange={(e) => { take(e.target.files?.[0]); e.target.value = '' }} />
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="note"><b>{BRAND} is unofficial and not run by SFU.</b><br />Your transcript and grades are never sent to Gemini or written to logs.<br />{demo
        ? <><b>Preview:</b> your file isn’t opened or uploaded. A sample student loads instead.</>
        : 'We read the PDF once and don’t keep it. Your name, student number and birthdate are removed before we read your courses.'}</div>
      {updating ? <Link className="link center-link" to="/app/profile">Cancel</Link>
        : <button type="button" className="link center-link" onClick={onManual}>No transcript? Enter details manually</button>}
    </div>
  )
}

const REAL_STEPS = ['Uploading your file', 'Removing private details and reading courses', 'Preparing your details'] as const
const SAMPLE_STEPS = ['Loading the sample student', 'Listing courses', 'Totalling credits'] as const

function Reading({ file, onDone, onFail }: { file: File; onDone: (r: ReadResult) => void; onFail: (problem?: string) => void }) {
  const [sent, setSent] = useState(0)
  const [result, setResult] = useState<ReadResult | null>(null)
  const done = useRef({ onDone, onFail })
  done.current = { onDone, onFail }
  useEffect(() => {
    const stop = new AbortController()
    readTranscript(file, stop.signal, setSent).then(
      (t) => { if (!stop.signal.aborted) { setSent(1); setResult(fromTranscript(t, CURRENT_TERM)) } },
      (e: unknown) => { if (!stop.signal.aborted) done.current.onFail((e instanceof ApiError && PROBLEMS[e.reason]) || NOT_READ) },
    )
    return () => stop.abort()
  }, [file])
  useEffect(() => {
    if (!result) return
    const t = window.setTimeout(() => done.current.onDone(result), FINISH_MS)
    return () => window.clearTimeout(t)
  }, [result])
  return (
    <div className="box">
      <h1>Reading your transcript</h1><p className="sub">This usually takes a few seconds.</p>
      <ReadProgress file={file.name} sent={sent} finished={!!result} steps={REAL_STEPS} />
      <button type="button" className="link center-link" onClick={() => onFail()}>Cancel upload</button>
    </div>
  )
}

/** Preview only: walks the same bar through a short pretend upload. */
function SampleReading({ file, onDone, onCancel }: { file: string; onDone: () => void; onCancel: () => void }) {
  const [sent, setSent] = useState(0)
  const [finished, setFinished] = useState(false)
  const done = useRef(onDone)
  done.current = onDone
  useEffect(() => {
    const beats: [number, () => void][] = [
      [120, () => setSent(0.3)], [380, () => setSent(0.55)], [560, () => setSent(0.9)], [820, () => setSent(1)],
      [2300, () => setFinished(true)], [2300 + FINISH_MS, () => done.current()],
    ]
    const timers = beats.map(([ms, run]) => window.setTimeout(run, ms))
    return () => timers.forEach((t) => window.clearTimeout(t))
  }, [])
  return (
    <div className="box">
      <div className="step">Step 2 of 3</div><h1>Reading your transcript</h1><p className="sub">This should only take a moment.</p>
      <ReadProgress file={file} sent={sent} finished={finished} steps={SAMPLE_STEPS} />
      <div className="note">Preview: this is sample data, not your file.</div>
      <button type="button" className="link center-link" onClick={onCancel}>Cancel upload</button>
    </div>
  )
}

const TERMS = termRange('2015-1', CURRENT_TERM)
/** Newest first, stretched back if a transcript starts earlier. */
const termsFrom = (first: string) => (first < TERMS[0]! ? termRange(first, CURRENT_TERM) : [...TERMS]).reverse()

function Confirm({ file, read, updating, onBack }: { file: string; read: ReadResult | null; updating: boolean; onBack: () => void }) {
  const { state, dispatch } = useStore()
  const { status, signOut, sync } = useAccount()
  const demo = status === 'demo'
  const navigate = useNavigate()
  const sample = demo && file !== ''
  const [profile, setProfile] = useState<Profile>(() => sample ? { ...SAMPLE_PROFILE, graduation: '' }
    : { ...(updating ? state.profile : { ...BLANK_PROFILE, name: demo ? '' : state.profile.name }), ...(read && { admitted: read.admitted, transferCredits: read.transferCredits }) })
  const [courses, setCourses] = useState<Attempt[]>(sample ? SAMPLE_ATTEMPTS : [...(read?.attempts ?? []), ...(updating ? state.attempts.filter(isMoved) : [])])
  const [choice, setChoice] = useState<Choice>(() => sample ? { programs: SAMPLE_PROGRAMS, admittedTo: SAMPLE_ADMITTED }
    : updating && state.programs.length ? { programs: state.programs, admittedTo: state.admittedTo } : { programs: guessPrograms(read?.program ?? ''), admittedTo: {} })
  const [review, setReview] = useState<Kind | null>(null)
  const [report, setReport] = useState<'reading' | string>('')
  const reportInput = useRef<HTMLInputElement>(null)
  const set = (p: Partial<Profile>) => setProfile({ ...profile, ...p })
  const total = (kind: Kind) => courses.filter((c) => isKind(c, kind)).length
  const moved = unitsMoved(courses)
  /** Every test and transfer unit, named or not. Naming a course moves its units out of the unnamed ones. */
  const change = (next: Attempt[]) => {
    const all = moved + (profile.transferCredits || 0)
    set({ transferCredits: Math.max(0, all - unitsMoved(next)) })
    setCourses(next)
  }
  const readReport = async (file?: File) => {
    if (!file) return
    if (file.size > MAX_BYTES) return setReport(PROBLEMS.too_large!)
    setReport('reading')
    try {
      const found = fromReport(await readProgressReport(file))
      change([...courses.filter((c) => !isMoved(c)), ...found])
      setReport(found.length ? '' : 'That report doesn’t list any test or transfer courses.')
    } catch (e) {
      const reason = e instanceof ApiError ? e.reason : ''
      setReport(reason === 'not_recognized' ? 'That doesn’t look like an Academic Progress Report from goSFU.' : PROBLEMS[reason] ?? 'We couldn’t read your report just now. Try again, or add the courses yourself.')
    }
  }

  const confirm = (e: React.FormEvent) => {
    e.preventDefault()
    const name = profile.name.trim()
    dispatch({
      type: 'record', keepPlan: updating, ...choice,
      attempts: updating ? mergePlan(courses, state.attempts.filter((a) => !isMoved(a))) : courses,
      messages: sample ? SAMPLE_MESSAGES : updating ? state.messages : [],
      profile: { ...profile, name, preferred: updating ? profile.preferred : name.split(' ')[0] ?? '' },
    })
    navigate('/app')
    void sync()
  }
  return (
    <form className="box roomy" onSubmit={confirm}>
      {!updating && <div className="step">Step 3 of 3</div>}<h1>Confirm your details</h1>
      <p className="sub">{sample ? `Sample details standing in for ${file}. Fix anything that’s wrong.` : read ? 'This is what we read from your transcript. Fix anything that’s wrong.' : 'Fill in what you know. You can change it later.'}</p>
      {read && read.checks.length > 0 && <div className="note" role="status"><b>Please check</b><ul>{read.checks.map((c) => <li key={c}>{c}</li>)}</ul></div>}
      <div className="fields">
        <label className="field-label">Name<input required maxLength={100} autoComplete="name" value={profile.name} onChange={(e) => set({ name: e.target.value })} /></label>
        <label className="field-label">Student number<input inputMode="numeric" pattern="\s*(\d\s*){9}" title="9 digits, or leave it blank" autoComplete="off" value={profile.studentNumber} onChange={(e) => set({ studentNumber: e.target.value })} /></label>
      </div>
      <div className="fields">
        <label className="field-label">Admitted<select value={profile.admitted} onChange={(e) => set({ admitted: e.target.value })}>{termsFrom(profile.admitted).map((t) => <option key={t} value={t}>{termName(t)}</option>)}</select></label>
        <label className="field-label">Target graduation<select required value={profile.graduation} onChange={(e) => set({ graduation: e.target.value })}><option value="">Select a term</option>{GRADUATION_TERMS.map((t) => <option key={t} value={t}>{termName(t)}</option>)}</select></label>
      </div>
      <ProgramPicker value={choice} onChange={setChoice} admitted={profile.admitted} terms={termsFrom(profile.admitted)} />
      {read?.program && <p className="help-text">Your transcript says “{read.program}”.</p>}
      {file && !updating && <p className="help-text">Target graduation isn’t on your transcript.</p>}
      <div className="review-row"><span>{total('moved')} test or transfer {total('moved') === 1 ? 'course' : 'courses'} · {moved} credits</span><button type="button" className="link" onClick={() => setReview('moved')}>{total('moved') ? 'Review' : 'Add'}<span className="sr-only"> test and transfer courses</span></button></div>
      {(profile.transferCredits > 0 || moved > 0) && !demo && (
        <div className="note">
          <b>A Levels, AP, IB or another school?</b> Your transcript only gives a total. Your Academic Progress Report from goSFU says which SFU courses it counts as. We read just those courses and don’t keep the file.
          <div className="row gap-12 report">
            <button type="button" className="btn soft" disabled={report === 'reading'} onClick={() => reportInput.current?.click()}>{report === 'reading' ? 'Reading…' : 'Upload Progress Report'}</button>
            <input ref={reportInput} type="file" accept="application/pdf" hidden aria-label="Progress Report PDF" onChange={(e) => { void readReport(e.target.files?.[0]); e.target.value = '' }} />
          </div>
          {report && report !== 'reading' && <p className="error" role="alert">{report}</p>}
        </div>
      )}
      <label className="field-label">Other transfer or test credits<input type="number" min={0} max={200} step={0.5} required value={Number.isNaN(profile.transferCredits) ? '' : profile.transferCredits} onChange={(e) => set({ transferCredits: e.target.valueAsNumber })} /></label>
      <p className="help-text">Any you can’t name a course for. They count toward your total credits and nothing else.</p>
      <div className="review-row"><span>{total('completed')} completed {total('completed') === 1 ? 'course' : 'courses'} · {earnedCredits(courses.filter((c) => !isMoved(c)))} credits</span><button type="button" className="link" onClick={() => setReview('completed')}>{total('completed') ? 'Review' : 'Add'}<span className="sr-only"> completed courses</span></button></div>
      <div className="review-row"><span>{total('enrolled')} {total('enrolled') === 1 ? 'course' : 'courses'} in progress</span><button type="button" className="link" onClick={() => setReview('enrolled')}>{total('enrolled') ? 'Review' : 'Add'}<span className="sr-only"> courses in progress</span></button></div>
      {courses.some((c) => c.state === 'draft') && !sample && <p className="help-text">Courses you’ve registered for next go straight into your degree plan: {courses.filter((c) => c.state === 'draft').map((c) => c.code).join(', ')}.</p>}
      <button type="submit" className="btn tall block">{updating ? 'Update my courses' : 'Confirm and build my plan'}</button>
      <button type="button" className="link center-link" onClick={onBack}>{file ? 'Upload a different file' : 'Upload a transcript instead'}</button>
      {!demo && !updating && <button type="button" className="link center-link" onClick={() => void signOut()}>Not you? Use a different account</button>}
      {review && <Review kind={review} courses={courses} admitted={profile.admitted} onChange={change} onClose={() => setReview(null)} />}
    </form>
  )
}

const PAST_TERMS = TERMS.slice(0, -1).reverse()
const gradeChoices = (g: Attempt['grade'], kind: Kind) => [...new Set([...(kind === 'moved' ? ['TR' as const] : []), ...GRADES, 'P' as const, 'CR' as const, ...(g ? [g] : [])])]
type Kind = 'completed' | 'enrolled' | 'moved'
const isKind = (a: Attempt, kind: Kind) => (kind === 'moved' ? isMoved(a) : a.state === kind && !isMoved(a))
const TITLES: Record<Kind, string> = { completed: 'Completed courses', enrolled: 'Courses in progress', moved: 'Test and transfer courses' }

function Review({ kind, admitted, courses, onChange, onClose }: { kind: Kind; admitted: string; courses: Attempt[]; onChange: (c: Attempt[]) => void; onClose: () => void }) {
  const [code, setCode] = useState('')
  const [credits, setCredits] = useState('3')
  const [term, setTerm] = useState(kind === 'enrolled' ? CURRENT_TERM : kind === 'moved' ? admitted : '2026-4')
  const [error, setError] = useState('')
  const rows = courses.filter((c) => isKind(c, kind))
  const add = () => {
    const m = code.trim().toUpperCase().match(/^([A-Z]{2,5})\s*(\d{3}[A-Z]?)$/)
    if (!m) return setError('Write the code like CMPT 225.')
    const clean = `${m[1]} ${m[2]}`
    if (courses.some((r) => r.code === clean && r.term === term)) return setError(`${clean} is already listed for ${termName(term)}.`)
    const known = findCourse(clean)
    const n = known?.credits ?? Number(credits)
    if (!(n > 0 && n <= 15)) return setError('Credits must be between 1 and 15.')
    onChange([...courses, { code: clean, title: known?.title ?? clean, credits: n, term, state: kind === 'enrolled' ? 'enrolled' : 'completed',
      ...(kind === 'completed' && { grade: 'C' as const, atSfu: true }),
      ...(kind === 'moved' && { grade: 'TR' as const, atSfu: false, designations: known?.designations ?? [] }) }])
    setCode(''); setError('')
  }
  return (
    <Dialog label={TITLES[kind]} className="review" onClose={onClose}>
      <div className="row between"><h2>{TITLES[kind]}</h2><button type="button" className="btn soft" onClick={onClose}>Done</button></div>
      <div className="review-list">
        {rows.map((r) => (
          <div className="line" key={r.code + r.term}><span className="line-code">{r.code}</span><span className="grow">{r.title !== r.code && r.title}<small>{termName(r.term!)} · {r.credits} credits</small></span>
            {kind !== 'enrolled' && <select aria-label={`Grade for ${r.code}`} value={r.grade} onChange={(e) => onChange(courses.map((c) => (c === r ? { ...c, grade: e.target.value as Attempt['grade'] } : c)))}>{gradeChoices(r.grade, kind).map((g) => <option key={g} value={g}>{g === 'TR' ? 'Test credit' : g}</option>)}</select>}
            <button type="button" className="x" aria-label={`Remove ${r.code}`} onClick={() => onChange(courses.filter((c) => c !== r))}><Icon name="close" size={13} /></button>
          </div>
        ))}
        {!rows.length && <p className="empty">Nothing here yet. Add your first course below.</p>}
      </div>
      <div className="add-course" onKeyDown={(e) => { if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') { e.preventDefault(); add() } }}>
        <label className="field-label">Course<input value={code} placeholder="CMPT 225" onChange={(e) => setCode(e.target.value)} /></label>
        <label className="field-label">Credits<input type="number" min={1} max={15} value={credits} onChange={(e) => setCredits(e.target.value)} /></label>
        {kind === 'completed' && <label className="field-label">Term<select value={term} onChange={(e) => setTerm(e.target.value)}>{PAST_TERMS.map((t) => <option key={t} value={t}>{termName(t)}</option>)}</select></label>}
        <button type="button" className="btn" onClick={add}>Add course</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </Dialog>
  )
}
