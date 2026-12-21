import type { ImportedReportRow } from '@/lib/report-imports'

export const ALL_COMMODITIES = 'All commodities'

export const reportMetricKeys = [
  'exportersRegistered',
  'exportersVerified',
  'exportersUnverified',
  'contracts',
  'ppjkRegistered',
  'ppjkVerified',
  'ppjkUnverified',
] as const

export type ReportMetricKey = typeof reportMetricKeys[number]

const TOTAL_COMMODITY_LABELS = new Set(['', 'global', 'all commodities', 'all commodity'])

export function toCommodityFilterValue(value: unknown): string {
  const name = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : ''
  return TOTAL_COMMODITY_LABELS.has(name.toLowerCase()) ? ALL_COMMODITIES : name
}

function isGlobalReport(report: ImportedReportRow) {
  return toCommodityFilterValue(report.commodity) === ALL_COMMODITIES
}

export type ReportImportBatch = {
  rows: ImportedReportRow[]
}

function periodKey(row: ImportedReportRow) {
  return `${row.date}\u0000${toCommodityFilterValue(row.commodity).toLowerCase()}`
}

// Exported slot timestamps land a little after the hour (06:17, 17:17), so the
// 06:00-17:00 contract window ends just before the 18:00 update.
export const CONTRACT_WINDOW_START_MINUTES = 6 * 60
export const CONTRACT_WINDOW_END_MINUTES = 18 * 60

export function parseClockMinutes(value?: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value?.trim() ?? '')
  if (!match) return null
  const hours = Number(match[1])
  const minutes = Number(match[2])
  if (hours > 23 || minutes > 59) return null
  return hours * 60 + minutes
}

// Global / All Commodities rows are single daily snapshots: the latest update
// for that date wins as-is (contracts included). Commodity rows are upload
// slots, so their contracts add up across the 06:00-17:00 updates while the
// other metrics follow the latest update.
function summarizePeriodRows(rows: ImportedReportRow[]): ImportedReportRow {
  const normalized = (row: ImportedReportRow): ImportedReportRow => ({ ...row, commodity: toCommodityFilterValue(row.commodity) })
  const lastRow = rows[rows.length - 1]
  const timed = rows
    .map((row) => ({ row, minutes: parseClockMinutes(row.time) }))
    .filter((entry): entry is { row: ImportedReportRow; minutes: number } => entry.minutes !== null)

  if (timed.length === 0) {
    if (isGlobalReport(lastRow)) return normalized(lastRow)
    return {
      ...normalized(lastRow),
      contracts: rows.reduce((sum, row) => sum + row.contracts, 0),
    }
  }

  const latest = timed.reduce((current, entry) => (entry.minutes >= current.minutes ? entry : current))
  if (isGlobalReport(latest.row)) return normalized(latest.row)

  const inWindow = timed.filter(({ minutes }) => minutes >= CONTRACT_WINDOW_START_MINUTES && minutes < CONTRACT_WINDOW_END_MINUTES)
  const contractRows = inWindow.length > 0 ? inWindow : timed
  return {
    ...normalized(latest.row),
    contracts: contractRows.reduce((sum, { row }) => sum + row.contracts, 0),
  }
}

export function getLatestReportsByPeriod(importsNewestFirst: ReportImportBatch[]) {
  const latestByPeriod = new Map<string, ImportedReportRow>()

  for (const { rows } of importsNewestFirst) {
    const rowsByPeriod = new Map<string, ImportedReportRow[]>()

    for (const row of rows) {
      const key = periodKey(row)
      const group = rowsByPeriod.get(key)
      if (group) group.push(row)
      else rowsByPeriod.set(key, [row])
    }

    for (const [key, group] of rowsByPeriod) {
      if (!latestByPeriod.has(key)) latestByPeriod.set(key, summarizePeriodRows(group))
    }
  }

  return [...latestByPeriod.values()]
    .sort((a, b) => a.date.localeCompare(b.date) || a.commodity.localeCompare(b.commodity))
}

function uniqueCommodityRows(rows: ImportedReportRow[]) {
  const unique = new Map<string, ImportedReportRow>()

  for (const row of rows) {
    const commodity = toCommodityFilterValue(row.commodity)
    if (!unique.has(commodity)) unique.set(commodity, { ...row, commodity })
  }

  return [...unique.values()]
}

export function getCommodityOptions(reports: ImportedReportRow[]) {
  return [...new Set(reports.map((report) => toCommodityFilterValue(report.commodity)))]
    .filter((commodity) => commodity !== ALL_COMMODITIES)
    .sort((a, b) => a.localeCompare(b, 'id', { sensitivity: 'base' }))
}

export function getCommodityBreakdown(
  reports: ImportedReportRow[],
  date: string,
  selectedCommodity: string,
) {
  const rows = reports.filter((report) => report.date === date)

  if (selectedCommodity !== ALL_COMMODITIES) {
    return uniqueCommodityRows(rows.filter((report) => toCommodityFilterValue(report.commodity) === selectedCommodity))
  }

  const commodityRows = uniqueCommodityRows(rows.filter((report) => !isGlobalReport(report)))
  if (commodityRows.length > 0) return commodityRows

  const globalReport = rows.find(isGlobalReport)
  return globalReport ? [{ ...globalReport, commodity: ALL_COMMODITIES }] : []
}

export function getReportsForCommodity(reports: ImportedReportRow[], selectedCommodity: string) {
  if (selectedCommodity !== ALL_COMMODITIES) {
    // Reports are already one row per date and commodity, so each date stays
    // in the history instead of being collapsed into a single commodity row.
    return reports
      .filter((report) => toCommodityFilterValue(report.commodity) === selectedCommodity)
      .sort((a, b) => a.date.localeCompare(b.date))
  }

  const dates = [...new Set(reports.map((report) => report.date))].sort()

  return dates.flatMap((date) => {
    const breakdown = getCommodityBreakdown(reports, date, ALL_COMMODITIES)
    if (breakdown.length === 0) return []

    // Commodity rows repeat the same account snapshot for that date, so only
    // contracts are added up; account metrics come from the snapshot itself.
    const snapshot = breakdown[breakdown.length - 1]
    const contracts = breakdown.reduce((sum, row) => sum + row.contracts, 0)

    return [{ ...snapshot, contracts, commodity: ALL_COMMODITIES }]
  })
}
