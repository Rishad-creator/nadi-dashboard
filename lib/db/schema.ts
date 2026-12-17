import { date, jsonb, pgTable, text, timestamp } from 'drizzle-orm/pg-core'

export const dailyNotes = pgTable('daily_notes', {
  reportDate: date('report_date', { mode: 'string' }).primaryKey(),
  notes: jsonb('notes').$type<string[]>().notNull(),
  updatedBy: text('updated_by').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
})
