import { describe, expect, it } from 'vitest'
import { addNote, addNode, connect } from '../core/actions'
import { emptyDocument, type Document } from '../core/document'
import { attachmentTargetId, findAttachment, minimizedNotePositions, MINIMIZED_NOTE_SIZE, type RectOf } from './noteLayout'

const at = (x: number, y: number) => ({ x, y })
const HALF = MINIMIZED_NOTE_SIZE / 2

/** Two 100×50 nodes, A above B, with an arrow B → A. */
function twoNodes(): { doc: Document; rectOf: RectOf } {
  let doc = emptyDocument()
  doc = addNode(doc, 'a', at(0, 0))
  doc = addNode(doc, 'b', at(0, 200))
  doc = connect(doc, 'b-a', 'b', 'a')
  const rectOf: RectOf = (id) => (doc.layout[id] ? { ...doc.layout[id], width: 100, height: 50 } : undefined)
  return { doc, rectOf }
}

describe('minimizedNotePositions', () => {
  it('free notes sit where they were put', () => {
    const { doc, rectOf } = twoNodes()
    const withNote = addNote(doc, 'n', at(300, 40), at(0, 0))
    expect(minimizedNotePositions(withNote, rectOf).n).toEqual(at(300, 40))
  })

  it('a note on a corner is centred on that corner', () => {
    const { doc, rectOf } = twoNodes()
    const corners = { tl: 'top-left', tr: 'top-right', bl: 'bottom-left', br: 'bottom-right' } as const
    let d = doc
    for (const [id, corner] of Object.entries(corners)) d = addNote(d, id, at(0, 0), at(0, 0), { kind: 'node', nodeId: 'a', corner })
    const p = minimizedNotePositions(d, rectOf)
    expect(p.tl).toEqual(at(-HALF, -HALF))
    expect(p.tr).toEqual(at(100 - HALF, -HALF))
    expect(p.bl).toEqual(at(-HALF, 50 - HALF))
    expect(p.br).toEqual(at(100 - HALF, 50 - HALF))
  })

  it('several notes on one corner line up inward, in number order left to right', () => {
    const { doc, rectOf } = twoNodes()
    let d = doc
    for (const id of ['n1', 'n2', 'n3']) d = addNote(d, id, at(0, 0), at(0, 0), { kind: 'node', nodeId: 'a', corner: 'top-right' })
    const p = minimizedNotePositions(d, rectOf)
    expect(p.n3.x).toBe(100 - HALF) // the last one is on the corner
    expect(p.n2.x).toBeLessThan(p.n3.x)
    expect(p.n1.x).toBeLessThan(p.n2.x)

    let left = doc
    for (const id of ['n1', 'n2']) left = addNote(left, id, at(0, 0), at(0, 0), { kind: 'node', nodeId: 'a', corner: 'top-left' })
    const q = minimizedNotePositions(left, rectOf)
    expect(q.n1.x).toBe(-HALF) // the first one is on the corner
    expect(q.n2.x).toBeGreaterThan(q.n1.x)
  })

  it('a note on an arrow sits at its stop along the line', () => {
    const { doc, rectOf } = twoNodes()
    // The arrow runs from B's top border (y = 200) to A's bottom border (y = 50), at x = 50.
    const d = addNote(doc, 'n', at(0, 0), at(0, 0), { kind: 'edge', edgeId: 'b-a', t: 0.5 })
    expect(minimizedNotePositions(d, rectOf).n).toEqual(at(50 - HALF, 125 - HALF))
  })

  it('a note whose node is missing stays at its free position', () => {
    const { doc } = twoNodes()
    const d = addNote(doc, 'n', at(9, 9), at(0, 0), { kind: 'node', nodeId: 'a', corner: 'top-left' })
    expect(minimizedNotePositions(d, () => undefined).n).toEqual(at(9, 9))
  })
})

describe('findAttachment', () => {
  it('on a node: the nearest corner', () => {
    const { doc, rectOf } = twoNodes()
    expect(findAttachment(at(10, 10), doc, rectOf)).toEqual({ kind: 'node', nodeId: 'a', corner: 'top-left' })
    expect(findAttachment(at(90, 45), doc, rectOf)).toEqual({ kind: 'node', nodeId: 'a', corner: 'bottom-right' })
    // Just outside the border still counts.
    expect(findAttachment(at(105, -5), doc, rectOf)).toEqual({ kind: 'node', nodeId: 'a', corner: 'top-right' })
  })

  it('on an arrow: snapped to 25%, 50% or 75% along it', () => {
    const { doc, rectOf } = twoNodes()
    // y = 200 is t = 0, y = 50 is t = 1.
    expect(findAttachment(at(55, 120), doc, rectOf)).toEqual({ kind: 'edge', edgeId: 'b-a', t: 0.5 })
    expect(findAttachment(at(45, 170), doc, rectOf)).toEqual({ kind: 'edge', edgeId: 'b-a', t: 0.25 })
  })

  it('nowhere: free', () => {
    const { doc, rectOf } = twoNodes()
    expect(findAttachment(at(400, 400), doc, rectOf)).toEqual({ kind: 'free' })
    expect(findAttachment(at(80, 120), doc, rectOf)).toEqual({ kind: 'free' }) // 30px from the arrow
  })

  it('names what an attachment points to', () => {
    expect(attachmentTargetId({ kind: 'node', nodeId: 'a', corner: 'top-left' })).toBe('a')
    expect(attachmentTargetId({ kind: 'edge', edgeId: 'd', t: 0.5 })).toBe('d')
    expect(attachmentTargetId({ kind: 'free' })).toBeUndefined()
  })
})
