import { Suspense } from 'react'
import { redirect } from 'next/navigation'
import NadiDashboard from '@/components/nadi-dashboard'
import { getDailyNotes } from '@/app/actions/notes'
import { initialReportDate } from '@/lib/nadi-constants'
import { auth } from '@/lib/auth/server'

async function ProtectedDashboard() {
  const { data: session } = await auth.getSession()
  if (!session?.user) redirect('/sign-in')

  const notes = await getDailyNotes(initialReportDate)

  return (
    <NadiDashboard
      initialNotes={notes.notes}
      initialNotesUpdatedAt={notes.updatedAt}
      userName={session.user.name || 'NADI user'}
      userEmail={session.user.email}
    />
  )
}

export default function Page() {
  return (
    <Suspense fallback={<div className="page-loading" role="status">Loading NADI Portal…</div>}>
      <ProtectedDashboard />
    </Suspense>
  )
}
