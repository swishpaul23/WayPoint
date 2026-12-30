import type { CSSProperties } from 'react'

type Props<T> = { options: readonly (readonly [T, string])[]; value: T; onChange: (value: T) => void; className?: string; label?: string; labelledBy?: string }

/** Tabs with one pill that slides to whichever you tap. */
export function Glide<T extends string | number>({ options, value, onChange, className = '', label, labelledBy }: Props<T>) {
  const at = options.findIndex(([id]) => id === value)
  return (
    <div className={`glide ${className}`} role="group" aria-label={label} aria-labelledby={labelledBy} style={{ '--at': Math.max(0, at), '--count': options.length } as CSSProperties}>
      <i />
      {options.map(([id, text]) => <button type="button" key={id} aria-pressed={id === value} onClick={() => onChange(id)}>{text}</button>)}
    </div>
  )
}
