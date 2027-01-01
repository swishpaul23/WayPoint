import type { PointerEvent as ReactPointerEvent } from 'react'
import { flushSync } from 'react-dom'

/**
 * Dragging for the plan. A copy follows the pointer, the row's old place closes, and a gap opens wherever it would land.
 * Mouse and pen lift after a few pixels. Touch lifts after a short hold, so a swipe still scrolls.
 *
 * Expects `[data-list]` inside each drop zone, with `[data-item]` rows as its children.
 */

const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)'
const HOLD = 260
const OPEN_AFTER = 450

export type Zone = {
  /** `order` is everything in the list afterwards, the dropped item included. False when it can't go there. */
  drop: (id: string, order: string[]) => boolean
  accepts?: (id: string) => boolean
  /** Opens a folded term when something is held over it. */
  open?: () => void
}
const zones = new WeakMap<Element, Zone>()

/** A ref that marks an element as somewhere a course can land. */
export const dropZone = (zone: Zone) => (el: HTMLElement | null) => {
  if (!el) return
  zones.set(el, zone)
  el.setAttribute('data-drop', '')
  return () => { zones.delete(el) }
}

export const liftable = (id: string) => ({
  'data-item': id,
  onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button === 0 && e.isPrimary && !(e.target as Element).closest('[data-nodrag]')) press(id, e.currentTarget, e.nativeEvent)
  },
})

const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
const itemsIn = (list: Element) => [...list.children].filter((el): el is HTMLElement => el instanceof HTMLElement && el.hasAttribute('data-item'))

function scroller(el: Element): Element {
  for (let p = el.parentElement; p; p = p.parentElement)
    if (p.scrollHeight > p.clientHeight && /auto|scroll/.test(getComputedStyle(p).overflowY)) return p
  return document.scrollingElement!
}

/** Where a gap is open: in front of a row, or at the end of a list. */
type Gap = { list: HTMLElement; before: HTMLElement | null }

function press(id: string, source: HTMLElement, down: PointerEvent) {
  const touch = down.pointerType === 'touch'
  const start = { x: down.clientX, y: down.clientY }
  const at = { ...start }
  const scroll = scroller(source)
  let box = source.getBoundingClientRect()
  let ghost: HTMLElement | null = null
  let home: Gap | null = null
  let gap: Gap | null = null
  let over: Element | null = null
  let frame = 0
  let waiting: number | undefined

  const setGap = (next: Gap | null) => {
    if (next?.list === gap?.list && next?.before === gap?.before) return
    if (gap) (gap.before ?? gap.list).removeAttribute('data-gap')
    if (next) (next.before ?? next.list).setAttribute('data-gap', next.before ? 'before' : 'end')
    gap = next
  }

  const hover = (next: Element | null) => {
    if (next === over) return
    window.clearTimeout(waiting)
    over?.removeAttribute('data-over')
    over = next
    if (!next) return
    const zone = zones.get(next)
    const ok = zone?.accepts?.(id) ?? true
    next.setAttribute('data-over', ok ? 'true' : 'no')
    if (ok && zone?.open) waiting = window.setTimeout(zone.open, OPEN_AFTER)
  }

  /** The row whose middle is just below the middle of the copy. Rows move out of the way, so this settles by itself. */
  const landing = (zone: Element): Gap | null => {
    const list = zone.querySelector<HTMLElement>('[data-list]')
    if (!list || list.closest('[inert]')) return null
    const middle = box.top + box.height / 2 + at.y - start.y
    const before = itemsIn(list).find((el) => { if (el === source) return false; const r = el.getBoundingClientRect(); return r.top + r.height / 2 > middle }) ?? null
    return { list, before }
  }

  const lift = () => {
    const list = source.closest<HTMLElement>('[data-list]')
    if (!list) return
    box = source.getBoundingClientRect()
    ghost = source.cloneNode(true) as HTMLElement
    ghost.removeAttribute('data-item')
    ghost.classList.add('lifted')
    ghost.setAttribute('aria-hidden', 'true')
    Object.assign(ghost.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px` })
    document.body.append(ghost)
    document.body.style.setProperty('--gap', `${box.height}px`)
    source.setAttribute('data-lifted', '')
    const all = itemsIn(list)
    home = { list, before: all[all.indexOf(source) + 1] ?? null }
    setGap(home)
    // The row's own place and the gap swap in one step. Only what happens after this should slide.
    void source.offsetHeight
    document.body.classList.add('lifting')
    window.getSelection()?.removeAllRanges()
    // Pressing a title focuses it, and its focus ring would show around the row's text.
    if (source.contains(document.activeElement)) (document.activeElement as HTMLElement).blur()
    if (touch) navigator.vibrate?.(8)
    tick()
  }

  // Keeps the copy under the pointer, and scrolls when it nears the top or bottom.
  const tick = () => {
    const page = scroll === document.scrollingElement
    const view = page ? { top: 0, bottom: window.innerHeight } : scroll.getBoundingClientRect()
    const edge = 72
    // The page runs beneath the header, so its visible top is where that padding ends.
    const top = view.top + (page ? 0 : parseFloat(getComputedStyle(scroll).paddingTop) || 0)
    if (at.y < top + edge) scroll.scrollTop -= Math.ceil((top + edge - at.y) / 6)
    else if (at.y > view.bottom - edge) scroll.scrollTop += Math.ceil((at.y - view.bottom + edge) / 6)
    ghost!.style.translate = `${at.x - start.x}px ${at.y - start.y}px`
    hover(document.elementFromPoint(at.x, at.y)?.closest('[data-drop]') ?? null)
    // With nowhere to land yet, like a folded term, the old place stays open so the page doesn't shift under the pointer.
    setGap((over?.getAttribute('data-over') === 'true' ? landing(over) : null) ?? home)
    frame = requestAnimationFrame(tick)
  }

  const move = (e: PointerEvent) => {
    if (e.pointerId !== down.pointerId) return
    at.x = e.clientX
    at.y = e.clientY
    if (ghost || Math.hypot(at.x - start.x, at.y - start.y) <= (touch ? 10 : 4)) return
    if (touch) end(false) // a swipe, so let the page scroll
    else lift()
  }

  /** Puts every row back where the page has it, without sliding. */
  const clear = () => {
    document.body.classList.remove('lifting')
    setGap(null)
    source.removeAttribute('data-lifted')
  }

  const end = (drop: boolean) => {
    window.clearTimeout(timer)
    window.clearTimeout(waiting)
    for (const [name, fn] of listeners) window.removeEventListener(name, fn as EventListener)
    if (!ghost) return
    cancelAnimationFrame(frame)
    const target = drop ? over : null
    const spot = gap
    hover(null)
    // Letting go after a drag shouldn't also open the course.
    const swallow = (e: Event) => { e.stopPropagation(); e.preventDefault() }
    window.addEventListener('click', swallow, true)
    window.setTimeout(() => window.removeEventListener('click', swallow, true))

    let moved = false
    if (target) {
      const list = spot?.list ?? target.querySelector('[data-list]')
      const order = (list ? itemsIn(list) : []).filter((el) => el !== source).map((el) => el.dataset.item!)
      const before = spot?.before?.dataset.item
      order.splice(before ? order.indexOf(before) : order.length, 0, id)
      // React draws the move now, so the gap and the real row swap in the same frame.
      flushSync(() => { moved = zones.get(target)?.drop(id, order) ?? false })
    }
    if (moved) {
      clear()
      settle(ghost, id)
    } else {
      setGap(home)
      glide(ghost, '0px 0px', clear)
    }
  }
  const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); end(false) } }
  const hold = (e: TouchEvent) => { if (ghost) e.preventDefault() }
  const menu = (e: Event) => { if (touch) e.preventDefault() }
  const listeners = [
    ['pointermove', move], ['pointerup', (e: PointerEvent) => { if (e.pointerId === down.pointerId) end(true) }], ['pointercancel', () => end(false)],
    ['keydown', key], ['contextmenu', menu],
  ] as [string, (e: never) => void][]
  for (const [name, fn] of listeners) window.addEventListener(name, fn as EventListener)
  // Once lifted, a finger moves the course and not the page. That only works on a listener that isn't passive.
  if (touch) {
    source.addEventListener('touchmove', hold, { passive: false })
    source.addEventListener('touchend', () => source.removeEventListener('touchmove', hold), { once: true })
  }
  const timer = touch ? window.setTimeout(lift, HOLD) : undefined
}

function glide(ghost: HTMLElement, to: string, then: () => void) {
  const done = () => { then(); ghost.remove() }
  if (still()) return done()
  ghost.animate([{ translate: ghost.style.translate || '0px 0px', scale: '1.02' }, { translate: to, scale: '1' }], { duration: 220, easing: EASE, fill: 'forwards' }).finished.then(done, done)
}

/** Glides the copy into the row it has become. */
function settle(ghost: HTMLElement, id: string) {
  const landed = document.querySelector<HTMLElement>(`[data-item="${CSS.escape(id)}"]`)
  const to = landed?.getBoundingClientRect()
  if (!landed || !to?.height) return ghost.remove()
  landed.setAttribute('data-landing', '')
  glide(ghost, `${to.left - parseFloat(ghost.style.left)}px ${to.top - parseFloat(ghost.style.top)}px`, () => landed.removeAttribute('data-landing'))
}
