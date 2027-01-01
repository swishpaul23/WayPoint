import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useStore } from '../state/store'
import { findSteps, type Step } from './guide'
import { Icon } from './Icon'

// On-device speech only. The ordinary browser API can send audio to a cloud service,
// which would break the promise that grades never leave for an outside AI.
type Recognizer = {
  lang: string
  continuous: boolean
  interimResults: boolean
  processLocally: boolean
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onerror: (() => void) | null
  start(): void
  abort(): void
}
type RecognizerClass = { new (): Recognizer; available?: (o: { langs: string[]; processLocally: boolean }) => Promise<string> }

const LANG = 'en-US'

async function localRecognizer(): Promise<Recognizer | null> {
  const w = window as unknown as { SpeechRecognition?: RecognizerClass; webkitSpeechRecognition?: RecognizerClass }
  const Class = w.SpeechRecognition ?? w.webkitSpeechRecognition
  if (!Class?.available) return null
  try {
    if ((await Class.available({ langs: [LANG], processLocally: true })) !== 'available') return null
  } catch {
    return null
  }
  const r = new Class()
  r.lang = LANG
  r.continuous = true
  r.interimResults = true
  r.processLocally = true
  return r
}

/** Stands in for VoiceGuide until the real one is built (see Shell). Focusable, so the label also reaches keyboards and taps. */
export function VoiceGuideSoon() {
  return (
    <div className="orb-dock soon">
      <span className="orb-hint" aria-hidden="true">Coming soon</span>
      <button type="button" className="orb" aria-disabled="true" aria-label="Voice guide, coming soon"><Bars still heights={[12, 22, 28, 18, 24]} /><span className="tape" aria-hidden="true" /></button>
    </div>
  )
}

export function VoiceGuide() {
  const [mode, setMode] = useState<'idle' | 'open'>('idle')
  const [tour, setTour] = useState<{ steps: Step[]; at: number } | null>(null)
  const orb = useRef<HTMLButtonElement>(null)

  const finish = () => { setTour(null); setMode('idle'); requestAnimationFrame(() => orb.current?.focus()) }

  if (tour) return <Guiding steps={tour.steps} at={tour.at} onMove={(at) => setTour({ ...tour, at })} onStop={finish} />
  if (mode === 'open') return <Listening onClose={finish} onDone={(steps) => setTour({ steps, at: 0 })} />
  return (
    <div className="orb-dock">
      <span className="orb-hint" aria-hidden="true">Stuck? Talk it out</span>
      <button type="button" ref={orb} className="orb" aria-label="Stuck? Talk it out" onClick={() => setMode('open')}><Bars heights={[12, 22, 28, 18, 24]} /></button>
    </div>
  )
}

const Bars = ({ heights, still = false }: { heights: number[]; still?: boolean }) => (
  <span className="bars" data-still={still} aria-hidden="true">{heights.map((h, i) => <i key={i} style={{ height: h }} />)}</span>
)

function Listening({ onClose, onDone }: { onClose: () => void; onDone: (steps: Step[]) => void }) {
  const { derived } = useStore()
  const [text, setText] = useState('')
  const [mic, setMic] = useState<'checking' | 'on' | 'off'>('checking')
  const [seconds, setSeconds] = useState(0)
  const box = useRef<HTMLTextAreaElement>(null)
  const steps = findSteps(text, derived.rules, derived.nextTerm)

  useEffect(() => {
    let gone = false
    let rec: Recognizer | null = null
    void localRecognizer().then((r) => {
      if (gone) return
      if (!r) return setMic('off')
      rec = r
      r.onresult = (e) => setText(Array.from(e.results, (x) => x[0]?.transcript ?? '').join(' '))
      r.onerror = () => setMic('off')
      try { r.start(); setMic('on') } catch { setMic('off') }
    })
    return () => { gone = true; rec?.abort() }
  }, [])

  useEffect(() => { if (mic === 'off') box.current?.focus() }, [mic])
  useEffect(() => {
    if (mic !== 'on') return
    const t = window.setInterval(() => setSeconds((s) => s + 1), 1000)
    return () => window.clearInterval(t)
  }, [mic])

  return (
    <section className="voice-panel" aria-label="Guide" onKeyDown={(e) => { if (e.key === 'Escape') onClose() }}>
      <div className="row between">
        <span className="voice-title">{mic === 'on' ? 'Listening' : 'What’s on your mind?'}</span>
        <span className="row gap-8 small">{mic === 'on' && `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`}<button type="button" className="link" onClick={onClose}>Close</button></span>
      </div>
      <div className="voice-wave"><Bars still={mic !== 'on'} heights={[14, 26, 40, 30, 48, 22, 36, 52, 28, 44, 20, 38, 46, 24, 34, 16]} /></div>
      <label className="sr-only" htmlFor="voice-text">Your question</label>
      <textarea
        id="voice-text" ref={box} rows={3} value={text} onChange={(e) => setText(e.target.value)}
        placeholder="I don’t know what to take in spring, and I might do co-op…"
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && steps.length) onDone(steps) }}
      />
      {mic === 'off' && <p className="small">This browser can’t turn speech into text on your device, so type it instead.</p>}
      {steps.length > 0 && (
        <div className="voice-heard" aria-live="polite">
          <div className="small">I heard {steps.length} {steps.length === 1 ? 'thing' : 'things'}</div>
          <div className="chips outlined">{steps.map((s) => <span key={s.topic}>{s.topic}</span>)}</div>
        </div>
      )}
      <div className="row between gap-12 voice-foot">
        <span className="small">Stays on this device.</span>
        <button type="button" className="btn" disabled={!steps.length} onClick={() => onDone(steps)}>Show me<Icon name="arrow" size={14} /></button>
      </div>
    </section>
  )
}

type Box = { top: number; left: number; width: number; height: number }

function Guiding({ steps, at, onMove, onStop }: { steps: Step[]; at: number; onMove: (at: number) => void; onStop: () => void }) {
  const navigate = useNavigate()
  const { pathname, search } = useLocation()
  const [box, setBox] = useState<Box | null>(null)
  const next = useRef<HTMLButtonElement>(null)
  const card = useRef<HTMLDivElement>(null)
  const step = steps[at]!
  const upcoming = steps[at + 1]

  useEffect(() => {
    if (pathname + search !== step.route || step.draft) navigate(step.route, { state: step.draft ? { draft: step.draft } : null, replace: pathname + search === step.route })
    next.current?.focus()
    // Runs once per step: moving around afterwards is the student's choice.
  }, [step])

  // Follow the target while the page scrolls, animates or resizes.
  useLayoutEffect(() => {
    let frame = 0
    let scrolled = false
    let last = ''
    const track = () => {
      const el = document.querySelector<HTMLElement>(`[data-guide="${step.target}"]`)
      if (el && !scrolled) { el.scrollIntoView({ block: 'center' }); scrolled = true }
      const r = el?.getBoundingClientRect()
      const key = r ? [r.top, r.left, r.width, r.height].map(Math.round).join() : ''
      if (key !== last) {
        last = key
        setBox(r && r.width ? { top: r.top - 6, left: r.left - 6, width: r.width + 12, height: r.height + 12 } : null)
      }
      frame = requestAnimationFrame(track)
    }
    track()
    return () => cancelAnimationFrame(frame)
  }, [step])

  const cardHeight = card.current?.offsetHeight ?? 170
  const width = Math.min(476, window.innerWidth - 32)
  const below = box ? box.top + box.height + 16 : 0
  const place = !box ? { bottom: 32, right: 32 }
    : {
        top: below + cardHeight < window.innerHeight ? below : Math.max(16, box.top - cardHeight - 16),
        left: Math.max(16, Math.min(box.left, window.innerWidth - width - 16)),
      }

  return (
    <>
      <div className="spotlight" style={box ?? { top: -20, left: -20, width: 0, height: 0 }} />
      <div className="guide" ref={card} style={{ ...place, width }} role="dialog" aria-label="Guide" onKeyDown={(e) => { if (e.key === 'Escape') onStop() }}>
        <span className="orb small-orb"><Bars heights={[12, 22, 28, 18, 24]} /></span>
        <div className="guide-card">
          <div className="row between"><span className="code">Step {at + 1} of {steps.length} · {step.topic}</span><button type="button" className="link quiet" onClick={onStop}>Stop</button></div>
          <p aria-live="polite">{step.text}</p>
          <div className="row between gap-12">
            <span className="small">Unofficial</span>
            <button type="button" className="btn" ref={next} onClick={() => (upcoming ? onMove(at + 1) : onStop())}>
              {upcoming ? <>Next: {upcoming.topic}<Icon name="arrow" size={14} /></> : 'Finish'}
            </button>
          </div>
        </div>
      </div>
    </>
  )
}
