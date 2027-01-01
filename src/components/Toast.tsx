import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react'

const ToastContext = createContext<(text: string, undo?: () => void) => void>(() => {})
export const useToast = () => useContext(ToastContext)

export function ToastProvider({ children }: { children: ReactNode }) {
  const [text, setText] = useState('')
  const [undo, setUndo] = useState<(() => void) | undefined>()
  const timer = useRef<number>(undefined)
  const show = useCallback((next: string, back?: () => void) => {
    window.clearTimeout(timer.current)
    setText(next)
    setUndo(() => back)
    timer.current = window.setTimeout(() => setText(''), back ? 8000 : 5000)
  }, [])
  return (
    <ToastContext value={show}>
      {children}
      <div className="toast" role="status" data-on={text !== ''}>{text}{undo && text && <button type="button" onClick={() => { undo(); window.clearTimeout(timer.current); setText('') }}>Undo</button>}</div>
    </ToastContext>
  )
}
