/**
 * Keeps the document in this browser (localStorage), so refreshing or closing the tab doesn't lose it.
 * Saved a moment after each change, and straight away when the page is closed.
 *
 * Only the document is saved: not the undo history, and nothing about the view.
 * There's no file format or full validation yet; a saved copy that doesn't look like a document is ignored.
 */
import type { Document } from './document'

const KEY = 'finvis:document'
const DELAY = 400 // ms after the last change

const available = () => typeof localStorage !== 'undefined'

/** The document saved in this browser, if there is one that can be read. */
export function loadSaved(): Document | undefined {
  if (!available()) return undefined
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return undefined
    const doc = JSON.parse(raw) as Document
    // A rough check that it's a document at all (full validation comes with the file format).
    const isObject = (x: unknown) => typeof x === 'object' && x !== null
    if (![doc?.model?.nodes, doc?.model?.edges, doc?.layout, doc?.notes, doc?.texts].every(isObject)) return undefined
    return doc
  } catch {
    return undefined
  }
}

function save(doc: Document): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(doc))
  } catch {
    // Storage full or blocked (e.g. private browsing): keep working without saving.
  }
}

/** Starts saving whatever `subscribe` reports. Returns a function that stops it. */
export function startAutosave(getDoc: () => Document, subscribe: (onChange: () => void) => () => void): () => void {
  if (!available()) return () => {}
  let timer: ReturnType<typeof setTimeout> | undefined
  let saved = getDoc()

  const flush = () => {
    clearTimeout(timer)
    timer = undefined
    const doc = getDoc()
    if (doc !== saved) {
      save(doc)
      saved = doc
    }
  }
  const unsubscribe = subscribe(() => {
    clearTimeout(timer)
    timer = setTimeout(flush, DELAY)
  })
  window.addEventListener('pagehide', flush)

  return () => {
    flush()
    unsubscribe()
    window.removeEventListener('pagehide', flush)
  }
}
