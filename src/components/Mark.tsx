export function Mark({ className = 'h-9 w-9', alt = '' }: { className?: string; alt?: string }) {
  return (
    <img
      src="/logo.webp"
      alt={alt}
      width={128}
      height={128}
      draggable={false}
      className={`rounded-full object-cover shadow-sm ring-1 ring-line/70 ${className}`}
    />
  )
}
