import { describe, expect, it } from 'vitest'
import {
  addNote,
  addText,
  addNode,
  attachNote,
  canConnect,
  chooseKind,
  clearAll,
  connect,
  deleteItems,
  isEmpty,
  moveItems,
  setLabel,
  setFormula,
  setNumber,
  setText,
  setTextValue,
  setToggle,
  updateNote,
} from './actions'
import { emptyDocument, type Document } from './document'
import { sampleDocument } from './sample'

const at = (x: number, y: number) => ({ x, y })

/** Revenue and Costs driving Profit, as nodes only. */
function threeNodes(): Document {
  let doc = emptyDocument()
  doc = addNode(doc, 'profit', at(0, 0))
  doc = addNode(doc, 'revenue', at(-100, 100))
  doc = addNode(doc, 'costs', at(100, 100))
  doc = connect(doc, 'r-p', 'revenue', 'profit')
  doc = connect(doc, 'c-p', 'costs', 'profit')
  return doc
}

describe('nodes', () => {
  it('starts with no kind, then the kind is chosen once and fixed', () => {
    let doc = addNode(emptyDocument(), 'v', at(0, 0))
    expect(doc.model.nodes.v).toEqual({ id: 'v', label: '', kind: null, value: null })
    expect(doc.layout.v).toEqual(at(0, 0))

    doc = chooseKind(doc, 'v', 'toggle')
    expect(doc.model.nodes.v).toMatchObject({ kind: 'toggle', value: null })
    expect(chooseKind(doc, 'v', 'number')).toBe(doc)
  })

  it('keeps the label when the kind is chosen', () => {
    let doc = setLabel(addNode(emptyDocument(), 'v', at(0, 0)), 'v', 'Orders')
    doc = chooseKind(doc, 'v', 'text')
    expect(doc.model.nodes.v).toEqual({ id: 'v', label: 'Orders', kind: 'text', value: '' })
  })

  it('sets values only of the matching kind', () => {
    let doc = chooseKind(addNode(emptyDocument(), 'n', at(0, 0)), 'n', 'number')
    doc = setNumber(doc, 'n', 3.2e9, 'dollar')
    expect(doc.model.nodes.n).toMatchObject({ value: 3.2e9, unit: 'dollar' })
    doc = setNumber(doc, 'n', 5, undefined)
    expect(doc.model.nodes.n).toEqual({ id: 'n', label: '', kind: 'number', value: 5 })

    expect(setToggle(doc, 'n', true)).toBe(doc)
    expect(setTextValue(doc, 'n', 'hi')).toBe(doc)
  })

  it('makes a number calculated, and back to typed in', () => {
    let doc = chooseKind(addNode(emptyDocument(), 'n', at(0, 0)), 'n', 'number')
    doc = setNumber(doc, 'n', 5, 'dollar')
    doc = setFormula(doc, 'n', '=[[a]] * 2')
    expect(doc.model.nodes.n).toEqual({ id: 'n', label: '', kind: 'number', value: null, formula: '=[[a]] * 2' })
    expect(setFormula(doc, 'n', '=[[a]] * 2')).toBe(doc)
    // Clearing the field clears the formula too.
    expect(setNumber(doc, 'n', null, undefined).model.nodes.n).toEqual({ id: 'n', label: '', kind: 'number', value: null })
    // Only number nodes take formulas.
    const toggle = chooseKind(addNode(emptyDocument(), 't', at(0, 0)), 't', 'toggle')
    expect(setFormula(toggle, 't', '=1')).toBe(toggle)
  })

  it('returns the same document when nothing changes', () => {
    const doc = setLabel(addNode(emptyDocument(), 'v', at(0, 0)), 'v', 'A')
    expect(setLabel(doc, 'v', 'A')).toBe(doc)
    expect(setLabel(doc, 'missing', 'A')).toBe(doc)
    expect(addNode(doc, 'v', at(5, 5))).toBe(doc)
  })
})

describe('edges', () => {
  it('connects two nodes once, never to itself', () => {
    const doc = threeNodes()
    expect(Object.keys(doc.model.edges)).toEqual(['r-p', 'c-p'])
    expect(canConnect(doc, 'revenue', 'profit')).toBe(false)
    expect(canConnect(doc, 'revenue', 'costs')).toBe(true)
    expect(canConnect(doc, 'profit', 'profit')).toBe(false)
    expect(canConnect(doc, 'profit', 'missing')).toBe(false)
    expect(connect(doc, 'dup', 'revenue', 'profit')).toBe(doc)
  })

  it("won't close a loop, by hand or by formula, so the canvas stays a DAG", () => {
    let doc = threeNodes() // revenue → profit, costs → profit
    expect(canConnect(doc, 'profit', 'revenue')).toBe(false)
    expect(connect(doc, 'back', 'profit', 'revenue')).toBe(doc)
    doc = chooseKind(chooseKind(doc, 'revenue', 'number'), 'profit', 'number')
    expect(setFormula(doc, 'revenue', '=[[profit]] * 2')).toBe(doc)
    expect(setFormula(doc, 'revenue', '=[[revenue]] + 1')).toBe(doc)
  })

  it("can't draw an arrow a formula already draws", () => {
    let doc = threeNodes()
    doc = setFormula(chooseKind(doc, 'costs', 'number'), 'costs', '=[[profit]] * 0')
    expect(canConnect(doc, 'profit', 'costs')).toBe(false)
  })
})

describe('notes', () => {
  it('numbers new notes after the existing ones, open and yellow', () => {
    let doc = addNote(emptyDocument(), 'a', at(0, 0), at(50, 0))
    doc = addNote(doc, 'b', at(0, 40), at(50, 40))
    expect(doc.notes.b).toMatchObject({ number: 2, expanded: true, color: 'yellow', title: '', text: '', attachment: { kind: 'free' } })
  })

  it('updates content, and ignores no-op updates', () => {
    let doc = addNote(emptyDocument(), 'a', at(0, 0), at(50, 0))
    doc = updateNote(doc, 'a', { title: 'Take rate', color: 'blue', expanded: false })
    expect(doc.notes.a).toMatchObject({ title: 'Take rate', color: 'blue', expanded: false })
    expect(updateNote(doc, 'a', { title: 'Take rate' })).toBe(doc)
  })

  it('attaches and detaches, keeping the drop spot as its free position', () => {
    let doc = addNote(threeNodes(), 'a', at(0, 0), at(50, 0))
    doc = attachNote(doc, 'a', { kind: 'node', nodeId: 'revenue', corner: 'top-left' }, at(-90, 95))
    expect(doc.notes.a.attachment).toEqual({ kind: 'node', nodeId: 'revenue', corner: 'top-left' })
    doc = attachNote(doc, 'a', { kind: 'free' }, at(300, 300))
    expect(doc.notes.a).toMatchObject({ attachment: { kind: 'free' }, position: at(300, 300) })
  })
})

describe('text blocks', () => {
  it('adds and edits', () => {
    let doc = addText(emptyDocument(), 't', at(1, 2))
    doc = setText(doc, 't', 'Instacart Operating Model')
    expect(doc.texts.t).toEqual({ id: 't', text: 'Instacart Operating Model', position: at(1, 2) })
  })
})

describe('moveItems', () => {
  it('moves several kinds of item in one edit', () => {
    let doc = addText(addNote(threeNodes(), 'n', at(0, 0), at(50, 0)), 't', at(0, 0))
    doc = moveItems(doc, [
      { kind: 'node', id: 'profit', position: at(10, 20) },
      { kind: 'text', id: 't', position: at(5, 5) },
      { kind: 'expandedNote', id: 'n', position: at(400, 0) },
      { kind: 'note', id: 'n', position: at(7, 7), attachment: { kind: 'edge', edgeId: 'r-p', t: 0.5 } },
    ])
    expect(doc.layout.profit).toEqual(at(10, 20))
    expect(doc.texts.t.position).toEqual(at(5, 5))
    expect(doc.notes.n.expandedPosition).toEqual(at(400, 0))
    expect(doc.notes.n.attachment).toEqual({ kind: 'edge', edgeId: 'r-p', t: 0.5 })
  })

  it('returns the same document when nothing moved', () => {
    const doc = threeNodes()
    expect(moveItems(doc, [{ kind: 'node', id: 'profit', position: at(0, 0) }])).toBe(doc)
  })
})

describe('deleteItems', () => {
  it('deleting a node takes its edges and layout with it', () => {
    const doc = deleteItems(threeNodes(), { nodes: ['revenue'] })
    expect(Object.keys(doc.model.nodes)).toEqual(['profit', 'costs'])
    expect(Object.keys(doc.model.edges)).toEqual(['c-p'])
    expect(doc.layout.revenue).toBeUndefined()
  })

  it('keeps notes attached to deleted things, freed where they were on screen', () => {
    let doc = threeNodes()
    doc = addNote(doc, 'onNode', at(0, 0), at(0, 0), { kind: 'node', nodeId: 'revenue', corner: 'top-right' })
    doc = addNote(doc, 'onArrow', at(0, 0), at(0, 0), { kind: 'edge', edgeId: 'c-p', t: 0.25 })
    doc = deleteItems(doc, { nodes: ['revenue'], edges: ['c-p'] }, { onNode: at(48, -12) })

    expect(doc.notes.onNode).toMatchObject({ attachment: { kind: 'free' }, position: at(48, -12) })
    // No on-screen position given: falls back to its last free spot.
    expect(doc.notes.onArrow).toMatchObject({ attachment: { kind: 'free' }, position: at(0, 0) })
  })

  it('frees notes on the formula arrows of a deleted node', () => {
    let doc = threeNodes()
    doc = setFormula(chooseKind(doc, 'profit', 'number'), 'profit', '=[[revenue]] * 2')
    doc = addNote(doc, 'n', at(1, 1), at(0, 0), { kind: 'edge', edgeId: 'formula:revenue->profit', t: 0.5 })
    doc = deleteItems(doc, { nodes: ['revenue'] }, { n: at(30, 30) })
    expect(doc.notes.n).toMatchObject({ attachment: { kind: 'free' }, position: at(30, 30) })
  })

  it('renumbers the remaining notes 1, 2, 3…', () => {
    let doc = emptyDocument()
    for (const id of ['a', 'b', 'c', 'd']) doc = addNote(doc, id, at(0, 0), at(0, 0))
    doc = deleteItems(doc, { notes: ['b'] })
    expect(Object.values(doc.notes).map((n) => `${n.id}${n.number}`)).toEqual(['a1', 'c2', 'd3'])
    doc = deleteItems(doc, { notes: ['a'] })
    expect(Object.values(doc.notes).map((n) => `${n.id}${n.number}`)).toEqual(['c1', 'd2'])
  })

  it('deletes text blocks, and returns the same document when given nothing to delete', () => {
    const doc = addText(emptyDocument(), 't', at(0, 0))
    expect(deleteItems(doc, { texts: ['t'] }).texts).toEqual({})
    expect(deleteItems(doc, { nodes: ['missing'] })).toBe(doc)
  })
})

describe('notes on arrows when a formula changes', () => {
  /** Three number nodes, no arrows yet. */
  function numbers(): Document {
    let doc = emptyDocument()
    for (const id of ['profit', 'revenue', 'costs']) {
      doc = addNode(doc, id, at(0, 0))
      doc = chooseKind(doc, id, 'number')
    }
    return doc
  }
  const onEdge = (edgeId: string) => ({ kind: 'edge' as const, edgeId, t: 0.3 })

  it("frees a note on an arrow the new formula doesn't draw, where it was on screen", () => {
    let doc = setFormula(numbers(), 'profit', '=[[revenue]] - [[costs]]')
    doc = addNote(doc, 'n', at(1, 1), at(0, 0), onEdge('formula:revenue->profit'))
    const changed = setFormula(doc, 'profit', '=[[costs]] * 2', { n: at(40, 50) })
    expect(changed.notes.n.attachment).toEqual({ kind: 'free' })
    expect(changed.notes.n.position).toEqual(at(40, 50))
  })

  it('frees notes on the arrows of a formula replaced by a typed-in number', () => {
    let doc = setFormula(numbers(), 'profit', '=[[revenue]]')
    doc = addNote(doc, 'n', at(1, 1), at(0, 0), onEdge('formula:revenue->profit'))
    expect(setNumber(doc, 'profit', 5, undefined).notes.n).toMatchObject({ attachment: { kind: 'free' }, position: at(1, 1) })
  })

  it('leaves notes on arrows the formula still draws', () => {
    let doc = setFormula(numbers(), 'profit', '=[[revenue]] - [[costs]]')
    doc = addNote(doc, 'n', at(1, 1), at(0, 0), onEdge('formula:revenue->profit'))
    expect(setFormula(doc, 'profit', '=[[revenue]] + [[costs]]').notes).toBe(doc.notes)
  })

  it('moves a note from a hand-drawn arrow onto the formula arrow that takes its place, and back', () => {
    let doc = connect(numbers(), 'hand', 'revenue', 'profit')
    doc = addNote(doc, 'n', at(1, 1), at(0, 0), onEdge('hand'))
    doc = setFormula(doc, 'profit', '=[[revenue]] * 2')
    expect(doc.notes.n.attachment).toEqual(onEdge('formula:revenue->profit'))
    doc = setFormula(doc, 'profit', '=[[costs]] * 2')
    expect(doc.notes.n.attachment).toEqual(onEdge('hand'))
  })
})

describe('sampleDocument', () => {
  it('is internally consistent', () => {
    const doc = sampleDocument()
    for (const d of Object.values(doc.model.edges)) {
      expect(doc.model.nodes[d.from]).toBeDefined()
      expect(doc.model.nodes[d.to]).toBeDefined()
    }
    for (const id of Object.keys(doc.model.nodes)) expect(doc.layout[id]).toBeDefined()
    expect(Object.values(doc.notes).map((n) => n.number)).toEqual([1, 2])
  })
})

describe('clearAll', () => {
  it('empties the canvas, and returns the same document when it is already empty', () => {
    const cleared = clearAll(sampleDocument())
    expect(isEmpty(cleared)).toBe(true)
    expect(isEmpty(sampleDocument())).toBe(false)
    expect(clearAll(cleared)).toBe(cleared)
  })
})
