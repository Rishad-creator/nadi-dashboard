'use server'

import { revalidatePath } from 'next/cache'
import { eq } from 'drizzle-orm'
import { auth } from '@/lib/auth/server'
import { db } from '@/lib/db'
import { dailyNotes } from '@/lib/db/schema'

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const MAX_NOTE_COUNT = 10
const MAX_NOTE_LENGTH = 600

function validateReportDate(value: unknown): string {
  if (typeof value !== 'string' || !DATE_PATTERN.test(value)) {
    throw new Error('Invalid report date.')
  }

  const parsed = new Date(`${value}T00:00:00.000Z`)
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new Error('Invalid report date.')
  }

  return value
}

async function requireSignedInUser() {
  const { data: session } = await auth.getSession()
  if (!session?.user?.id) throw new Error('Unauthorized')
  return session.user
}

function normalizeNotes(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > MAX_NOTE_COUNT) {
    throw new Error('Invalid notes.')
  }

  const notes: string[] = []
  for (const item of value) {
    if (typeof item !== 'string' || item.length > MAX_NOTE_LENGTH) {
      throw new Error('Invalid notes.')
    }

    const note = item.trim()
    if (note) notes.push(note)
  }

  return notes
}

function safeStoredNotes(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim().slice(0, MAX_NOTE_LENGTH))
    .filter(Boolean)
    .slice(0, MAX_NOTE_COUNT)
}

export async function getDailyNotes(reportDateInput: string) {
  await requireSignedInUser()
  const reportDate = validateReportDate(reportDateInput)
  const [record] = await db
    .select({ notes: dailyNotes.notes, updatedAt: dailyNotes.updatedAt })
    .from(dailyNotes)
    .where(eq(dailyNotes.reportDate, reportDate))
    .limit(1)

  return {
    notes: safeStoredNotes(record?.notes),
    updatedAt: record?.updatedAt?.toISOString() ?? null,
  }
}

export async function saveDailyNotes(reportDateInput: string, notesInput: unknown) {
  const user = await requireSignedInUser()
  const reportDate = validateReportDate(reportDateInput)
  const notes = normalizeNotes(notesInput)
  const updatedAt = new Date()

  await db
    .insert(dailyNotes)
    .values({ reportDate, notes, updatedBy: user.id, updatedAt })
    .onConflictDoUpdate({
      target: dailyNotes.reportDate,
      set: { notes, updatedBy: user.id, updatedAt },
    })

  revalidatePath('/')
  return { notes, updatedAt: updatedAt.toISOString() }
}
