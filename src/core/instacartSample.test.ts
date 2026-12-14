import { describe, expect, it } from 'vitest'
import { instacartDocument } from './instacartSample'
import { computeValues, type Computed } from './engine'
import { modelEdge } from './graph'

const doc = instacartDocument()
const values = computeValues(doc)
const ok = (id: string) => {
  const r: Computed = values[id]
  if (!r?.ok) throw new Error(`${id} didn't calculate`)
  return r
}

describe('the Instacart sample', () => {
  it('calculates every formula', () => {
    for (const n of Object.values(doc.model.nodes)) if (n.kind === 'number' && n.formula) ok(n.id)
  })

  it("matches the spreadsheet's 2027E column (in $ millions there)", () => {
    const sheet: [string, number][] = [
      ['orders', 402906000],
      ['aov', 115.0895],
      ['gtv', 46370250087],
      ['take_rate', 0.072],
      ['transaction_revenue', 3338658006.26],
      ['ads_revenue', 1414292627.65],
      ['total_revenue', 4752950633.92],
      ['cost_of_revenue', 1182441377.22],
      ['opex', 2040291003.83],
      ['sbc', 475295063.392],
      ['d_and_a', 128329667.116],
      ['total_costs', 3826357111.55],
      ['ebit', 926593522.363],
      ['operating_margin', 0.194951219512],
    ]
    for (const [id, expected] of sheet) expect(ok(id).value / expected, id).toBeCloseTo(1, 9)
  })

  it('shows orders as a count, money in dollars, and rates as percentages', () => {
    expect(ok('orders').unit).toBeUndefined()
    for (const id of ['aov', 'gtv', 'total_revenue', 'total_costs', 'ebit']) expect(ok(id).unit, id).toBe('dollar')
    for (const id of ['take_rate', 'operating_margin']) expect(ok(id).unit, id).toBe('percent')
  })

  it('places every node, without two in the same spot', () => {
    const spots = Object.keys(doc.model.nodes).map((id) => {
      expect(doc.layout[id], id).toBeDefined()
      return `${doc.layout[id].x},${doc.layout[id].y}`
    })
    expect(new Set(spots).size).toBe(spots.length)
  })

  it('links and attaches only to things that exist, and numbers its notes 1, 2, 3…', () => {
    const ids = new Set([...Object.keys(doc.model.nodes), ...Object.keys(doc.notes)])
    const texts = [...Object.values(doc.notes).map((n) => n.text), ...Object.values(doc.texts).map((t) => t.text)]
    for (const text of texts) for (const [, id] of text.matchAll(/\[\[([^[\]\n]+)\]\]/g)) expect(ids.has(id), id).toBe(true)
    for (const n of Object.values(doc.notes)) {
      if (n.attachment.kind === 'node') expect(doc.model.nodes[n.attachment.nodeId], n.id).toBeDefined()
      if (n.attachment.kind === 'edge') expect(modelEdge(doc, n.attachment.edgeId), n.id).toBeDefined()
    }
    expect(Object.values(doc.notes).map((n) => n.number)).toEqual([1, 2, 3, 4])
  })
})
