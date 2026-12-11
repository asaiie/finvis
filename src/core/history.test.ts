import { describe, expect, it } from 'vitest'
import { addNote, setLabel, updateNote } from './actions'
import { HISTORY_LIMIT, record, redo, replace, startHistory, undo } from './history'
import { sampleDocument } from './sample'

describe('history', () => {
  it('undoes and redoes edits in order', () => {
    const a = sampleDocument()
    const b = setLabel(a, 'revenue', 'Net revenue')
    const c = setLabel(b, 'costs', 'Opex')
    let h = record(record(startHistory(a), b), c)

    h = undo(h)
    expect(h.doc).toBe(b)
    h = undo(h)
    expect(h.doc).toBe(a)
    expect(undo(h)).toBe(h) // nothing more to undo

    h = redo(h)
    expect(h.doc).toBe(b)
    h = redo(h)
    expect(h.doc).toBe(c)
    expect(redo(h)).toBe(h) // nothing more to redo
  })

  it('a new edit after undoing drops what could have been redone', () => {
    const a = sampleDocument()
    const b = setLabel(a, 'revenue', 'B')
    let h = undo(record(startHistory(a), b))
    h = record(h, setLabel(a, 'revenue', 'C'))
    expect(h.future).toEqual([])
    expect(h.past).toEqual([a])
  })

  it('ignores edits that changed nothing', () => {
    const h = startHistory(sampleDocument())
    expect(record(h, h.doc)).toBe(h)
  })

  it(`keeps the last ${HISTORY_LIMIT} edits`, () => {
    let h = startHistory(sampleDocument())
    for (let i = 0; i < HISTORY_LIMIT + 50; i++) h = record(h, setLabel(h.doc, 'revenue', `v${i}`))
    expect(h.past).toHaveLength(HISTORY_LIMIT)
  })

  it("doesn't record opening or closing a note, and undo leaves notes open or closed as they are", () => {
    const a = sampleDocument() // note-1 is closed
    const b = setLabel(a, 'revenue', 'Net revenue')
    let h = record(startHistory(a), b)
    h = replace(h, updateNote(h.doc, 'note-1', { expanded: true }))
    expect(h.past).toEqual([a]) // opening it added nothing to undo

    h = undo(h)
    expect(h.doc.model.nodes.revenue.label).toBe('Revenue')
    expect(h.doc.notes['note-1'].expanded).toBe(true) // still open
    h = replace(h, updateNote(h.doc, 'note-1', { expanded: false }))
    h = redo(h)
    expect(h.doc.model.nodes.revenue.label).toBe('Net revenue')
    expect(h.doc.notes['note-1'].expanded).toBe(false) // still closed
  })

  it('undoing a deleted note brings it back as it was', () => {
    const a = sampleDocument()
    const b = addNote(a, 'n', { x: 0, y: 0 }, { x: 0, y: 0 })
    const h = undo(record(startHistory(a), b))
    expect(h.doc.notes.n).toBeUndefined()
    expect(redo(h).doc.notes.n).toMatchObject({ expanded: true })
  })
})
