'use server'

import { randomUUID } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { desc, eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { excelImports } from '@/lib/db/schema'
import { getLatestReportsByPeriod, toCommodityFilterValue } from '@/lib/report-aggregation'
import type { ImportedExcelFile, ImportedReportRow } from '@/lib/report-imports'

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/
const MAX_ROWS_PER_FILE = 5000
const MAX_FILENAME_LENGTH = 180
const metricKeys = [
  'exportersRegistered',
  'exportersVerified',
  'exportersUnverified',
  'contracts',
  'ppjkRegistered',
  'ppjkVerified',
  'ppjkUnverified',
] as const

function normalizeRows(value: unknown): ImportedReportRow[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_ROWS_PER_FILE) {
    throw new Error(`The file must contain between 1 and ${MAX_ROWS_PER_FILE} valid report rows.`)
  }

  return value.map((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('The report contains an invalid row.')
    const row = item as Record<string, unknown>
    const date = row.date
    if (typeof date !== 'string' || !DATE_PATTERN.test(date)) throw new Error('The report contains an invalid date.')
    const parsedDate = new Date(`${date}T00:00:00.000Z`)
    if (Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date) {
      throw new Error('The report contains an invalid date.')
    }

    const metrics = Object.fromEntries(metricKeys.map((key) => {
      const amount = row[key]
      if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount < 0) {
        throw new Error('Metrics must be non-negative whole numbers.')
      }
      return [key, amount]
    })) as Pick<ImportedReportRow, typeof metricKeys[number]>

    const commodity = typeof row.commodity === 'string' ? row.commodity.trim() : 'Global'
    if (commodity.length > 80) throw new Error('Commodity names must be 80 characters or fewer.')

    const timeInput = row.time
    let time: string | undefined
    if (timeInput !== undefined && timeInput !== null && timeInput !== '') {
      if (typeof timeInput !== 'string' || !TIME_PATTERN.test(timeInput)) throw new Error('The report contains an invalid time.')
      time = timeInput
    }

    return { date, ...metrics, commodity: commodity || 'Global', ...(time ? { time } : {}) }
  })
}

function readStoredRows(value: unknown): ImportedReportRow[] {
  try {
    return normalizeRows(value)
  } catch {
    return []
  }
}

export async function getExcelImportData() {
  const records = await db
    .select({ id: excelImports.id, filename: excelImports.filename, rows: excelImports.rows, rowCount: excelImports.rowCount, uploadedBy: excelImports.uploadedBy, createdAt: excelImports.createdAt })
    .from(excelImports)
    .orderBy(desc(excelImports.createdAt))

  const normalizedRecords = records.map((record) => ({
    ...record,
    rows: readStoredRows(record.rows),
  }))
  const reports = getLatestReportsByPeriod(normalizedRecords)
  const latestRawReport = normalizedRecords.find(({ rows }) => rows.length > 0)?.rows.at(-1) ?? null
  const latestReport = latestRawReport
    ? reports.find((report) => report.date === latestRawReport.date
      && toCommodityFilterValue(report.commodity).toLowerCase() === toCommodityFilterValue(latestRawReport.commodity).toLowerCase()) ?? latestRawReport
    : null

  const files: ImportedExcelFile[] = normalizedRecords.map(({ id, filename, rowCount, rows, uploadedBy, createdAt }) => ({
    id,
    filename,
    rowCount,
    dates: [...new Set(rows.map((row) => row.date))].sort(),
    uploadedBy,
    createdAt: createdAt.toISOString(),
  }))

  return {
    reports,
    latestReport,
    files,
  }
}

export async function addExcelImport(filenameInput: unknown, rowsInput: unknown) {
  if (typeof filenameInput !== 'string' || !/\.(xlsx|xls|csv)$/i.test(filenameInput)) {
    throw new Error('Choose an Excel or CSV file to import.')
  }
  const filename = filenameInput.replace(/[\\/]/g, '_').trim().slice(0, MAX_FILENAME_LENGTH)
  const rows = normalizeRows(rowsInput)

  await db.insert(excelImports).values({
    id: randomUUID(),
    filename,
    rows,
    rowCount: rows.length,
    uploadedBy: 'Public access',
  })

  revalidatePath('/')
  return getExcelImportData()
}

export async function deleteExcelImport(idInput: unknown) {
  if (typeof idInput !== 'string' || idInput.length > 64) throw new Error('Invalid import selection.')
  const [deleted] = await db.delete(excelImports).where(eq(excelImports.id, idInput)).returning({ id: excelImports.id })
  if (!deleted) throw new Error('This import is no longer available. Refresh the page and try again.')

  revalidatePath('/')
  return getExcelImportData()
}
