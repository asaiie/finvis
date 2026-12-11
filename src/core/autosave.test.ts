import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadSaved, startAutosave } from './autosave'
import { setLabel } from './actions'
import { sampleDocument } from './sample'
import type { Document } from './document'

// The tests run outside a browser: stand in for localStorage and window.
let stored: Record<string, string>
beforeEach(() => {
  stored = {}
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => stored[k] ?? null,
    setItem: (k: string, v: string) => {
      stored[k] = v
    },
  })
  vi.stubGlobal('window', { addEventListener: () => {}, removeEventListener: () => {} })
  vi.useFakeTimers()
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('autosave', () => {
  it('saves a moment after changes stop, and loads it back', () => {
    let doc: Document = sampleDocument()
    const listeners: (() => void)[] = []
    const change = (next: Document) => {
      doc = next
      listeners.forEach((l) => l())
    }
    const stop = startAutosave(
      () => doc,
      (l) => {
        listeners.push(l)
        return () => {}
      },
    )

    change(setLabel(doc, 'revenue', 'A'))
    change(setLabel(doc, 'revenue', 'B'))
    expect(loadSaved()).toBeUndefined() // not yet
    vi.advanceTimersByTime(1000)
    expect(loadSaved()?.model.nodes.revenue.label).toBe('B')

    change(setLabel(doc, 'revenue', 'C'))
    stop() // e.g. the page closing: saves straight away
    expect(loadSaved()?.model.nodes.revenue.label).toBe('C')
  })

  it("ignores a saved copy that isn't a document", () => {
    for (const bad of ['not json', '{}', '{"model":{"nodes":{}}}', 'null']) {
      stored['finvis:document'] = bad
      expect(loadSaved()).toBeUndefined()
    }
  })
})
