/** Stroke icons of the organizer dashboard. Decorative: always `aria-hidden`. */
const PATHS = {
  clock: 'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  chat: 'M4 5h16v11H9l-5 4V5Z',
  calendar: 'M5 5h14v15H5V5ZM5 10h14M9 3v4M15 3v4',
  list: 'M5 7h14M5 12h14M5 17h14',
  check: 'M5 12l4 4 10-10',
  doc: 'M7 3h7l4 4v14H7V3ZM14 3v4h4',
  megaphone: 'M4 10v4h3l8 4V6L7 10H4Z',
  users: 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM3 19a6 6 0 0 1 12 0M17 8a3 3 0 0 1 0 5M18 19a5 5 0 0 0-2-4',
  layers: 'M12 4l9 5-9 5-9-5 9-5ZM3 14l9 5 9-5',
  puzzle:
    'M10 4a2 2 0 1 1 4 0v2h4v4h-2a2 2 0 1 0 0 4h2v4h-4v-2a2 2 0 1 0-4 0v2H6v-4h2a2 2 0 1 0 0-4H6V6h4V4Z',
  bell: 'M6 16v-5a6 6 0 1 1 12 0v5l2 2H4l2-2ZM10 20a2 2 0 0 0 4 0',
  menu: 'M4 7h16M4 12h16M4 17h16',
  close: 'M6 6l12 12M18 6 6 18',
  chevronDown: 'm6 9 6 6 6-6',
  panel: 'M4 5h16v14H4V5ZM15 5v14',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM20 20l-4-4',
  collapse: 'M4 5h16v14H4V5ZM9 5v14M16 10l-2 2 2 2',
  expand: 'M4 5h16v14H4V5ZM9 5v14M13 10l2 2-2 2',
  external: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
  warning: 'M12 4 2.5 20h19L12 4ZM12 10v4M12 17h.01',
} as const

export type DashboardIconName = keyof typeof PATHS

export default function DashboardIcon({ name, className = 'size-4' }: { name: DashboardIconName; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={`${className} shrink-0`}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={PATHS[name]} />
    </svg>
  )
}
