'use server'

import { randomUUID } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { desc, eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { excelImports } from '@/lib/db/schema'
import type { ImportedExcelFile, ImportedReportRow } from '@/lib/report-imports'

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/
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

    return { date, ...metrics, commodity: commodity || 'Global' }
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

  const totals = new Map<string, ImportedReportRow>()
  for (const record of records) {
    for (const row of readStoredRows(record.rows)) {
      const key = `${row.date}\u0000${row.commodity}`
      const total = totals.get(key) ?? { ...row, ...Object.fromEntries(metricKeys.map((metric) => [metric, 0])) } as ImportedReportRow
      for (const metric of metricKeys) total[metric] += row[metric]
      totals.set(key, total)
    }
  }

  const files: ImportedExcelFile[] = records.map(({ id, filename, rowCount, uploadedBy, createdAt }) => ({
    id,
    filename,
    rowCount,
    uploadedBy,
    createdAt: createdAt.toISOString(),
  }))

  return {
    reports: [...totals.values()].sort((a, b) => a.date.localeCompare(b.date) || a.commodity.localeCompare(b.commodity)),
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
