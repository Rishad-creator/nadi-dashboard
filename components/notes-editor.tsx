'use client'

import { useState } from 'react'
import { Check, CircleHelp, FileText, LoaderCircle, Pencil, Plus, Save, Trash2, X } from 'lucide-react'
import { saveDailyNotes } from '@/app/actions/notes'

const MAX_NOTE_COUNT = 10
const MAX_NOTE_LENGTH = 600

type NotesEditorProps = {
  reportDate: string
  initialNotes: string[]
  updatedAt: string | null
  loading: boolean
  loadError: string
  onRetry: () => void
}

export default function NotesEditor({ reportDate, initialNotes, updatedAt, loading, loadError, onRetry }: NotesEditorProps) {
  const [savedNotes, setSavedNotes] = useState(initialNotes)
  const [draftNotes, setDraftNotes] = useState(initialNotes)
  const [newNote, setNewNote] = useState('')
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [lastUpdatedAt, setLastUpdatedAt] = useState(updatedAt)

  function beginEditing() {
    setDraftNotes(savedNotes)
    setNewNote('')
    setSaveError('')
    setEditing(true)
  }

  function cancelEditing() {
    setDraftNotes(savedNotes)
    setNewNote('')
    setSaveError('')
    setEditing(false)
  }

  function addNote() {
    const note = newNote.trim()
    if (!note || draftNotes.length >= MAX_NOTE_COUNT) return
    setDraftNotes((current) => [...current, note])
    setNewNote('')
  }

  async function saveChanges() {
    setSaving(true)
    setSaveError('')
    try {
      const result = await saveDailyNotes(reportDate, draftNotes)
      setSavedNotes(result.notes)
      setDraftNotes(result.notes)
      setLastUpdatedAt(result.updatedAt)
      setEditing(false)
    } catch {
      setSaveError('Your changes could not be saved. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  const updatedLabel = lastUpdatedAt
    ? new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' }).format(new Date(lastUpdatedAt))
    : null

  return (
    <section className="notes-section" id="notes" aria-labelledby="notes-title">
      <div className="section-heading notes-heading">
        <div><span className="section-kicker">REPORTING CONTEXT</span><h2 id="notes-title">Notes &amp; coordination</h2></div>
        <div className="notes-meta">
          <span className="notes-count">{savedNotes.length} {savedNotes.length === 1 ? 'ITEM' : 'ITEMS'}</span>
          {updatedLabel && <span className="notes-updated">Saved {updatedLabel}</span>}
          {!editing && !loading && !loadError && (
            <button className="button button-secondary notes-edit-button" type="button" onClick={beginEditing}>
              <Pencil aria-hidden="true" size={14} />Edit notes
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="notes-state" role="status"><LoaderCircle aria-hidden="true" size={16} className="notes-spinner" />Loading notes for this report date…</div>
      ) : loadError ? (
        <div className="notes-state notes-state-error" role="alert"><CircleHelp aria-hidden="true" size={16} />{loadError}<button className="notes-retry" type="button" onClick={onRetry}>Try again</button></div>
      ) : editing ? (
        <div className="notes-editor">
          <div className="notes-fields">
            {draftNotes.map((note, index) => (
              <label className="note-field" key={`${reportDate}-${index}`}>
                <span className="note-field-label">Note {String(index + 1).padStart(2, '0')}<span>{note.length}/{MAX_NOTE_LENGTH}</span></span>
                <textarea value={note} maxLength={MAX_NOTE_LENGTH} onChange={(event) => setDraftNotes((current) => current.map((item, itemIndex) => itemIndex === index ? event.target.value : item))} aria-label={`Edit note ${index + 1}`} />
                <button className="note-remove" type="button" onClick={() => setDraftNotes((current) => current.filter((_, itemIndex) => itemIndex !== index))} aria-label={`Remove note ${index + 1}`}>
                  <Trash2 aria-hidden="true" size={14} />Remove
                </button>
              </label>
            ))}
          </div>

          {draftNotes.length < MAX_NOTE_COUNT && (
            <div className="notes-add-row">
              <label className="note-field notes-new-field" htmlFor="new-daily-note">
                <span className="note-field-label">Add a note<span>{newNote.length}/{MAX_NOTE_LENGTH}</span></span>
                <textarea id="new-daily-note" value={newNote} maxLength={MAX_NOTE_LENGTH} onChange={(event) => setNewNote(event.target.value)} placeholder="Capture a coordination update or reporting context…" />
              </label>
              <button className="button button-secondary notes-add-button" type="button" onClick={addNote} disabled={!newNote.trim()}>
                <Plus aria-hidden="true" size={14} />Add note
              </button>
            </div>
          )}

          {saveError && <p className="notes-save-error" role="alert">{saveError}</p>}
          <div className="notes-editor-footer">
            <span>{draftNotes.length} of {MAX_NOTE_COUNT} notes · Changes apply to {new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'long', year: 'numeric' }).format(new Date(`${reportDate}T12:00:00`))}</span>
            <div className="notes-editor-actions">
              <button className="button button-secondary" type="button" onClick={cancelEditing} disabled={saving}><X aria-hidden="true" size={14} />Cancel</button>
              <button className="button button-primary" type="button" onClick={() => void saveChanges()} disabled={saving}>
                {saving ? <LoaderCircle aria-hidden="true" size={14} className="notes-spinner" /> : <Save aria-hidden="true" size={14} />}
                {saving ? 'Saving…' : 'Save changes'}
              </button>
            </div>
          </div>
        </div>
      ) : savedNotes.length ? (
        <div className="notes-grid">
          {savedNotes.map((note, index) => (
            <article className={`note-card${index === 4 ? ' note-card-wide' : ''}`} key={`${reportDate}-${index}`}>
              <span className="note-index">{String(index + 1).padStart(2, '0')}</span><p>{note}</p>
            </article>
          ))}
        </div>
      ) : (
        <div className="notes-empty"><FileText aria-hidden="true" size={17} /><span>No notes have been saved for this report date.</span><button className="notes-retry" type="button" onClick={beginEditing}><Check aria-hidden="true" size={14} />Add the first note</button></div>
      )}
    </section>
  )
}
