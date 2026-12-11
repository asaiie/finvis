import { describe, expect, it } from 'vitest'
import { addNode, chooseKind, setFormula, setLabel, setNumber, setTextValue, setToggle } from './actions'
import { emptyDocument, type Document } from './document'
import { computeValues, describeError, kahn } from './engine'
import { sampleDocument } from './sample'

const at = { x: 0, y: 0 }

/** A document of number nodes: a value (number), a formula (string starting with =), or empty (null). */
function numbers(spec: Record<string, number | string | null>): Document {
  let doc = emptyDocument()
  for (const [id, v] of Object.entries(spec)) {
    doc = setLabel(chooseKind(addNode(doc, id, at), id, 'number'), id, id[0].toUpperCase() + id.slice(1))
    if (typeof v === 'number') doc = setNumber(doc, id, v, undefined)
    if (typeof v === 'string') doc = setFormula(doc, id, v)
  }
  return doc
}

describe('kahn', () => {
  it('puts every node after its inputs', () => {
    const inputs: Record<string, string[]> = { profit: ['revenue', 'costs'], revenue: ['orders', 'aov'], costs: ['revenue'], orders: [], aov: [] }
    const { order, unplaced } = kahn(Object.keys(inputs), (id) => inputs[id])
    expect(unplaced).toEqual([])
    for (const [id, ins] of Object.entries(inputs)) for (const i of ins) expect(order.indexOf(i)).toBeLessThan(order.indexOf(id))
  })

  it('leaves cycles, and what depends on them, unplaced', () => {
    const inputs: Record<string, string[]> = { a: ['b'], b: ['a'], c: ['a'], d: [] }
    expect(kahn(Object.keys(inputs), (id) => inputs[id])).toEqual({ order: ['d'], unplaced: ['a', 'b', 'c'] })
  })
})

describe('computeValues', () => {
  it('calculates the sample: Profit = Revenue - Costs, in dollars', () => {
    expect(computeValues(sampleDocument())).toEqual({ profit: { ok: true, value: 3e8, unit: 'dollar' } })
  })

  it('calculates chains in order, whatever order the nodes were added', () => {
    const doc = numbers({ profit: '=[[revenue]] - [[costs]]', costs: '=[[revenue]] * 0.75', revenue: '=[[orders]] * [[aov]]', orders: 1000, aov: 40 })
    const values = computeValues(doc)
    expect(values.revenue).toMatchObject({ ok: true, value: 40000 })
    expect(values.costs).toMatchObject({ ok: true, value: 30000 })
    expect(values.profit).toMatchObject({ ok: true, value: 10000 })
  })

  it('rounds off floating-point error', () => {
    expect(computeValues(numbers({ a: '=100 * 1.1', b: '=0.1 + 0.2' }))).toMatchObject({ a: { value: 110 }, b: { value: 0.3 } })
  })

  it('uses Yes/No as 1/0', () => {
    let doc = numbers({ base: 100, uplift: '=[[base]] * (1 + 10% * [[deal]])' })
    doc = setToggle(chooseKind(addNode(doc, 'deal', at), 'deal', 'toggle'), 'deal', true)
    expect(computeValues(doc).uplift).toMatchObject({ ok: true, value: 110 })
    expect(computeValues(setToggle(doc, 'deal', false)).uplift).toMatchObject({ ok: true, value: 100 })
  })

  it('infers units through other formulas', () => {
    let doc = numbers({ gmv: 0, takeRate: 0, revenue: '=[[gmv]] * [[takeRate]]', margin: '=([[revenue]] - [[costs]]) / [[revenue]]', costs: 0 })
    doc = setNumber(setNumber(setNumber(doc, 'gmv', 1e9, 'dollar'), 'takeRate', 0.2, 'percent'), 'costs', 1.5e8, 'dollar')
    const values = computeValues(doc)
    expect(values.revenue).toEqual({ ok: true, value: 2e8, unit: 'dollar' })
    expect(values.margin).toEqual({ ok: true, value: 0.25, unit: 'percent' })
  })

  it('reports circular references, and an error downstream of one', () => {
    // setFormula refuses loops, so put them in directly, as a document loaded from elsewhere might have them.
    let doc = numbers({ a: null, b: null, c: null, self: null, fine: 5 })
    const loops: Record<string, string> = { a: '=[[b]] + 1', b: '=[[a]] + 1', c: '=[[a]] * 2', self: '=[[self]] + 1' }
    for (const [id, formula] of Object.entries(loops)) {
      doc = { ...doc, model: { ...doc.model, nodes: { ...doc.model.nodes, [id]: { id, label: id, kind: 'number', value: null, formula } } } }
    }
    const values = computeValues(doc)
    expect(values.a).toEqual({ ok: false, error: { kind: 'cycle' } })
    expect(values.b).toEqual({ ok: false, error: { kind: 'cycle' } })
    expect(values.self).toEqual({ ok: false, error: { kind: 'cycle' } })
    expect(values.c).toEqual({ ok: false, error: { kind: 'inputError', nodeId: 'a' } })
  })

  it('reports what is wrong with an input', () => {
    let doc = numbers({ empty: null, sum: '=[[empty]] + 1', gone: '=[[deleted]] + 1', bad: '=1 +', usesBad: '=[[bad]] * 2', usesText: '=[[words]] + 1' })
    doc = setTextValue(chooseKind(addNode(doc, 'words', at), 'words', 'text'), 'words', 'hello')
    const values = computeValues(doc)
    expect(values.sum).toEqual({ ok: false, error: { kind: 'noValue', nodeId: 'empty' } })
    expect(values.gone).toEqual({ ok: false, error: { kind: 'missingNode', nodeId: 'deleted' } })
    expect(values.bad).toEqual({ ok: false, error: { kind: 'syntax', message: 'The formula ends too soon', at: 4 } })
    expect(values.usesBad).toEqual({ ok: false, error: { kind: 'inputError', nodeId: 'bad' } })
    expect(values.usesText).toEqual({ ok: false, error: { kind: 'notNumber', nodeId: 'words' } })
  })

  it('caches by model: moving things around reuses the results', () => {
    const doc = sampleDocument()
    const moved = { ...doc, layout: { ...doc.layout, profit: { x: 50, y: 50 } } }
    expect(computeValues(moved)).toBe(computeValues(doc))
    expect(computeValues(setNumber(doc, 'costs', 1e9, 'dollar')).profit).toMatchObject({ value: 2.2e9 })
  })
})

describe('describeError', () => {
  it('names the node involved, by its current label', () => {
    const doc = numbers({ revenue: null })
    expect(describeError({ kind: 'noValue', nodeId: 'revenue' }, doc).short).toBe('Revenue has no value')
    expect(describeError({ kind: 'cycle' }, doc).short).toBe('Circular reference')
    expect(describeError({ kind: 'syntax', message: 'Expected )', at: 5 }, doc)).toEqual({ short: 'Formula error', long: 'Expected )' })
  })
})
