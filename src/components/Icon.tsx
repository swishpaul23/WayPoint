import type { ReactNode } from 'react'

const PATHS = {
  compass: <><circle cx="12" cy="12" r="9" /><path d="M15 9l-2 4-4 2 2-4z" /></>,
  overview: <><rect x="3" y="3" width="7" height="7" /><rect x="14" y="3" width="7" height="7" /><rect x="3" y="14" width="7" height="7" /><rect x="14" y="14" width="7" height="7" /></>,
  plan: <><circle cx="6" cy="6" r="2.5" /><circle cx="18" cy="18" r="2.5" /><path d="M9 6h9v6H6v6h9" /></>,
  graph: <><circle cx="12" cy="5" r="2.5" /><circle cx="6" cy="19" r="2.5" /><circle cx="18" cy="19" r="2.5" /><path d="M10.8 7.3L7.2 16.7M13.2 7.3l3.6 9.4" /></>,
  book: <path d="M3 5h6a3 3 0 013 3v12a3 3 0 00-3-2H3zM21 5h-6a3 3 0 00-3 3v12a3 3 0 013-2h6z" />,
  chat: <><path d="M21 12a8 8 0 01-12 7l-5 2 2-5a8 8 0 1115-4z" /><path d="M9 12h6" /></>,
  collapse: <path d="M11 6l-6 6 6 6M19 6l-6 6 6 6" />,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 20c0-4 3.6-6 8-6s8 2 8 6" /></>,
  arrow: <path d="M5 12h14M13 6l6 6-6 6" />,
  back: <path d="M19 12H5M11 6l-6 6 6 6" />,
  chevron: <path d="M6 9l6 6 6-6" />,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></>,
  search: <><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" /></>,
  filter: <path d="M4 7h16M7 12h10M10 17h4" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  warn: <><path d="M12 4l9 16H3z" /><path d="M12 10v4M12 17v.01" /></>,
  grip: <path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01" />,
  spark: <path d="M12 4l1.8 5.2L19 11l-5.2 1.8L12 18l-1.8-5.2L5 11l5.2-1.8zM19 4v3M20.5 5.5h-3" />,
  star: <path d="M12 4l2.5 5.2 5.5.7-4 3.9 1 5.6-5-2.8-5 2.8 1-5.6-4-3.9 5.5-.7z" />,
  upload: <path d="M12 16V4M7 9l5-5 5 5M4 20h16" />,
  edit: <path d="M4 20l1-4L16 5l3 3L8 19z" />,
  list: <path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01" />,
} satisfies Record<string, ReactNode>

export type IconName = keyof typeof PATHS

export const Icon = ({ name, size = 16 }: { name: IconName; size?: number }) => (
  <svg className="icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">{PATHS[name]}</svg>
)
