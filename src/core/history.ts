/**
 * Undo and redo, as pure functions over a history: the current document, the ones before it (most
 * recent last) and the ones undone (next to redo last).
 *
 * Documents are never changed in place, so keeping old ones is cheap: they share everything that
 * didn't change.
 *
 * Some changes aren't edits and aren't recorded: opening and closing notes. They also carry across
 * undo and redo, so undoing an edit doesn't reopen or close any note.
 */
import type { Document, Note } from './document'

export type History = { doc: Document; past: Document[]; future: Document[] }

/** How many edits can be undone. */
export const HISTORY_LIMIT = 200

export const startHistory = (doc: Document): History => ({ doc, past: [], future: [] })

/** An edit: `next` becomes current, the old one can be undone, and nothing is left to redo. */
export function record(history: History, next: Document): History {
  if (next === history.doc) return history
  return { doc: next, past: [...history.past, history.doc].slice(-HISTORY_LIMIT), future: [] }
}

/** A change that isn't an edit (opening or closing a note): applied, but not recorded. */
export function replace(history: History, next: Document): History {
  return next === history.doc ? history : { ...history, doc: next }
}

export function undo(history: History): History {
  const previous = history.past.at(-1)
  if (!previous) return history
  return { doc: keepUnrecorded(history.doc, previous), past: history.past.slice(0, -1), future: [...history.future, history.doc] }
}

export function redo(history: History): History {
  const next = history.future.at(-1)
  if (!next) return history
  return { doc: keepUnrecorded(history.doc, next), past: [...history.past, history.doc], future: history.future.slice(0, -1) }
}

/** `restored`, with notes left open or closed as they are now in `current`. */
function keepUnrecorded(current: Document, restored: Document): Document {
  let notes: Record<string, Note> | undefined
  for (const n of Object.values(restored.notes)) {
    const now = current.notes[n.id]
    if (now && now.expanded !== n.expanded) {
      notes ??= { ...restored.notes }
      notes[n.id] = { ...n, expanded: now.expanded }
    }
  }
  return notes ? { ...restored, notes } : restored
}
