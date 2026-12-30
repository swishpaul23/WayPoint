import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Icon } from '../components/Icon'
import { ADVISOR } from '../data/sample'
import { useStore } from '../state/store'

const QUESTIONS = [
  ['How do I add a course to my plan?', 'Open Course explorer, pick a course, choose a term and add it to your draft.'],
  ['Does a draft register me?', 'No. A draft is only a plan. You still register through goSFU.'],
  ['Where do I see my requirements?', 'Open Degree plan and select Requirement areas.'],
] as const

export function Messages() {
  const { state, dispatch } = useStore()
  const location = useLocation()
  const prefill = (location.state as { draft?: string } | null)?.draft
  const [text, setText] = useState(prefill ?? '')
  const thread = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)

  useEffect(() => { if (prefill) { setText(prefill); box.current?.focus() } }, [prefill, location.key])
  useEffect(() => { thread.current?.scrollTo(0, thread.current.scrollHeight) }, [state.messages.length])

  const send = () => {
    if (!text.trim()) return box.current?.focus()
    dispatch({ type: 'send', text: text.trim() })
    setText('')
    box.current?.focus()
  }

  return (
    <>
      <div className="eyebrow">Academic advising</div>
      <h1>Advisor messages</h1>
      <p className="sub">Ask a question when it works for you. No appointment needed.</p>
      <div className="split messages">
        <section className="chat grow" aria-label={`Chat with ${ADVISOR.name}`}>
          <div className="chat-head"><span className="tile">{ADVISOR.initials}</span><div className="grow"><h2>{ADVISOR.name}</h2><small>Academic advisor · {ADVISOR.reply}</small></div><span className="tag-box">Private thread</span></div>
          <div className="thread" ref={thread} tabIndex={0} role="log" aria-label="Messages">
            {state.messages.map((m, i) => (
              <div key={m.id} className="message">
                {m.day !== state.messages[i - 1]?.day && <div className="day">{m.day}</div>}
                <div className={`bubble ${m.from}`}>{m.text}</div>
                <div className={`meta ${m.from}`}>{m.meta}</div>
              </div>
            ))}
          </div>
          <form className="composer" data-guide="composer" onSubmit={(e) => { e.preventDefault(); send() }}>
            <label className="sr-only" htmlFor="message">Message</label>
            <textarea id="message" ref={box} rows={2} value={text} placeholder="Write a message…" onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() } }} />
            <button type="submit" className="btn">Send</button>
          </form>
        </section>
        <div className="split-side">
          <section className="side-block">
            <div className="row between"><h2>Office hours</h2></div>
            <div className="slot-row">Walk-ins<div className="muted">Mon & Wed · 11:00 AM – 12:30 PM</div><small>No booking. First come, first served.</small></div>
            <div className="slot-row">Office hours<div className="muted">Tue & Thu · 1:00 – 3:00 PM</div><small>Book a 20-minute slot.</small></div>
            <small>Advising office · Room to be confirmed</small>
          </section>
          <section className="side-block">
            <h2>Quick questions</h2>
            <small>Answers to simple things, right away.</small>
            {QUESTIONS.map(([q, a]) => <details key={q} className="question"><summary>{q}<span className="chev"><Icon name="chevron" size={14} /></span></summary><p>{a}</p></details>)}
          </section>
        </div>
      </div>
    </>
  )
}
