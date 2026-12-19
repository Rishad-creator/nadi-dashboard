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

export function toCommodityFilterValue(value: unknown): string {
  const name = typeof value === 'string' ? value.trim() : ''
  return !name || name.toLowerCase() === 'global' ? ALL_COMMODITIES : name
}

function isGlobalReport(report: ImportedReportRow) {
  return toCommodityFilterValue(report.commodity) === ALL_COMMODITIES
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
    return uniqueCommodityRows(reports.filter((report) => toCommodityFilterValue(report.commodity) === selectedCommodity))
      .sort((a, b) => a.date.localeCompare(b.date))
  }

  const dates = [...new Set(reports.map((report) => report.date))].sort()

  return dates.flatMap((date) => {
    const breakdown = getCommodityBreakdown(reports, date, ALL_COMMODITIES)
    if (breakdown.length === 0) return []

    const totals = {} as Pick<ImportedReportRow, ReportMetricKey>
    for (const key of reportMetricKeys) {
      totals[key] = breakdown.reduce((sum, row) => sum + row[key], 0)
    }

    return [{ date, ...totals, commodity: ALL_COMMODITIES }]
  })
}
