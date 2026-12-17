import { Suspense } from 'react'
import NadiDashboard from '@/components/nadi-dashboard'
import { getDailyNotes } from '@/app/actions/notes'
import { getExcelImportData } from '@/app/actions/excel-imports'
import { initialReportDate } from '@/lib/nadi-constants'

async function PublicDashboard() {
  const [notes, importData] = await Promise.all([
    getDailyNotes(initialReportDate),
    getExcelImportData(),
  ])

  return (
    <NadiDashboard
      initialReports={importData.reports}
      initialImports={importData.files}
      initialNotes={notes.notes}
      initialNotesUpdatedAt={notes.updatedAt}
    />
  )
}

export default function Page() {
  return (
    <Suspense fallback={<div className="page-loading" role="status">Loading NADI Portal…</div>}>
      <PublicDashboard />
    </Suspense>
  )
}
