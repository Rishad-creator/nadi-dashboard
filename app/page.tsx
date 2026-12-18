import { Suspense } from 'react'
import NadiDashboard from '@/components/nadi-dashboard'
import { getDailyNotes } from '@/app/actions/notes'
import { getExcelImportData } from '@/app/actions/excel-imports'
import { initialReportDate } from '@/lib/nadi-constants'

async function PublicDashboard() {
  const importData = await getExcelImportData()
  const latestReport = importData.latestReport ?? [...importData.reports].sort((a, b) => b.date.localeCompare(a.date))[0] ?? null
  const selectedDate = latestReport?.date ?? initialReportDate
  const notes = await getDailyNotes(selectedDate)

  return (
    <NadiDashboard
      initialReports={importData.reports}
      initialImports={importData.files}
      initialSelectedDate={selectedDate}
      initialCommodity={latestReport?.commodity || 'Global'}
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
