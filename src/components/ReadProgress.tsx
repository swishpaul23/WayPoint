import { useEffect, useRef, useState } from 'react'

const UPLOAD_SHARE = 0.35
const LONGEST_WAIT = 0.94
/** Time the bar gets to fill before the next screen. */
export const FINISH_MS = 1000

type Props = { file: string; sent: number; finished: boolean; steps: readonly [string, string, string] }

/**
 * One bar for the whole upload. The first part is bytes really sent. While the file is being read there is nothing
 * to measure, so it keeps slowing down and only fills once the answer is back.
 */
export function ReadProgress({ file, sent, finished, steps }: Props) {
  const [shown, setShown] = useState(0)
  const goal = useRef({ sent, finished })
  goal.current = { sent, finished }

  useEffect(() => {
    let frame = 0
    let last = performance.now()
    let value = 0
    let reading = 0
    const tick = (now: number) => {
      const dt = Math.min(100, Math.max(0, now - last))
      last = now
      const { sent, finished } = goal.current
      if (sent >= 1) reading += dt
      const target = finished ? 1 : sent < 1 ? sent * UPLOAD_SHARE : UPLOAD_SHARE + (LONGEST_WAIT - UPLOAD_SHARE) * (1 - Math.exp(-reading / 3200))
      value = Math.max(value, value + (target - value) * (1 - Math.exp(-dt / (finished ? 170 : 260))))
      if (finished && value > 0.997) value = 1
      setShown(value)
      if (value < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [])

  const percent = Math.floor(shown * 100)
  const at = finished ? (shown >= 1 ? 3 : 2) : sent < 1 ? 0 : 1
  return (
    <div className="card">
      <div className="row between gap-12"><b className="clip">{file}</b><b className="code num">{percent}%</b></div>
      <div className="progress" data-busy={!finished} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label="Reading transcript"><i style={{ transform: `translateX(${(shown - 1) * 100}%)` }} /></div>
      <ul className="read-steps">{steps.map((s, i) => <li key={s} data-state={i < at ? 'done' : i === at ? 'now' : 'next'}>{s}</li>)}</ul>
    </div>
  )
}
