export function Mark({ className = 'h-9 w-9' }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
      <rect width="48" height="48" rx="14" fill="#9E3F22" />
      <path d="M15 28.5h18" stroke="#FFF8F0" strokeWidth="2.4" strokeLinecap="round" />
      <path
        d="M16.5 28.5c1.1 5 4 7.2 7.5 7.2s6.4-2.2 7.5-7.2"
        fill="none"
        stroke="#FFF8F0"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <path
        d="M30.5 13.5c2.5 2.2 2.7 5.4.3 7.5-1.7 1.5-4 1.1-5.2-.4"
        fill="none"
        stroke="#FFF8F0"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <path d="M27.4 20.2 22.2 32" stroke="#FFF8F0" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  )
}
