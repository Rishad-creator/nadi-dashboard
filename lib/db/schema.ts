import { date, jsonb, pgTable, text, timestamp, integer } from 'drizzle-orm/pg-core'
import type { ImportedReportRow } from '@/lib/report-imports'

export const excelImports = pgTable('excel_imports', {
  id: text('id').primaryKey(),
  filename: text('filename').notNull(),
  rows: jsonb('rows').$type<ImportedReportRow[]>().notNull(),
  rowCount: integer('row_count').notNull(),
  uploadedBy: text('uploaded_by').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
})

export const dailyNotes = pgTable('daily_notes', {
  reportDate: date('report_date', { mode: 'string' }).primaryKey(),
  notes: jsonb('notes').$type<string[]>().notNull(),
  updatedBy: text('updated_by').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
})
