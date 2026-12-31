import { useEffect, type RefObject } from 'react'

export const STRETCH = 84
const SETTLE = 90

/** How far the page moves for a pull of `raw` pixels: easy at first, then stiffer, and never past STRETCH. */
export const bandOffset = (raw: number): number => Math.sign(raw) * STRETCH * (1 - 1 / ((Math.abs(raw) * 0.55) / STRETCH + 1))

/** Stretches `ref` when its page is scrolled past the top or bottom, then lets it spring back. */
export function useRubberBand(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current
    const main = el?.closest('main')
    if (!el || !main || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let raw = 0
    let held = false
    let touchY = 0
    let frame = 0
    let last = 0

    const draw = (now: number) => {
      if (!held) raw *= Math.exp(-Math.min(now - last, 50) / SETTLE)
      last = now
      if (Math.abs(raw) < 0.5) raw = 0
      el.style.translate = raw ? `0 ${bandOffset(raw).toFixed(2)}px` : ''
      frame = raw ? requestAnimationFrame(draw) : 0
    }
    /** `down` is how far the page was asked to scroll. Anything the page can still scroll is left to the browser. */
    const pull = (down: number) => {
      const atEdge = down < 0 ? main.scrollTop <= 0 : main.scrollTop + main.clientHeight >= main.scrollHeight - 1
      if (!atEdge && raw === 0) return
      const next = raw - down
      raw = !atEdge && next * raw < 0 ? 0 : next
      if (!frame) { last = performance.now(); frame = requestAnimationFrame(draw) }
    }
    /** Menus scroll on their own. */
    const inMenu = (e: Event) => (e.target as Element).closest('.menu, .help') !== null

    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || inMenu(e) || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return
      const px = e.deltaY * (e.deltaMode === 1 ? 16 : 1)
      pull(Math.max(-60, Math.min(60, px)))
    }
    const onStart = (e: TouchEvent) => { held = e.touches.length === 1 && !inMenu(e); touchY = e.touches[0]!.clientY }
    const onMove = (e: TouchEvent) => {
      if (!held) return
      const y = e.touches[0]!.clientY
      pull(touchY - y)
      touchY = y
    }
    const onEnd = () => { held = false }

    const on = { passive: true }
    main.addEventListener('wheel', onWheel, on)
    main.addEventListener('touchstart', onStart, on)
    main.addEventListener('touchmove', onMove, on)
    main.addEventListener('touchend', onEnd, on)
    main.addEventListener('touchcancel', onEnd, on)
    return () => {
      cancelAnimationFrame(frame)
      main.removeEventListener('wheel', onWheel)
      main.removeEventListener('touchstart', onStart)
      main.removeEventListener('touchmove', onMove)
      main.removeEventListener('touchend', onEnd)
      main.removeEventListener('touchcancel', onEnd)
    }
  }, [ref])
}
