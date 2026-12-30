import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react'

const ToastContext = createContext<(text: string) => void>(() => {})
export const useToast = () => useContext(ToastContext)

export function ToastProvider({ children }: { children: ReactNode }) {
  const [text, setText] = useState('')
  const timer = useRef<number>(undefined)
  const show = useCallback((next: string) => {
    window.clearTimeout(timer.current)
    setText(next)
    timer.current = window.setTimeout(() => setText(''), 5000)
  }, [])
  return (
    <ToastContext value={show}>
      {children}
      <div className="toast" role="status" data-on={text !== ''}>{text}</div>
    </ToastContext>
  )
}
