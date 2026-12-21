'use client'

import Image from 'next/image'
import { useEffect, useMemo, useRef, useState } from 'react'
import useSWR from 'swr'
import {
  Activity, ArrowDownToLine, ArrowUpFromLine, BadgeCheck, BarChart3,
  Bell, CalendarDays, Check, ChevronDown, CircleHelp, Clock3, FileSpreadsheet,
  FileText, LayoutDashboard, RefreshCw, ShieldCheck, Ship, Trash2, Upload, Users,
} from 'lucide-react'
import {
  Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer,
  XAxis, YAxis,
} from 'recharts'
import * as XLSX from 'xlsx'
import { getDailyNotes } from '@/app/actions/notes'
import { addExcelImport, deleteExcelImport, getExcelImportData } from '@/app/actions/excel-imports'
import {
  Popover, PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle, PopoverTrigger,
} from '@/components/ui/popover'
import type { ImportedExcelFile, ImportedReportRow } from '@/lib/report-imports'
import {
  ALL_COMMODITIES, getCommodityBreakdown, getCommodityOptions, getReportsForCommodity,
  toCommodityFilterValue, type ReportMetricKey,
} from '@/lib/report-aggregation'
import NotesEditor from '@/components/notes-editor'
import { initialReportDate, reportUpdateTimeLabel } from '@/lib/nadi-constants'

type Report = ImportedReportRow

const initialReport: Report = {
  date: initialReportDate, exportersRegistered: 298, exportersVerified: 156,
  exportersUnverified: 167, contracts: 103, ppjkRegistered: 26,
  ppjkVerified: 26, ppjkUnverified: 0, commodity: 'Global',
}

const fieldKeys: Record<string, keyof Report> = {
  date: 'date', reportdate: 'date', asof: 'date', tanggal: 'date',
  exportersregistered: 'exportersRegistered', registeredexporters: 'exportersRegistered',
  exportersverified: 'exportersVerified', verifiedexporters: 'exportersVerified',
  exportersunverified: 'exportersUnverified', unverifiedexporters: 'exportersUnverified',
  contracts: 'contracts', contractsuploaded: 'contracts', totalcontractsuploaded: 'contracts',
  ppjkregistered: 'ppjkRegistered', registeredppjk: 'ppjkRegistered',
  ppjkverified: 'ppjkVerified', verifiedppjk: 'ppjkVerified',
  ppjkunverified: 'ppjkUnverified', unverifiedppjk: 'ppjkUnverified',
  commodity: 'commodity', komoditas: 'commodity',
  time: 'time', jam: 'time', waktu: 'time', lastupdated: 'time', updatetime: 'time',
}

function normalizedHeader(value: unknown) {
  return String(value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
}

function excelDate(value: unknown): string {
  if (value instanceof Date && !Number.isNaN(value.valueOf())) return value.toISOString().slice(0, 10)
  if (typeof value === 'number') {
    const date = XLSX.SSF.parse_date_code(value)
    if (date) return `${date.y}-${String(date.m).padStart(2, '0')}-${String(date.d).padStart(2, '0')}`
  }
  const text = String(value ?? '').trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text
  const parsed = new Date(text)
  return Number.isNaN(parsed.valueOf()) ? '' : parsed.toISOString().slice(0, 10)
}

function excelTime(value: unknown): string {
  // SheetJS turns Excel date cells into UTC Dates. The report workbook stores
  // timestamps in UTC (e.g. 11:17Z, shown as 18:17 WIB in Excel), so convert
  // Date cells to WIB before the 06:00-17:00 slot logic reads them.
  if (value instanceof Date && !Number.isNaN(value.valueOf())) {
    const minutes = (value.getUTCHours() * 60 + value.getUTCMinutes() + 7 * 60) % (24 * 60)
    return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    const minutes = Math.round((((value % 1) + 1) % 1) * 24 * 60) % (24 * 60)
    return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
  }
  const match = String(value ?? '').trim().match(/^(\d{1,2})[:.](\d{2})(?:[:.]\d{2})?$/)
  if (!match) return ''
  const hours = Number(match[1])
  const minutes = Number(match[2])
  if (hours > 23 || minutes > 59) return ''
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
}

function isTimeCell(value: unknown): boolean {
  if (value instanceof Date) {
    return !Number.isNaN(value.valueOf()) && value.getUTCFullYear() < 1901
  }
  if (typeof value === 'number') return value > 0 && value < 1
  return excelTime(value) !== ''
}

function parseReportSheet(sheet: XLSX.WorkSheet): Report[] {
  const grid = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '', raw: true })
  const headerRowIndex = grid.findIndex((row) => row.some((cell) => normalizedHeader(cell) === 'date'))
  if (headerRowIndex === -1) return []

  const headerRow = grid[headerRowIndex]
  const columnCount = grid.slice(headerRowIndex).reduce((max, row) => Math.max(max, row.length), headerRow.length)
  const headerKeys: (keyof Report | undefined)[] = []

  for (let col = 0; col < columnCount; col++) {
    let key = fieldKeys[normalizedHeader(headerRow[col])]
    // Merged headers such as "Time" sit in the cell directly above the header row.
    for (let above = headerRowIndex - 1; above >= Math.max(0, headerRowIndex - 2) && !key; above--) {
      key = fieldKeys[normalizedHeader(grid[above]?.[col])]
    }
    headerKeys[col] = key
  }

  // Some workbooks leave the Time header blank and only fill the column with
  // clock values (06:00, 17:00), so recognise it from the cell contents.
  const dataRows = grid.slice(headerRowIndex + 1)
  for (let col = 0; col < columnCount; col++) {
    if (headerKeys[col]) continue
    const cells = dataRows.map((row) => row[col]).filter((cell) => cell !== '' && cell !== null && cell !== undefined)
    if (cells.length > 0 && cells.every(isTimeCell)) headerKeys[col] = 'time'
  }

  return dataRows.flatMap((row) => {
    const result: Partial<Report> = {}
    headerKeys.forEach((key, col) => {
      if (!key) return
      const value = row[col]
      if (key === 'date') result.date = excelDate(value)
      else if (key === 'commodity') result.commodity = String(value || 'Global').trim()
      else if (key === 'time') {
        const time = excelTime(value)
        if (time) result.time = time
      } else result[key] = Number(value || 0)
    })
    return result.date && [result.exportersRegistered, result.exportersVerified, result.exportersUnverified, result.contracts, result.ppjkRegistered, result.ppjkVerified, result.ppjkUnverified].every(Number.isFinite)
      ? [result as Report]
      : []
  })
}

function formatDate(date: string) {
  return new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' }).format(new Date(`${date}T12:00:00`))
}

function formatUpdateTime(time?: string) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time?.trim() ?? '')
  if (!match) return reportUpdateTimeLabel
  return `${match[1].padStart(2, '0')}.00 WIB`
}

function formatNumber(value: number) { return new Intl.NumberFormat('en-US').format(value) }

function formatShortDate(date: string) {
  return new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(`${date}T12:00:00`))
}

function downloadTemplate() {
  const instructions = [
    ['NADI PORTAL — DAILY REPORT TEMPLATE'],
    ['Isi satu baris per tanggal, komoditas, dan waktu update (Time, format 24 jam seperti 06:00 atau 17:00). Baris Global/All Commodities memakai baris terakhir (update terakhir) untuk seluruh nilai termasuk contracts_uploaded. Pada baris per komoditas, contracts_uploaded dijumlahkan dari update jam 06:00 sampai 17:00 sedangkan nilai lain mengikuti update terakhir. Impor terbaru menggantikan tanggal dan komoditas yang sama dari impor sebelumnya. Header harus dipertahankan; commodity dan Time opsional, tetapi kolom Time harus diberi header "Time" atau berisi jam saja.'],
    ['date', 'exporters_registered', 'exporters_verified', 'exporters_unverified', 'contracts_uploaded', 'ppjk_registered', 'ppjk_verified', 'ppjk_unverified', 'commodity', 'Time'],
    ['2026-12-17', 298, 156, 167, 103, 26, 26, 0, 'Global', '17:00'],
  ]
  const workbook = XLSX.utils.book_new()
  const sheet = XLSX.utils.aoa_to_sheet(instructions)
  sheet['!cols'] = [{ wch: 16 }, { wch: 23 }, { wch: 22 }, { wch: 24 }, { wch: 22 }, { wch: 18 }, { wch: 16 }, { wch: 18 }, { wch: 18 }, { wch: 10 }]
  XLSX.utils.book_append_sheet(workbook, sheet, 'Daily Report')
  XLSX.writeFile(workbook, 'NADI-daily-report-template.xlsx')
}

function MetricCard({ title, value, caption, icon: Icon, accent, progress, breakdown, reportDate }: {
  title: string
  value: number
  caption: string
  icon: typeof Users
  accent: string
  progress?: number
  breakdown: { commodity: string; value: number }[]
  reportDate: string
}) {
  return (
    <Popover>
      <PopoverTrigger render={<button type="button" className="metric-card" aria-label={`${title}: ${formatNumber(value)}. Show commodity breakdown`} />}>
        <span className="metric-top"><span className="metric-icon" style={{ color: accent }}><Icon size={18} /></span><span className="metric-caption">{caption}<ChevronDown className="metric-expand" /></span></span>
        <span className="metric-value">{formatNumber(value)}</span>
        <span className="metric-bottom"><span>{title}</span>{progress !== undefined && <span className="metric-progress">{progress}% verified</span>}</span>
        {progress !== undefined && <span className="progress-track"><span style={{ width: `${Math.min(progress, 100)}%` }} /></span>}
      </PopoverTrigger>
      <PopoverContent align="start" sideOffset={7} className="metric-popover">
        <PopoverHeader className="metric-popover-header">
          <PopoverTitle className="metric-popover-title">{title} by commodity</PopoverTitle>
          <PopoverDescription className="metric-popover-description">{formatDate(reportDate)}</PopoverDescription>
        </PopoverHeader>
        <div className="metric-popover-list" role="list" aria-label={`${title} by commodity`}>
          {breakdown.length > 0 ? breakdown.map((item) => (
            <div className="metric-popover-row" role="listitem" key={item.commodity}>
              <span>{item.commodity}</span><strong>{formatNumber(item.value)}</strong>
            </div>
          )) : <p className="metric-popover-empty">No commodity data for this report date.</p>}
        </div>
        <div className="metric-popover-total"><span>Total</span><strong>{formatNumber(value)}</strong></div>
      </PopoverContent>
    </Popover>
  )
}

type NadiDashboardProps = {
  initialReports: ImportedReportRow[]
  initialImports: ImportedExcelFile[]
  initialSelectedDate: string
  initialCommodity: string
  initialNotes: string[]
  initialNotesUpdatedAt: string | null
}

export default function NadiDashboard({ initialReports, initialImports, initialSelectedDate, initialCommodity, initialNotes, initialNotesUpdatedAt }: NadiDashboardProps) {
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null)
  const { data: importData, mutate: mutateImportData, error: importSyncError } = useSWR(
    'nadi-excel-import-data',
    getExcelImportData,
    {
      fallbackData: { reports: initialReports, latestReport: null, files: initialImports },
      refreshInterval: 5000,
      revalidateOnFocus: true,
      revalidateOnReconnect: true,
      onSuccess: () => setLastSyncedAt(new Date()),
    },
  )
  const reports = importData?.reports ?? initialReports
  const importFiles = importData?.files ?? initialImports
  const [isImporting, setIsImporting] = useState(false)
  const [deletingImportId, setDeletingImportId] = useState<string | null>(null)
  const [selectedDate, setSelectedDate] = useState(initialSelectedDate)
  const [entity, setEntity] = useState('All entities')
  const [commodity, setCommodity] = useState(toCommodityFilterValue(initialCommodity))
  const [message, setMessage] = useState('')
  const [hoveredBar, setHoveredBar] = useState<{ date: string; exporters: number; contracts: number; ppjk: number } | null>(null)
  const [hoveredVerification, setHoveredVerification] = useState<{ name: string; value: number } | null>(null)
  const [dailyNotes, setDailyNotes] = useState({ reportDate: initialSelectedDate, notes: initialNotes, updatedAt: initialNotesUpdatedAt })
  const [notesLoading, setNotesLoading] = useState(false)
  const [notesLoadError, setNotesLoadError] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const notesRequestId = useRef(0)
  const newestImportId = useRef<string | null>(initialImports[0]?.id ?? null)
  const commodityOptions = useMemo(() => getCommodityOptions(reports), [reports])
  const commodityReports = useMemo(() => getReportsForCommodity(reports, commodity), [reports, commodity])
  const dateChoices = useMemo(() => [...new Set(commodityReports.map((report) => report.date))].sort().reverse(), [commodityReports])
  const active = commodityReports.find((report) => report.date === selectedDate) ?? commodityReports[0] ?? { ...initialReport, date: selectedDate, commodity: ALL_COMMODITIES, exportersRegistered: 0, exportersVerified: 0, exportersUnverified: 0, contracts: 0, ppjkRegistered: 0, ppjkVerified: 0, ppjkUnverified: 0 }
  const activeCommodityRows = useMemo(() => getCommodityBreakdown(reports, active.date, commodity), [reports, active.date, commodity])
  const getMetricBreakdown = (key: ReportMetricKey) => activeCommodityRows.map((row) => ({ commodity: row.commodity, value: row[key] }))
  const verifiedPercent = active.exportersRegistered ? Math.round(active.exportersVerified / active.exportersRegistered * 100) : 0
  const historyReports = [...commodityReports].sort((a, b) => a.date.localeCompare(b.date))
  const bars = historyReports.map((report) => ({
    date: new Intl.DateTimeFormat('en', { day: '2-digit', month: 'short' }).format(new Date(`${report.date}T12:00:00`)),
    exporters: report.exportersRegistered,
    contracts: report.contracts,
    ppjk: report.ppjkRegistered,
  }))
  const verification = [
    { name: 'Verified', value: active.exportersVerified, color: 'var(--brand-red)' },
    { name: 'Unverified', value: active.exportersUnverified, color: 'var(--slate)' }
  ]

  async function changeReportDate(nextDate: string) {
    setSelectedDate(nextDate)
    setNotesLoadError('')
    setNotesLoading(true)
    setDailyNotes({ reportDate: nextDate, notes: [], updatedAt: null })
    const requestId = ++notesRequestId.current

    try {
      const result = await getDailyNotes(nextDate)
      if (requestId !== notesRequestId.current) return
      setDailyNotes({ reportDate: nextDate, notes: result.notes, updatedAt: result.updatedAt })
    } catch {
      if (requestId !== notesRequestId.current) return
      setDailyNotes({ reportDate: nextDate, notes: [], updatedAt: null })
      setNotesLoadError('Notes for this report date could not be loaded.')
    } finally {
      if (requestId === notesRequestId.current) setNotesLoading(false)
    }
  }

  const incomingLatestImport = importData?.files[0]
  const incomingLatestReport = importData?.latestReport

  useEffect(() => {
    if (commodityReports.length === 0 || commodityReports.some((report) => report.date === selectedDate)) return
    void changeReportDate(commodityReports[commodityReports.length - 1].date)
  }, [commodityReports, selectedDate])

  useEffect(() => {
    if (!incomingLatestImport || !incomingLatestReport || incomingLatestImport.id === newestImportId.current) return
    newestImportId.current = incomingLatestImport.id
    setCommodity(toCommodityFilterValue(incomingLatestReport.commodity))
    void changeReportDate(incomingLatestReport.date)
  }, [incomingLatestImport?.id, incomingLatestReport?.date, incomingLatestReport?.commodity])

  async function importWorkbook(file?: File) {
    if (!file) return
    setIsImporting(true)
    try {
      if (!/\.(xlsx|xls|csv)$/i.test(file.name)) throw new Error('Pilih file Excel (.xlsx, .xls) atau CSV.')
      if (file.size > 10 * 1024 * 1024) throw new Error('Ukuran file maksimal 10 MB.')
      const data = await file.arrayBuffer()
      let workbook: XLSX.WorkBook
      try {
        workbook = XLSX.read(data, { type: 'array', cellDates: true })
      } catch (error) {
        const details = error instanceof Error ? error.message : ''
        if (/encrypted|password|ECMA-376/i.test(details)) {
          throw new Error('File Excel ini dilindungi kata sandi/enkripsi. Simpan salinan .xlsx tanpa password, lalu upload ulang.')
        }
        throw error
      }
      const sheet = workbook.Sheets['Daily Report'] ?? workbook.Sheets[workbook.SheetNames[0]]
      if (!sheet) throw new Error('Sheet tidak ditemukan.')
      const parsed = parseReportSheet(sheet)
      if (!parsed.length) throw new Error('Tidak ada baris valid. Gunakan template NADI dan lengkapi tanggal serta angka di setiap kolom.')

      const result = await addExcelImport(file.name, parsed)
      newestImportId.current = result.files[0]?.id ?? newestImportId.current
      await mutateImportData(result, { revalidate: false })
      const latest = result.latestReport ?? parsed.at(-1)!
      setCommodity(toCommodityFilterValue(latest.commodity))
      await changeReportDate(latest.date)
      setMessage(`${parsed.length} baris berhasil diimpor dari ${file.name}. Tanggal terakhir (${formatDate(latest.date)}) ditampilkan; untuk tanggal dan komoditas sama, baris Global/All Commodities memakai baris terakhir (update Time terbaru), sedangkan baris komoditas memakai update terakhir dengan contracts_uploaded dijumlahkan dari jam 06:00–17:00.`)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'File Excel tidak dapat dibaca.')
    } finally {
      setIsImporting(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  async function removeImport(file: ImportedExcelFile) {
    if (!window.confirm(`Hapus impor “${file.filename}”? Nilai laporan akan kembali mengikuti impor terbaru yang masih tersimpan.`)) return
    setDeletingImportId(file.id)
    try {
      const result = await deleteExcelImport(file.id)
      newestImportId.current = result.files[0]?.id ?? null
      await mutateImportData(result, { revalidate: false })
      const nextCommodity = commodity === ALL_COMMODITIES || getCommodityOptions(result.reports).includes(commodity)
        ? commodity
        : ALL_COMMODITIES
      const available = getReportsForCommodity(result.reports, nextCommodity)
      const nextDate = available.some((report) => report.date === selectedDate)
        ? selectedDate
        : [...available].sort((a, b) => b.date.localeCompare(a.date))[0]?.date || initialReport.date
      setCommodity(nextCommodity)
      await changeReportDate(nextDate)
      setMessage(`Impor ${file.filename} berhasil dihapus; nilai tersisa mengikuti impor terbaru per tanggal dan komoditas.`)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Impor tidak dapat dihapus.')
    } finally {
      setDeletingImportId(null)
    }
  }

  const shownExporters = entity === 'PPJK' ? active.ppjkRegistered : active.exportersRegistered
  const shownVerified = entity === 'PPJK' ? active.ppjkVerified : active.exportersVerified
  const shownUnverified = entity === 'PPJK' ? active.ppjkUnverified : active.exportersUnverified
  const shownContracts = entity === 'PPJK' ? 0 : active.contracts
  const shownPercent = shownExporters ? Math.round(shownVerified / shownExporters * 100) : 0

  return (
    <main className="dashboard-shell">
      <aside className="sidebar">
        <a className="brand" href="#overview" aria-label="Dashboard Danantara Indonesia">
          <span className="brand-mark"><Activity size={21} strokeWidth={2.2} /></span>
          <Image className="brand-logo" src="/logo-danantara.webp" alt="Danantara Indonesia" width={768} height={768} priority />
        </a>
        <div className="workspace-label">WORKSPACE</div>
        <nav className="side-nav" aria-label="Navigasi utama">
          <a className="nav-link active" href="#overview"><LayoutDashboard size={17} />Overview</a>
          <a className="nav-link" href="#performance"><BarChart3 size={17} />Operations</a>
          <a className="nav-link" href="#notes"><FileText size={17} />Daily report</a>
        </nav>
        <div className="sidebar-bottom">
          <div className="online-badge"><span /> Reporting status <b>LIVE</b></div>
          <div className="sidebar-foot"><span>INTERNAL REPORTING</span><strong>PT Danantara Sumberdaya<br />Indonesia</strong></div>
        </div>
      </aside>

      <section className="main-panel" id="overview">
        <header className="topbar">
          <div className="crumb"><span>PORTAL</span><span className="crumb-slash">/</span><strong>DAILY OPERATIONS</strong></div>
          <div className="top-actions"><span className="top-date"><CalendarDays size={15} />{formatDate(selectedDate)}</span><span className="signed-in-email">Public access</span><button className="icon-button" aria-label="Notifications"><Bell size={17} /><i /></button></div>
        </header>

        <div className="content-wrap">
          <section className="page-intro">
            <div><div className="eyebrow"><span className="eyebrow-line" />OPERATION & EXPORT</div><h1>DASHBOARD NADI PORTAL</h1><p>Daily performance overview · <strong>{formatDate(selectedDate)}</strong> <span className="timezone">{formatUpdateTime(active.time)}</span></p></div>
            <div className="intro-actions">
              <button className="button button-secondary" onClick={downloadTemplate}><ArrowDownToLine size={16} />Download template</button>
              <button className="button button-primary" onClick={() => inputRef.current?.click()} disabled={isImporting} aria-busy={isImporting}><Upload size={16} />{isImporting ? 'Importing…' : 'Import Excel'}</button>
              <input ref={inputRef} type="file" accept=".xlsx,.xls,.csv" className="sr-only" aria-label="Pilih file laporan Excel" onChange={(event) => void importWorkbook(event.target.files?.[0])} />
            </div>
          </section>

          {message && <div className={`import-message ${message.includes('berhasil') ? 'success' : 'error'}`} role="status"><FileSpreadsheet size={16} />{message}<button onClick={() => setMessage('')} aria-label="Tutup pesan">×</button></div>}

          <section className="filters" aria-label="Filter laporan">
            <div className="filter-heading"><span className="filter-glyph"><Activity size={15} /></span><div><strong>REPORT FILTERS</strong><span>Refine this view</span></div></div>
            <label className="filter-control"><span>Report date</span><span className="select-wrap"><CalendarDays size={14} /><select value={selectedDate} onChange={(event) => void changeReportDate(event.target.value)} aria-label="Filter tanggal laporan">{dateChoices.map((date) => <option key={date} value={date}>{formatDate(date)}</option>)}</select><ChevronDown size={14} /></span></label>
            <label className="filter-control"><span>Entity</span><span className="select-wrap"><Users size={14} /><select value={entity} onChange={(event) => setEntity(event.target.value)} aria-label="Filter entitas"><option>All entities</option><option>Exporters</option><option>PPJK</option></select><ChevronDown size={14} /></span></label>
            <label className="filter-control"><span>Commodity</span><span className="select-wrap"><Ship size={14} /><select value={commodity} onChange={(event) => { const nextCommodity = event.target.value; const available = getReportsForCommodity(reports, nextCommodity).sort((a, b) => b.date.localeCompare(a.date)); setCommodity(nextCommodity); if (available[0]) void changeReportDate(available[0].date) }} aria-label="Filter komoditas"><option>{ALL_COMMODITIES}</option>{commodityOptions.map((name) => <option key={name} value={name}>{name}</option>)}</select><ChevronDown size={14} /></span></label>
            <button className="reset-filter" onClick={() => { const latest = [...reports].sort((a, b) => b.date.localeCompare(a.date))[0]; void changeReportDate(latest?.date || initialReport.date); setEntity('All entities'); setCommodity(ALL_COMMODITIES) }}><RefreshCw size={13} />Reset filters</button>
            <div className="filter-note"><CircleHelp size={14} /><span>Commodity breakdown is being prepared.</span></div>
          </section>

          {commodityReports.length === 0 && <div className="import-message error" role="status"><CircleHelp size={16} />{reports.length === 0 ? 'No reports remain. Import an Excel file to populate this dashboard.' : `No ${commodity} breakdown has been imported yet. Import a matching report or select another commodity.`}</div>}

          <div className="section-heading"><div><span className="section-kicker">AT A GLANCE</span><h2>Daily report</h2></div><div className="updated-label"><span className="status-dot" />CURRENT SNAPSHOT · {formatShortDate(active.date)}</div></div>
          <section className="metric-grid" aria-label="Ringkasan metrik">
            {entity !== 'PPJK' && <MetricCard title="Registered accounts" value={active.exportersRegistered} caption="EXPORTERS" icon={Users} accent="var(--brand-red)" breakdown={getMetricBreakdown('exportersRegistered')} reportDate={active.date} />}
            <MetricCard title="Verified accounts" value={shownVerified} caption="ACCOUNT STATUS" icon={BadgeCheck} accent="var(--brand-red)" progress={shownPercent} breakdown={getMetricBreakdown(entity === 'PPJK' ? 'ppjkVerified' : 'exportersVerified')} reportDate={active.date} />
            <MetricCard title="Unverified accounts" value={shownUnverified} caption="NEEDS REVIEW" icon={Clock3} accent="var(--brand-red)" breakdown={getMetricBreakdown(entity === 'PPJK' ? 'ppjkUnverified' : 'exportersUnverified')} reportDate={active.date} />
            {entity !== 'PPJK' && <MetricCard title="Contracts uploaded" value={shownContracts} caption="CONTRACTS" icon={FileText} accent="var(--ink)" breakdown={getMetricBreakdown('contracts')} reportDate={active.date} />}
            {entity === 'All entities' && <MetricCard title="PPJK registered" value={active.ppjkRegistered} caption="PPJK" icon={ShieldCheck} accent="var(--ink)" breakdown={getMetricBreakdown('ppjkRegistered')} reportDate={active.date} />}
            {entity === 'PPJK' && <MetricCard title="PPJK registered" value={active.ppjkRegistered} caption="PPJK" icon={ShieldCheck} accent="var(--ink)" breakdown={getMetricBreakdown('ppjkRegistered')} reportDate={active.date} />}
          </section>

          <section className="chart-grid" id="performance">
            <article className="panel chart-panel">
              <div className="panel-heading"><div><span className="section-kicker">DAILY MOVEMENT</span><h3>Operational volume</h3></div><span className="panel-period"><CalendarDays size={13} /> {bars.length} {bars.length === 1 ? 'report date' : 'report dates'}</span></div>
              <div className="chart-legend"><span><i className="legend-square teal" />Exporters</span><span><i className="legend-square navy" />Contracts</span><span><i className="legend-square sand" />PPJK</span></div>
              <div className="volume-chart-scroll"><div className="volume-chart" style={{ minWidth: `${Math.max(bars.length * 68, 0)}px` }}><ResponsiveContainer width="100%" height="100%"><BarChart data={bars} margin={{ top: 12, right: 8, left: -18, bottom: 0 }} barGap={5} onMouseLeave={() => setHoveredBar(null)}>
                <CartesianGrid stroke="var(--grid)" vertical={false} strokeDasharray="3 5" />
                <XAxis dataKey="date" axisLine={false} tickLine={false} tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }} dy={10} />
                <YAxis axisLine={false} tickLine={false} tick={{ fill: 'var(--muted-foreground)', fontSize: 10 }} />
                <Bar dataKey="exporters" name="Exporters" fill="var(--brand-red)" radius={[4, 4, 0, 0]} maxBarSize={28} onMouseEnter={(_, index) => setHoveredBar(bars[index] ?? null)} />
                <Bar dataKey="contracts" name="Contracts" fill="var(--ink)" radius={[4, 4, 0, 0]} maxBarSize={28} onMouseEnter={(_, index) => setHoveredBar(bars[index] ?? null)} />
                <Bar dataKey="ppjk" name="PPJK" fill="var(--slate)" radius={[4, 4, 0, 0]} maxBarSize={28} onMouseEnter={(_, index) => setHoveredBar(bars[index] ?? null)} />
              </BarChart></ResponsiveContainer></div></div>
              <div className="chart-hover-info" aria-live="polite">
                {hoveredBar ? <><strong>{hoveredBar.date}</strong><span>Exporters <b>{formatNumber(hoveredBar.exporters)}</b></span><span>Contracts <b>{formatNumber(hoveredBar.contracts)}</b></span><span>PPJK <b>{formatNumber(hoveredBar.ppjk)}</b></span></> : <span>Hover over a bar to see daily totals.</span>}
              </div>
              <div className="chart-footnote"><span>{bars.length > 8 ? 'Scroll sideways to see older dates.' : bars.length > 1 ? 'Each bar is one report date.' : 'Historical trend appears after importing multiple daily rows.'}</span><span className="chart-foot-icon"><BarChart3 size={14} />Daily totals</span></div>
            </article>

            <article className="panel verification-panel">
              <div className="panel-heading"><div><span className="section-kicker">ACCOUNT HEALTH</span><h3>Exporter verification</h3></div><span className="round-icon"><ShieldCheck size={17} /></span></div>
              <div className="verification-date-filter"><CalendarDays size={13} /><span>Date filter</span><strong>{formatDate(active.date)}</strong></div>
              <div className="donut-area"><div className="donut-wrap"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={verification} dataKey="value" nameKey="name" innerRadius="70%" outerRadius="92%" paddingAngle={3} stroke="none" onMouseEnter={(_, index) => setHoveredVerification(verification[index] ?? null)} onMouseLeave={() => setHoveredVerification(null)}>{verification.map((item) => <Cell key={item.name} fill={item.color} />)}</Pie></PieChart></ResponsiveContainer><div className="donut-center"><strong>{verifiedPercent}%</strong><span>verified</span></div></div>
                <div className="donut-legend" role="list" aria-label={`Verified and unverified exporters for ${formatDate(active.date)}`}><div role="listitem"><span><i className="legend-square verified" />Verified</span><strong>{formatNumber(active.exportersVerified)}</strong></div><div role="listitem"><span><i className="legend-square unverified" />Unverified</span><strong>{formatNumber(active.exportersUnverified)}</strong></div><div className="legend-divider" /><div className="legend-total" role="listitem"><span>Registered</span><strong>{formatNumber(active.exportersRegistered)}</strong></div></div></div>
              <div className="donut-hover-info" aria-live="polite">{hoveredVerification ? <><span><i className={`legend-square ${hoveredVerification.name === 'Verified' ? 'verified' : 'unverified'}`} />{hoveredVerification.name}</span><strong>{formatNumber(hoveredVerification.value)}</strong></> : <span>Hover over a segment to see its total.</span>}</div>
              <div className="verification-note"><CircleHelp size={14} /><span>Verified and unverified counts follow the selected report date. Totals may not equal registered accounts while the global report is being reconciled.</span></div>
            </article>
          </section>

          <section className="report-strip"><div className="report-strip-icon"><FileSpreadsheet size={18} /></div><div><strong>Keep your dashboard current</strong><span>Each import replaces earlier values for the same date and commodity. Global / All Commodities rows keep only the last row for that date, contracts included. On commodity rows, metrics follow the latest Time update and contracts uploaded add up across the 06:00–17:00 updates. All commodities combines the commodity rows with contracts summed; a Global / All Commodities row is used only when no commodity rows exist for that date.</span></div><button className="text-button" onClick={downloadTemplate}>Get template <ArrowDownToLine size={14} /></button></section>

          <section className="imports-panel" aria-labelledby="imports-heading">
            <div className="imports-heading"><div><span className="section-kicker">UPLOAD HISTORY</span><h3 id="imports-heading">Imported Excel files</h3></div><div className="imports-heading-meta"><span className={`imports-sync${importSyncError ? ' is-error' : ''}`} aria-live="polite">{importSyncError ? 'Live sync unavailable' : 'Live sync · 5 sec'}</span><span className="imports-sync-time" aria-live="polite">{lastSyncedAt ? `Sinkronisasi terakhir: ${new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(lastSyncedAt)} WIB` : 'Sinkronisasi terakhir: menunggu…'}</span><span className="imports-count">{importFiles.length} {importFiles.length === 1 ? 'file' : 'files'}</span></div></div>
            {importFiles.length ? <ul className="imports-list">
              {importFiles.map((file) => {
                const importedDates = file.dates ?? []
                return <li className="import-file" key={file.id}>
                  <span className="import-file-icon"><FileSpreadsheet size={17} /></span>
                  <span className="import-file-details"><strong title={file.filename}>{file.filename}</strong><span>{file.rowCount} {file.rowCount === 1 ? 'row' : 'rows'}{importedDates.length > 0 ? ` · Dates: ${importedDates.map(formatShortDate).join(', ')}` : ''} · {new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' }).format(new Date(file.createdAt))} · {file.uploadedBy}</span></span>
                  <button className="import-delete" type="button" disabled={deletingImportId !== null} onClick={() => void removeImport(file)} aria-label={`Delete import ${file.filename}`}><Trash2 size={14} />{deletingImportId === file.id ? 'Deleting…' : 'Delete'}</button>
                </li>
              })}
            </ul> : <p className="imports-empty">No Excel files have been imported yet.</p>}
          </section>

          <NotesEditor
            key={`${selectedDate}-${dailyNotes.reportDate}-${dailyNotes.updatedAt ?? 'none'}`}
            reportDate={selectedDate}
            initialNotes={dailyNotes.reportDate === selectedDate ? dailyNotes.notes : []}
            updatedAt={dailyNotes.reportDate === selectedDate ? dailyNotes.updatedAt : null}
            loading={notesLoading}
            loadError={notesLoadError}
            onRetry={() => void changeReportDate(selectedDate)}
          />
          <footer className="footer"><span>PT DANANTARA SUMBERDAYA INDONESIA</span><span>NADI · OPERATION & EXPORT <i /> CONFIDENTIAL</span></footer>
        </div>
      </section>
    </main>
  )
}
