import { useEffect, type RefObject } from 'react'

const REACH = 56
const PULL = 0.22
const MOST = { x: 9, y: 6 }
const clamp = (n: number, most: number) => Math.max(-most, Math.min(most, n))

/** Leans an element toward the mouse when it's close, and lets it settle back after. Mouse and trackpad only. */
export function useMagnet(target: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = target.current
    if (!el || !window.matchMedia('(hover: hover) and (pointer: fine)').matches || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let frame = 0
    let at = { x: 0, y: 0 }
    const lean = (x: number, y: number) => {
      at = { x, y }
      el.style.setProperty('--mx', `${x.toFixed(2)}px`)
      el.style.setProperty('--my', `${y.toFixed(2)}px`)
    }
    const move = (e: PointerEvent) => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        // Measured from where it rests, or it would chase its own movement.
        const box = el.getBoundingClientRect()
        const shifted = new DOMMatrix(getComputedStyle(el).transform)
        const [x, y] = [e.clientX - (box.left - shifted.e + box.width / 2), e.clientY - (box.top - shifted.f + box.height / 2)]
        const near = Math.abs(x) < box.width / 2 + REACH && Math.abs(y) < box.height / 2 + REACH
        el.toggleAttribute('data-near', near)
        lean(near ? clamp(x * PULL, MOST.x) : 0, near ? clamp(y * PULL, MOST.y) : 0)
      })
    }
    const leave = () => { if (at.x || at.y) lean(0, 0); el.removeAttribute('data-near') }
    window.addEventListener('pointermove', move)
    document.documentElement.addEventListener('pointerleave', leave)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('pointermove', move)
      document.documentElement.removeEventListener('pointerleave', leave)
    }
  }, [target])
}
