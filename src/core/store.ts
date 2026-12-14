import { create } from 'zustand'
import { emptyDocument, type Document } from './document'
import { instacartDocument } from './instacartSample'
import { record, redo as redoIn, replace, startHistory, undo as undoIn, type History } from './history'
import { loadSaved, startAutosave } from './autosave'

/**
 * The one place the document lives, with its undo history. The canvas reads it; every change goes
 * through `dispatch` (an edit, which can be undone) or `dispatchUnrecorded` (opening or closing a note).
 * Opens with the document saved in this browser. If there isn't one, it opens empty with the start screen
 * (Blank / Import / Sample), unless the address asks for the sample (?sample, below).
 */
const saved = loadSaved()
const sampleRequested = typeof location !== 'undefined' && new URL(location.href).searchParams.has('sample')
/** Whether to show the start screen on opening: a first visit, without ?sample. */
export const showStartScreen = saved === undefined && !sampleRequested
export const useDocument = create<History>(() => startHistory(saved ?? emptyDocument()))

type Action<Args extends unknown[]> = (doc: Document, ...args: Args) => Document

/** Applies an action from actions.ts as an edit, e.g. `dispatch(setLabel, id, 'Revenue')`. Undoable. */
export function dispatch<Args extends unknown[]>(action: Action<Args>, ...args: Args): void {
  useDocument.setState((state) => record(state, action(state.doc, ...args)))
}

/** Applies an action that isn't an edit, so it isn't undone: opening or closing a note. Still saved. */
export function dispatchUnrecorded<Args extends unknown[]>(action: Action<Args>, ...args: Args): void {
  useDocument.setState((state) => replace(state, action(state.doc, ...args)))
}

export const undo = () => useDocument.setState((state) => undoIn(state))
export const redo = () => useDocument.setState((state) => redoIn(state))

/** The current document, for event handlers that need it once rather than subscribing to it. */
export const getDocument = () => useDocument.getState().doc

// Keep the document in this browser as it changes.
const stopAutosave = startAutosave(getDocument, (onChange) =>
  useDocument.subscribe((state, previous) => {
    if (state.doc !== previous.doc) onChange()
  }),
)
// When this module is hot-reloaded in development, stop the old copy's autosave.
import.meta.hot?.dispose(stopAutosave)

// Opening the app with ?sample in the address (e.g. localhost:5173/?sample) loads the sample over the
// document, as an edit: ⌘Z goes back to what was there. Then ?sample comes off the address, so
// refreshing doesn't load it again. (After the autosave starts, so the sample is saved like any edit.)
if (typeof location !== 'undefined') {
  const url = new URL(location.href)
  if (url.searchParams.has('sample')) {
    useDocument.setState((state) => record(state, instacartDocument()))
    url.searchParams.delete('sample')
    history.replaceState(history.state, '', url)
  }
}
