import { useEffect, useState } from 'react'
import { cx, initials } from '../lib/format'

const sizes = {
  sm: 'h-8 w-8 text-xs',
  md: 'h-10 w-10 text-sm',
  lg: 'h-20 w-20 text-2xl',
}

export function Avatar({
  name,
  color,
  src,
  size = 'md',
  className,
}: {
  name: string
  color: string
  src?: string | null
  size?: keyof typeof sizes
  className?: string
}) {
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    setFailed(false)
  }, [src])

  const safeSrc = safeAvatarSrc(src)

  if (safeSrc && !failed) {
    return (
      <img
        src={safeSrc}
        alt=""
        className={cx('inline-block shrink-0 rounded-full object-cover', sizes[size], className)}
        onError={() => setFailed(true)}
      />
    )
  }

  return (
    <span
      className={cx('inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white', sizes[size], className)}
      style={{ backgroundColor: color }}
      aria-hidden="true"
    >
      {initials(name)}
    </span>
  )
}

function safeAvatarSrc(src?: string | null): string | null {
  if (!src) return null
  if (src.startsWith('data:image/')) return src
  if (src.startsWith('https://')) return src
  return null
}
