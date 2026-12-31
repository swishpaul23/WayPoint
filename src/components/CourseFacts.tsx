import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CourseInfo } from '../../server/course'
import { courseInfo } from '../account/client'
import { CATALOG } from '../data/catalog'
import { componentNames, termsOffered, timetable } from '../data/filters'
import type { Course } from '../engine/types'
import { Info } from './Info'

/** The description, when it's offered and how it's taught. Anything we don't have is left out, never guessed. */
export function CourseFacts({ course }: { course: Course }) {
  const info = useInfo(course.code)
  const offered = useMemo(() => termsOffered(course, timetable(CATALOG)), [course])
  const components = componentNames(info?.components ?? [])
  return (
    <>
      {info === undefined && <div className="about loading" aria-hidden="true"><i /><i /></div>}
      {info?.description && <About text={info.description} />}
      {(offered || components.length > 0) && (
        <dl className="facts">
          {offered && <div><dt>Terms offered<Info label="About terms offered" lines={[offered.note]} /></dt><dd>{offered.text}</dd></div>}
          {components.length > 0 && <div><dt>Components</dt><dd>{components.join(', ')}</dd></div>}
        </dl>
      )}
    </>
  )
}

/** undefined while loading, null when it couldn't be loaded. The card works without it either way. */
function useInfo(code: string) {
  const [info, setInfo] = useState<CourseInfo | null>()
  useEffect(() => {
    let current = true
    courseInfo(code).then((i) => { if (current) setInfo(i) }, () => { if (current) setInfo(null) })
    return () => { current = false }
  }, [code])
  return info
}

/** SFU's own words, two lines until asked for more. */
function About({ text }: { text: string }) {
  const [open, setOpen] = useState(false)
  const [long, setLong] = useState(false)
  const p = useRef<HTMLParagraphElement>(null)
  const id = useId()
  useLayoutEffect(() => {
    const el = p.current
    if (!el || open) return
    const measure = () => setLong(el.scrollHeight > el.clientHeight + 1)
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    return () => watch.disconnect()
  }, [text, open])
  return (
    <div className="about">
      <p ref={p} id={id} className={open ? undefined : 'clamp'}>{text}</p>
      {long && <button type="button" className="link" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>{open ? 'Show less' : 'Show more'}</button>}
    </div>
  )
}
