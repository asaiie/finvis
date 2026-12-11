import { describe, expect, it } from 'vitest'
import { addNode, chooseKind, connect, setFormula, setNumber } from './actions'
import { emptyDocument, type Document } from './document'
import { createsCycle, formulaCreatesCycle, formulaEdgeId, hasPath, modelEdge, modelEdges } from './graph'

const at = { x: 0, y: 0 }

function threeNumbers(): Document {
  let doc = emptyDocument()
  for (const id of ['profit', 'revenue', 'costs']) doc = chooseKind(addNode(doc, id, at), id, 'number')
  return doc
}

const summary = (doc: Document) => modelEdges(doc).map((e) => `${e.kind}:${e.from}->${e.to}`)

describe('modelEdges', () => {
  it("draws an arrow from each node a formula uses, and follows the formula's edits", () => {
    let doc = setFormula(threeNumbers(), 'profit', '=[[revenue]] - [[costs]]')
    expect(summary(doc)).toEqual(['formula:revenue->profit', 'formula:costs->profit'])
    expect(modelEdge(doc, formulaEdgeId('revenue', 'profit'))).toMatchObject({ from: 'revenue', to: 'profit', kind: 'formula' })

    doc = setFormula(doc, 'profit', '=[[revenue]] * 10%')
    expect(summary(doc)).toEqual(['formula:revenue->profit'])
    doc = setNumber(doc, 'profit', 5, undefined)
    expect(summary(doc)).toEqual([])
  })

  it('draws one arrow per input, and none for missing nodes or a formula with a mistake', () => {
    let doc = setFormula(threeNumbers(), 'profit', '=[[revenue]] + [[revenue]] + [[gone]]')
    expect(summary(doc)).toEqual(['formula:revenue->profit'])
    doc = setFormula(doc, 'profit', '=[[revenue]] +')
    expect(summary(doc)).toEqual([])
  })

  it('keeps hand-drawn arrows as informational, unless a formula draws the same one', () => {
    let doc = connect(threeNumbers(), 'by-hand', 'revenue', 'profit')
    doc = connect(doc, 'other', 'costs', 'revenue')
    expect(summary(doc)).toEqual(['informational:revenue->profit', 'informational:costs->revenue'])

    doc = setFormula(doc, 'profit', '=[[revenue]]')
    expect(summary(doc)).toEqual(['formula:revenue->profit', 'informational:costs->revenue'])
    // The hand-drawn one is still stored, and comes back if the formula stops using Revenue.
    expect(doc.model.edges['by-hand']).toBeDefined()
    expect(summary(setNumber(doc, 'profit', 1, undefined))).toContain('informational:revenue->profit')
  })
})

describe('cycles', () => {
  // revenue → costs (formula), costs → profit (hand-drawn)
  function chain(): Document {
    const doc = setFormula(threeNumbers(), 'costs', '=[[revenue]] * 0.5')
    return connect(doc, 'by-hand', 'costs', 'profit')
  }

  it('follows formula and hand-drawn arrows alike', () => {
    const doc = chain()
    expect(hasPath(doc, 'revenue', 'profit')).toBe(true)
    expect(hasPath(doc, 'profit', 'revenue')).toBe(false)
  })

  it('an arrow back up the chain, or to itself, would close a loop', () => {
    const doc = chain()
    expect(createsCycle(doc, 'profit', 'revenue')).toBe(true)
    expect(createsCycle(doc, 'costs', 'revenue')).toBe(true)
    expect(createsCycle(doc, 'revenue', 'revenue')).toBe(true)
    expect(createsCycle(doc, 'revenue', 'profit')).toBe(false)
  })

  it('a formula would close a loop if it uses itself or something downstream of it', () => {
    const doc = chain()
    expect(formulaCreatesCycle(doc, 'revenue', '=[[profit]] * 2')).toBe(true) // through the hand-drawn arrow
    expect(formulaCreatesCycle(doc, 'revenue', '=[[revenue]] + 1')).toBe(true)
    expect(formulaCreatesCycle(doc, 'profit', '=[[revenue]] - [[costs]]')).toBe(false)
    expect(formulaCreatesCycle(doc, 'revenue', '=1 +')).toBe(false) // doesn't parse: no arrows
    expect(formulaCreatesCycle(doc, 'revenue', '=[[gone]]')).toBe(false)
  })
})
