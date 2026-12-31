import { Bell } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useData } from '../context/DataContext'

export function NotificationBell() {
  const data = useData()
  const unread = data.notifications.filter((item) => !item.readAt).length
  return (
    <Link
      to="/notifications"
      className="relative grid h-10 w-10 place-items-center rounded-full hover:bg-ink/5"
      aria-label={unread > 0 ? `${unread} unread notifications` : 'Notifications'}
      data-testid="notification-bell"
    >
      <Bell size={20} />
      {unread > 0 ? (
        <span className="absolute right-1 top-1 inline-flex min-h-4 min-w-4 items-center justify-center rounded-full bg-ember px-1 text-[10px] font-semibold leading-none text-white">
          {unread > 9 ? '9+' : unread}
        </span>
      ) : null}
    </Link>
  )
}
