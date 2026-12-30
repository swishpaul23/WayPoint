/** A course to place, and the areas that would take it, in calendar order. */
export type Item = {
  options: number[]
  /** Units it adds to an area: finished, and counting courses in progress or planned. */
  gain: (area: number) => { done: number; staged: number }
  /** Items with the same key are interchangeable, so only one order of them is tried. */
  key: string
}

export type Goal = {
  need: number
  /** With exactly these items, is the area finished, and will it be once current plans are done? */
  judge: (items: number[]) => { met: boolean; onTrack: boolean }
}

/** Compared left to right: areas finished, finished units, areas on track, units on track. */
type Score = [number, number, number, number]
const compare = (a: Score, b: Score) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || a[3] - b[3]

/** Most steps to search for one group of areas that share courses. */
const STEPS = 6000

/**
 * Finds the split that finishes the most areas, not the first that fits. Equal splits follow calendar order.
 * Areas in `unsure` belong to a group too tangled to try every split. What it did find there is still a real split.
 */
export function place(items: Item[], goals: Goal[]): { chosen: number[]; unsure: Set<number> } {
  const chosen = items.map((i) => i.options[0]!)
  const unsure = new Set<number>()
  for (const group of groups(items, goals.length)) {
    const free = group.items.filter((i) => items[i]!.options.length > 1)
    if (!free.length) continue
    // Fewest options first. Interchangeable items sit side by side.
    free.sort((a, b) => items[a]!.options.length - items[b]!.options.length || (items[a]!.key < items[b]!.key ? -1 : items[a]!.key > items[b]!.key ? 1 : a - b))
    const best = search(items, goals, group.areas, group.items.filter((i) => items[i]!.options.length === 1), free)
    best.picks.forEach((area, k) => { chosen[free[k]!] = area })
    if (!best.complete) group.areas.forEach((a) => unsure.add(a))
  }
  return { chosen, unsure }
}

/** Areas that share a course, directly or through other areas, have to be worked out together. */
function groups(items: Item[], areaCount: number): { areas: number[]; items: number[] }[] {
  const root = Array.from({ length: areaCount }, (_, i) => i)
  const find = (i: number): number => (root[i] === i ? i : (root[i] = find(root[i]!)))
  for (const { options } of items) for (const o of options) root[Math.max(find(o), find(options[0]!))] = Math.min(find(o), find(options[0]!))
  const out = new Map<number, { areas: number[]; items: number[] }>()
  root.forEach((_, i) => {
    const r = find(i)
    if (!out.has(r)) out.set(r, { areas: [], items: [] })
    out.get(r)!.areas.push(i)
  })
  items.forEach((item, i) => out.get(find(item.options[0]!))!.items.push(i))
  return [...out.values()]
}

function search(items: Item[], goals: Goal[], areas: number[], fixed: number[], free: number[]) {
  const held = new Map(areas.map((a) => [a, [] as number[]]))
  const done = new Map(areas.map((a) => [a, 0]))
  const staged = new Map(areas.map((a) => [a, 0]))
  const move = (item: number, area: number, by: 1 | -1) => {
    const g = items[item]!.gain(area)
    done.set(area, done.get(area)! + by * g.done)
    staged.set(area, staged.get(area)! + by * g.staged)
    if (by === 1) held.get(area)!.push(item)
    else held.get(area)!.pop()
  }
  for (const i of fixed) move(i, items[i]!.options[0]!, 1)

  // What the items from position k on could still add to each area.
  const ahead = Array.from({ length: free.length + 1 }, () => new Map<number, { done: number; staged: number }>())
  for (let k = free.length - 1; k >= 0; k--) {
    for (const a of areas) ahead[k]!.set(a, { ...(ahead[k + 1]!.get(a) ?? { done: 0, staged: 0 }) })
    for (const a of items[free[k]!]!.options) {
      const g = items[free[k]!]!.gain(a)
      ahead[k]!.get(a)!.done += g.done
      ahead[k]!.get(a)!.staged += g.staged
    }
  }

  const ceiling = (k: number): Score => {
    const s: Score = [0, 0, 0, 0]
    for (const a of areas) {
      const { need } = goals[a]!
      const more = ahead[k]!.get(a)
      const d = done.get(a)! + (more?.done ?? 0)
      const t = staged.get(a)! + (more?.staged ?? 0)
      if (d >= need) s[0]++
      if (t >= need) s[2]++
      s[1] += Math.min(need, d)
      s[3] += Math.min(need, t)
    }
    return s
  }
  const score = (): Score => {
    const s: Score = [0, 0, 0, 0]
    for (const a of areas) {
      const { need, judge } = goals[a]!
      const { met, onTrack } = judge(held.get(a)!)
      if (met) s[0]++
      if (onTrack) s[2]++
      s[1] += Math.min(need, done.get(a)!)
      s[3] += Math.min(need, staged.get(a)!)
    }
    return s
  }

  let best: { picks: number[]; score: Score } | undefined
  let steps = 0
  const picks: number[] = []
  const step = (k: number) => {
    // Always finish one split, then stop when out of steps.
    if (best && ++steps > STEPS) return
    if (best && compare(ceiling(k), best.score) <= 0) return
    if (k === free.length) {
      const s = score()
      if (!best || compare(s, best.score) > 0) best = { picks: [...picks], score: s }
      return
    }
    const item = items[free[k]!]!
    const before = k > 0 && items[free[k - 1]!]!.key === item.key ? item.options.indexOf(picks[k - 1]!) : 0
    const open = item.options.slice(before)
    // Areas that still need units first, so good splits turn up early.
    const order = [...open.filter((a) => done.get(a)! < goals[a]!.need), ...open.filter((a) => done.get(a)! >= goals[a]!.need)]
    for (const a of order) {
      move(free[k]!, a, 1)
      picks.push(a)
      step(k + 1)
      picks.pop()
      move(free[k]!, a, -1)
    }
  }
  step(0)
  return { picks: best!.picks, complete: steps <= STEPS }
}
