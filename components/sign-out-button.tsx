'use client'

import { useState } from 'react'
import { LogOut } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { authClient } from '@/lib/auth/client'

export default function SignOutButton() {
  const router = useRouter()
  const [pending, setPending] = useState(false)

  async function handleSignOut() {
    setPending(true)
    try {
      await authClient.signOut()
      router.replace('/sign-in')
      router.refresh()
    } catch {
      setPending(false)
    }
  }

  return (
    <button className="sign-out-button" type="button" onClick={handleSignOut} disabled={pending} aria-label="Sign out" title="Sign out">
      <LogOut aria-hidden="true" size={15} />
    </button>
  )
}
