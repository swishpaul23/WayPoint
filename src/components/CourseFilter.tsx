import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { countFilters, DIVISIONS, LABELS, levelChoices, LEVELS, NO_FILTERS, SEASONS, type Filters, type Season } from '../data/filters'
import { termName } from '../engine/terms'
import type { Filter, TermId } from '../engine/types'
import { Icon } from './Icon'

type Props = { value: Filters; onChange: (f: Filters) => void; count: number; newest?: TermId; open: Filter[] | null }

const flip = <T extends string>(list: T[], items: T[], order: readonly T[]) => {
  const all = items.every((x) => list.includes(x))
  return order.filter((x) => (items.includes(x) ? !all : list.includes(x)))
}

const Chip = ({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) =>
  <button type="button" className="choice" aria-pressed={on} onClick={onClick}>{on && <Icon name="check" size={13} />}{children}</button>

export function CourseFilter({ value: f, onChange, count, newest, open }: Props) {
  const [shown, setShown] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const id = useId()
  const active = countFilters(f)
  useEffect(() => {
    if (!shown) return
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setShown(false) }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [shown])
  const close = () => { setShown(false); button.current?.focus() }
  const seasons = SEASONS.map(([s]) => s)
  const needs = (label: string) => open?.some((o) => o.designations?.includes(label))
  const published = newest && SEASONS.find(([s]) => s === newest.at(-1))?.[1]

  return (
    <div className="filter" ref={box} onKeyDown={(e) => { if (e.key === 'Escape' && shown) { e.stopPropagation(); close() } }}>
      <button type="button" ref={button} className="filter-btn" aria-expanded={shown} aria-controls={id} onClick={() => setShown(!shown)}>
        <Icon name="filter" />Filter{active > 0 && <span className="badge">{active}<span className="sr-only"> on</span></span>}
      </button>
      {shown && (
        <section className="filter-panel" id={id} aria-label="Filter courses">
          {newest && (
            <fieldset><legend>When it runs</legend>
              <div className="choices">{SEASONS.map(([s, name]) => <Chip key={s} on={f.seasons.includes(s)} onClick={() => onChange({ ...f, seasons: flip<Season>(f.seasons, [s], seasons) })}>{name}</Chip>)}</div>
              <p className="small">{published} is SFU’s {termName(newest)} list. The others ran in at least two of the last three years, so check before you count on one.</p>
            </fieldset>
          )}
          <fieldset><legend>Level</legend>
            <div className="choices">{DIVISIONS.map(([name, levels]) => <Chip key={name} on={levels.every((l) => f.levels.includes(l))} onClick={() => onChange({ ...f, levels: flip(f.levels, levels, LEVELS) })}>{name}</Chip>)}</div>
            <div className="choices">{LEVELS.map((l) => <Chip key={l} on={f.levels.includes(l)} onClick={() => onChange({ ...f, levels: flip<string>(f.levels, [l], LEVELS) })}>{l}00</Chip>)}</div>
          </fieldset>
          <fieldset className="wqb"><legend>WQB requirement it fills</legend>
            <div className="choices">{LABELS.map(([l, name]) => <Chip key={l} on={f.labels.includes(l)} onClick={() => onChange({ ...f, labels: flip(f.labels, [l], LABELS.map(([x]) => x)) })}>{name}<span className="tag">{l}</span></Chip>)}</div>
            {open === null ? <p className="small"><Link className="text-link" to="/app/profile">Choose your program</Link> to see which ones you still need.</p>
              : open.length === 0 ? <p className="small">Your finished and planned courses cover these. Check Requirement areas for details.</p>
              : (
                <div className="row between gap-12 need">
                  <div id={`${id}-need`}>Only what I still need<small>{LABELS.filter(([l]) => needs(l)).map(([, name]) => name).join(', ')}</small></div>
                  <button type="button" role="switch" className="switch" aria-labelledby={`${id}-need`} aria-checked={f.needed} onClick={() => onChange({ ...f, needed: !f.needed })}><i /></button>
                </div>
              )}
          </fieldset>
          <div className="row between filter-foot">
            <button type="button" className="link" disabled={!active} onClick={() => onChange(NO_FILTERS)}>Clear all</button>
            <button type="button" className="btn" onClick={close}>{active ? `Show ${count.toLocaleString('en-CA')} ${count === 1 ? 'course' : 'courses'}` : 'Done'}</button>
          </div>
        </section>
      )}
    </div>
  )
}

/** What's switched on, as chips that take themselves off. */
export function ActiveFilters({ value: f, onChange }: Pick<Props, 'value' | 'onChange'>) {
  const chips: [string, Filters][] = [
    ...(f.needed ? [['Still need', { ...f, needed: false }] as [string, Filters]] : []),
    ...SEASONS.filter(([s]) => f.seasons.includes(s)).map(([s, name]): [string, Filters] => [name, { ...f, seasons: f.seasons.filter((x) => x !== s) }]),
    ...LABELS.filter(([l]) => f.labels.includes(l)).map(([l, name]): [string, Filters] => [name, { ...f, labels: f.labels.filter((x) => x !== l) }]),
    ...levelChoices(f.levels).map(([name, off]): [string, Filters] => [name, { ...f, levels: f.levels.filter((l) => !off.includes(l)) }]),
  ]
  if (!chips.length) return null
  return (
    <div className="active-filters" role="group" aria-label="Filters on">
      {chips.map(([name, without]) => <button type="button" key={name} onClick={() => onChange(without)}><span className="sr-only">Remove </span>{name}<Icon name="close" size={11} /></button>)}
    </div>
  )
}
