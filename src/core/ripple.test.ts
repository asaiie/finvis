import { describe, expect, it } from 'vitest'
import { addNode, chooseKind, moveItems, setFormula, setLabel, setNumber, setToggle } from './actions'
import { emptyDocument, type Document } from './document'
import { ripple } from './ripple'
import { sampleDocument } from './sample'

const at = { x: 0, y: 0 }

function numbers(spec: Record<string, number | string>): Document {
  let doc = emptyDocument()
  for (const [id, v] of Object.entries(spec)) {
    doc = chooseKind(addNode(doc, id, at), id, 'number')
    doc = typeof v === 'number' ? setNumber(doc, id, v, 'dollar') : setFormula(doc, id, v)
  }
  return doc
}

describe('ripple', () => {
  it('follows a change from the edited node to what it affects, with how much each moved', () => {
    const before = sampleDocument()
    const r = ripple(before, setNumber(before, 'revenue', 3.3e9, 'dollar'))!
    expect(r.nodes).toEqual({
      revenue: { step: 0, outcome: 'changed', change: { by: expect.closeTo(1e8), unit: 'dollar' } },
      profit: { step: 1, outcome: 'changed', change: { by: expect.closeTo(1e8), unit: 'dollar' } },
    })
    expect(r.edges).toEqual({ 'formula:revenue->profit': 0 })
    expect(r.lastStep).toBe(1)
  })

  it('lights a node one tick after its last changed input (longest path)', () => {
    // revenue → costs → profit, and revenue → profit directly.
    const before = numbers({ revenue: 100, costs: '=[[revenue]] * 0.5', profit: '=[[revenue]] - [[costs]]' })
    const r = ripple(before, setNumber(before, 'revenue', 200, 'dollar'))!
    expect(Object.fromEntries(Object.entries(r.nodes).map(([id, n]) => [id, n.step]))).toEqual({ revenue: 0, costs: 1, profit: 2 })
    expect(r.edges).toEqual({ 'formula:revenue->costs': 0, 'formula:revenue->profit': 0, 'formula:costs->profit': 1 })
  })

  it('stops where the value stops changing', () => {
    const before = numbers({ loss: -50, floor: '=MAX(0, [[loss]])', after: '=[[floor]] + 1' })
    const r = ripple(before, setNumber(before, 'loss', -80, 'dollar'))!
    expect(Object.keys(r.nodes)).toEqual(['loss'])
    expect(r.edges).toEqual({})
  })

  it('marks nodes that now have an error, without a change amount', () => {
    const before = numbers({ revenue: 100, costs: 0, ratio: '=[[revenue]] / [[costs]]' })
    const broken = ripple(numbers({ revenue: 100, costs: 4, ratio: '=[[revenue]] / [[costs]]' }), before)!
    expect(broken.nodes.ratio).toEqual({ step: 1, outcome: 'error' })
  })

  it('starts from a formula that was edited, and from a Yes/No that was flipped', () => {
    let before = numbers({ base: 100, total: '=[[base]] * 2' })
    let r = ripple(before, setFormula(before, 'total', '=[[base]] * 3'))!
    expect(r.nodes).toEqual({ total: { step: 0, outcome: 'changed', change: { by: 100, unit: 'dollar' } } })

    before = setFormula(setToggle(chooseKind(addNode(before, 'deal', at), 'deal', 'toggle'), 'deal', false), 'total', '=[[base]] * (1 + [[deal]])')
    r = ripple(before, setToggle(before, 'deal', true))!
    expect(r.nodes.deal).toEqual({ step: 0, outcome: 'changed' })
    expect(r.nodes.total).toMatchObject({ step: 1, change: { by: 100 } })
  })

  it('is nothing when no value changed', () => {
    const doc = sampleDocument()
    expect(ripple(doc, doc)).toBeUndefined()
    expect(ripple(doc, setLabel(doc, 'revenue', 'Net revenue'))).toBeUndefined()
    expect(ripple(doc, moveItems(doc, [{ kind: 'node', id: 'profit', position: { x: 5, y: 5 } }]))).toBeUndefined()
  })
})
