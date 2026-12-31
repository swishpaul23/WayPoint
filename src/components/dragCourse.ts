import type { DragEvent, PointerEvent as ReactPointerEvent } from 'react'

/** Mouse and pen dragging with a lifted copy that follows the pointer. Touch keeps the browser's own drag. */

const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)'
const zones = new WeakMap<Element, (code: string) => void>()
let pointer = 'mouse'

/** A ref that marks an element as somewhere a course can land. */
export const dropZone = (onDrop: (code: string) => void) => (el: HTMLElement | null) => {
  if (!el) return
  zones.set(el, onDrop)
  el.setAttribute('data-drop', '')
  return () => { zones.delete(el) }
}

export const liftable = (code: string) => ({
  'data-course': code,
  onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
    pointer = e.pointerType
    if (pointer !== 'touch' && e.button === 0 && !(e.target as Element).closest('.x')) press(code, e.currentTarget, e.nativeEvent)
  },
  // For mouse and pen, our lift replaces the browser's faded snapshot.
  onDragStartCapture: (e: DragEvent) => { if (pointer !== 'touch') { e.preventDefault(); e.stopPropagation() } },
})

const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

function scroller(el: Element): Element {
  for (let p = el.parentElement; p; p = p.parentElement)
    if (p.scrollHeight > p.clientHeight && /auto|scroll/.test(getComputedStyle(p).overflowY)) return p
  return document.scrollingElement!
}

function press(code: string, source: HTMLElement, down: PointerEvent) {
  const start = { x: down.clientX, y: down.clientY }
  const at = { ...start }
  const box = source.getBoundingClientRect()
  const scroll = scroller(source)
  let ghost: HTMLElement | null = null
  let over: Element | null = null
  let frame = 0

  const target = () => document.elementFromPoint(at.x, at.y)?.closest('[data-drop]') ?? null
  const hover = (next: Element | null) => {
    if (next === over) return
    over?.removeAttribute('data-over')
    next?.setAttribute('data-over', 'true')
    over = next
  }

  const lift = () => {
    ghost = source.cloneNode(true) as HTMLElement
    ghost.removeAttribute('data-course')
    ghost.classList.add('lifted')
    ghost.setAttribute('aria-hidden', 'true')
    Object.assign(ghost.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px` })
    document.body.append(ghost)
    source.setAttribute('data-lifted', '')
    document.body.classList.add('lifting')
    window.getSelection()?.removeAllRanges()
    tick()
  }

  // Keeps the copy under the pointer, and scrolls when it nears the top or bottom.
  const tick = () => {
    const view = scroll === document.scrollingElement ? { top: 0, bottom: window.innerHeight } : scroll.getBoundingClientRect()
    const edge = 72
    // The page runs beneath the header, so its visible top is where that padding ends.
    const top = view.top + (scroll === document.scrollingElement ? 0 : parseFloat(getComputedStyle(scroll).paddingTop) || 0)
    if (at.y < top + edge) scroll.scrollTop -= Math.ceil((top + edge - at.y) / 6)
    else if (at.y > view.bottom - edge) scroll.scrollTop += Math.ceil((at.y - view.bottom + edge) / 6)
    ghost!.style.translate = `${at.x - start.x}px ${at.y - start.y}px`
    hover(target())
    frame = requestAnimationFrame(tick)
  }

  const move = (e: PointerEvent) => {
    at.x = e.clientX
    at.y = e.clientY
    if (!ghost && Math.hypot(at.x - start.x, at.y - start.y) > 4) lift()
  }

  const end = (drop: boolean) => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', cancel)
    window.removeEventListener('keydown', key)
    if (!ghost) return
    cancelAnimationFrame(frame)
    const zone = drop ? target() : null
    hover(null)
    document.body.classList.remove('lifting')
    // Letting go after a drag shouldn't also open the course.
    const swallow = (e: Event) => { e.stopPropagation(); e.preventDefault() }
    window.addEventListener('click', swallow, true)
    window.setTimeout(() => window.removeEventListener('click', swallow, true))
    if (zone) zones.get(zone)?.(code)
    settle(ghost, source, code)
  }
  const up = () => end(true)
  const cancel = () => end(false)
  const key = (e: KeyboardEvent) => { if (e.key === 'Escape') end(false) }

  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', cancel)
  window.addEventListener('keydown', key)
}

/** Glides the copy into wherever the course is now: its new term, or back where it came from. */
function settle(ghost: HTMLElement, source: HTMLElement, code: string) {
  // Two frames, so React has drawn the move first.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const landed = document.querySelector<HTMLElement>(`[data-course="${code}"]`)
    if (source !== landed) source.removeAttribute('data-lifted')
    landed?.setAttribute('data-lifted', 'landing')
    const done = () => { ghost.remove(); landed?.removeAttribute('data-lifted') }
    const to = landed?.getBoundingClientRect()
    if (!to?.height || still()) return done()
    const left = parseFloat(ghost.style.left)
    const top = parseFloat(ghost.style.top)
    ghost.animate(
      [{ translate: ghost.style.translate || '0px 0px', scale: '1.02' }, { translate: `${to.left - left}px ${to.top - top}px`, scale: '1' }],
      { duration: 240, easing: EASE, fill: 'forwards' },
    ).finished.then(done, done)
  }))
}
