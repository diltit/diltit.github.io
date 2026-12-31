import { useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { invitePath, readPendingInvite } from '../lib/invites'

export function PendingInviteRedirect() {
  const { user, recoveringPassword } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()

  useEffect(() => {
    if (!user || recoveringPassword) return
    if (location.pathname.startsWith('/invite/')) return
    const token = readPendingInvite()
    if (!token) return
    navigate(invitePath(token), { replace: true })
  }, [user, recoveringPassword, location.pathname, navigate])

  return null
}
