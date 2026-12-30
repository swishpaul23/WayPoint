import { useSearchParams } from 'react-router-dom'

/** The open course lives in the URL, so Back closes it and a card can be linked to. */
export function useCourse() {
  const [params, setParams] = useSearchParams()
  const set = (change: (p: URLSearchParams) => void, replace = false) =>
    setParams((p) => { const next = new URLSearchParams(p); change(next); return next }, { replace, preventScrollReset: true })
  return {
    code: params.get('course'),
    requisites: params.get('requisites') === '1',
    open: (code: string) => set((p) => { p.set('course', code); p.delete('requisites') }),
    showRequisites: (on: boolean) => set((p) => (on ? p.set('requisites', '1') : p.delete('requisites')), true),
    close: () => set((p) => { p.delete('course'); p.delete('requisites') }, true),
  }
}
