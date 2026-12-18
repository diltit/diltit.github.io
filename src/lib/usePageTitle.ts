import { useEffect } from 'react'

export function usePageTitle(title?: string) {
  useEffect(() => {
    document.title = title ? `${title} · Did I Like That?` : 'Did I Like That?'
    return () => {
      document.title = 'Did I Like That?'
    }
  }, [title])
}
