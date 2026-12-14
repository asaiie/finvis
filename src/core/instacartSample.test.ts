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

  it('backs each typed rate with assumptions, which point at it but feed no formula', () => {
    const judged = ['order_growth', 'aov_growth', 'take_rate_change', 'ad_rate', 'cost_of_revenue_rate', 'opex_rate', 'sbc_rate', 'da_rate']
    const edges = Object.values(doc.model.edges)
    for (const id of judged) expect(edges.some((e) => e.to === id), id).toBe(true)
    for (const e of edges) {
      expect(doc.model.nodes[e.from], e.id).toBeDefined()
      expect(doc.model.nodes[e.to], e.id).toBeDefined()
      expect(modelEdge(doc, e.id)?.kind, e.id).toBe('informational')
    }
    // Each assumption is a number or a written claim, not a bare yes/no.
    for (const e of edges) expect(['number', 'text'], e.from).toContain(doc.model.nodes[e.from].kind)
    // Sources go in notes, not in the claims themselves.
    for (const n of Object.values(doc.model.nodes)) if (n.kind === 'text') expect(n.value, n.id).not.toMatch(/https?:\/\//)
  })

  it('keeps costs to the right of everything under revenue, with a gap', () => {
    const under = (root: string): string[] => [root, ...Object.values(doc.model.edges).filter((e) => e.to === root).flatMap((e) => under(e.from))]
    const revenueRight = Math.max(...['total_revenue', 'take_rate_2026', 'more_advertisers', 'retailer_site_ads', 'ad_rate'].map((id) => doc.layout[id].x))
    const costsLeft = Math.min(...['total_costs', 'cost_of_revenue', 'cost_of_revenue_rate', ...under('cost_of_revenue_rate')].map((id) => doc.layout[id].x))
    expect(costsLeft - revenueRight).toBeGreaterThan(400)
  })

  it('links and attaches only to things that exist, and numbers its notes 1, 2, 3…', () => {
    const ids = new Set([...Object.keys(doc.model.nodes), ...Object.keys(doc.notes)])
    const texts = [...Object.values(doc.notes).map((n) => n.text), ...Object.values(doc.texts).map((t) => t.text)]
    for (const text of texts) for (const [, id] of text.matchAll(/\[\[([^[\]\n]+)\]\]/g)) expect(ids.has(id), id).toBe(true)
    for (const n of Object.values(doc.notes)) {
      if (n.attachment.kind === 'node') expect(doc.model.nodes[n.attachment.nodeId], n.id).toBeDefined()
      if (n.attachment.kind === 'edge') expect(modelEdge(doc, n.attachment.edgeId), n.id).toBeDefined()
    }
    expect(Object.values(doc.notes).map((n) => n.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
  })
})
